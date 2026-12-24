#!/usr/bin/env python3
"""Use a fresh disposable installation, with multiple PHP workers."""
import concurrent.futures
import csv
import datetime
import io
import os
import threading
import uuid

from bookings import Client, PASSWORD, SUFFIX, account_tests, expect, new_client, new_professional, salon_payload
from inventory import PRODUCTS, history, move, product_payload

ENDPOINT = "professional-cash.php"


def main():
    guest, admin = Client(), Client()
    admin.token()
    email = f"cash-admin-{SUFFIX}@example.test"
    expect(admin.request("setup-admin.php", {
        "setupToken": os.environ["BOOKILI_TEST_SETUP_TOKEN"], "email": email, "password": PASSWORD,
    }), 201)
    assert admin.login(email, PASSWORD) == 200
    professional, salon = new_professional(admin, 1)
    other, _ = new_professional(admin, 2)
    customer = new_client(1)
    expect(guest.request(ENDPOINT), 401)
    expect(customer.request(ENDPOINT + "?view=csv"), 403)
    product = expect(professional.request(PRODUCTS, product_payload(name="Shampooing")), 200)["productId"]
    own_other_product = expect(other.request(PRODUCTS, product_payload(name="Autre salon")), 200)["productId"]
    expect(move(professional, product, 3), 200)
    service_payload = {"name": "Coupe", "category": "coiffeur", "duration": 30, "price": 500, "isActive": True}
    service = int(expect(professional.request("professional-services.php", service_payload), 200)["services"][0]["id"])
    assert [row["id"] for row in expect(professional.request(ENDPOINT + "?view=catalog"), 200)["items"]] == [product]
    assert expect(professional.request(ENDPOINT + "?view=catalog&kind=service&q=Coupe"), 200)["items"][0]["id"] == service
    product_line = {"id": product, "kind": "product", "quantity": 2, "expectedPrice": 1200}
    service_line = {"id": service, "kind": "service", "quantity": 1, "expectedPrice": 500}
    sale = {"action": "record", "paymentMethod": "cash", "requestKey": str(uuid.uuid4()), "lines": [product_line, service_line]}
    expect(professional.request(ENDPOINT, sale, csrf=False), 403)
    expect(professional.request(ENDPOINT, {**sale, "lines": [product_line, product_line]}), 422)
    expect(professional.request(ENDPOINT, {**sale, "lines": [product_line, {**service_line, "expectedPrice": 499}]}), 409)
    expect(professional.request(ENDPOINT, {**sale, "lines": [{**product_line, "id": own_other_product}]}), 404)
    assert history(professional, product)["product"]["quantity"] == 3
    assert expect(professional.request(ENDPOINT), 200)["entries"] == []

    sale_id = expect(professional.request(ENDPOINT, sale), 201)["saleId"]
    drawer = "professional-cash-drawer.php"
    expect(guest.request(drawer), 401)
    expect(customer.request(drawer), 403)
    balance = expect(professional.request(drawer), 200)
    assert balance["opening"] is None and balance["cashNetDzd"] == 2900 and balance["expectedDzd"] is None
    today = balance["date"]
    opening = {"action": "open", "date": today, "amountDzd": 1000}
    movement = {"action": "move", "date": today, "amountDzd": 300, "kind": "deposit", "note": "Appoint", "requestKey": str(uuid.uuid4())}
    expect(professional.request(drawer, movement), 409)
    expect(professional.request(drawer, opening, csrf=False), 403)
    expect(professional.request(drawer, opening), 201)
    assert expect(professional.request(drawer, opening), 200)["duplicate"]
    expect(professional.request(drawer, {**opening, "amountDzd": 2000}), 409)
    movement_id = expect(professional.request(drawer, movement), 201)["id"]
    assert expect(professional.request(drawer, movement), 200) == {"id": movement_id, "duplicate": True}
    expect(professional.request(drawer, {**movement, "amountDzd": 400}), 409)
    for kind, amount in (("withdrawal", 100), ("bank", 200)):
        expect(professional.request(drawer, {**movement, "kind": kind, "amountDzd": amount, "requestKey": str(uuid.uuid4())}), 201)
    balance = expect(professional.request(drawer), 200)
    assert balance["expectedDzd"] == 3900 and len(balance["movements"]) == 3
    assert balance["totals"] == {"deposit": 300, "withdrawal": 100, "bank": 200}
    yesterday = (datetime.date.fromisoformat(today) - datetime.timedelta(days=1)).isoformat()
    expect(professional.request(drawer, {**opening, "date": yesterday}), 409)
    assert expect(professional.request(f"{drawer}?date={yesterday}"), 200)["movements"] == []
    assert expect(other.request(drawer), 200)["opening"] is None
    assert expect(other.request(drawer), 200)["movements"] == []
    replay = expect(professional.request(ENDPOINT, {**sale, "lines": [service_line, product_line]}), 200)
    assert replay == {"saleId": sale_id, "duplicate": True}
    expect(professional.request(ENDPOINT, {**sale, "paymentMethod": "card"}), 409)
    assert history(professional, product)["product"]["quantity"] == 1
    detail = ENDPOINT + f"?view=sale&saleId={sale_id}"
    expect(other.request(detail), 404)
    expect(other.request(ENDPOINT, {"action": "void", "saleId": sale_id, "reason": "Erreur"}), 404)
    expect(professional.request(PRODUCTS, product_payload(id=product, name="Nouveau nom", price=1300, isActive=False)), 200)
    saved = expect(professional.request(detail), 200)
    assert saved["total_dzd"] == 2900 and saved["lines"][0]["item_name"] == "Shampooing"
    assert saved["lines"][0]["unit_price_dzd"] == 1200
    assert expect(professional.request(ENDPOINT), 200)["netDzd"] == 2900
    comparison_path = ENDPOINT + "?view=comparison"
    comparison = expect(professional.request(comparison_path + f"&from={yesterday}&to={today}"), 200)
    prior_start = (datetime.date.fromisoformat(yesterday) - datetime.timedelta(days=2)).isoformat()
    prior_end = (datetime.date.fromisoformat(yesterday) - datetime.timedelta(days=1)).isoformat()
    assert comparison["current"]["sale_count"] == 1 and comparison["current"]["net_dzd"] == 2900
    assert (comparison["previous"]["from"], comparison["previous"]["to"]) == (prior_start, prior_end)
    assert comparison["previous"]["sale_count"] == 0
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=comparison-csv&from={yesterday}&to={today}") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert ["Ventes nettes (DA)", "2900", "0", "2900"] in rows
    items = ENDPOINT + "?view=items-report"
    products = expect(professional.request(items + "&kind=product"), 200)["entries"]
    assert [(row["item_name"], int(row["sold_quantity"]), int(row["gross_dzd"])) for row in products] == [("Shampooing", 2, 2400)]
    assert expect(other.request(items + "&kind=product"), 200)["entries"] == []
    expect(professional.request(items + "&kind[]=product"), 422)
    void_report = ENDPOINT + "?view=voids"
    assert expect(professional.request(void_report), 200)["entries"] == []
    overview = expect(professional.request(ENDPOINT + "?view=overview"), 200)
    assert overview["summary"] == {
        "gross_dzd": 2900, "void_dzd": 0, "net_dzd": 2900, "received_dzd": 2900,
        "gift_card_dzd": 0, "sale_count": 1, "void_count": 0,
    }
    assert overview["payments"][0]["payment_method"] == "cash" and overview["payments"][0]["received_dzd"] == 2900
    assert overview["days"][0]["day"] == overview["to"] and overview["days"][0]["sale_count"] == 1
    stats = ENDPOINT + "?view=statistics"
    report = expect(professional.request(stats + "&staff=unassigned"), 200)
    assert report["breakdown"] == {"services_dzd": 500, "products_dzd": 2400, "other_dzd": 0}
    assert report["average_basket_dzd"] == 2900
    expect(customer.request(stats), 403)
    expect(professional.request(stats + "&staff[]=1"), 422)
    isolated = expect(other.request(ENDPOINT + "?view=overview"), 200)
    assert isolated["summary"]["gross_dzd"] == 0 and isolated["payments"] == [] and isolated["days"] == []
    void = {"action": "void", "saleId": sale_id, "reason": "=Produit rendu"}
    assert expect(professional.request(ENDPOINT, void), 200)["duplicate"] is False
    assert expect(professional.request(ENDPOINT, void), 200)["duplicate"] is True
    assert expect(professional.request(drawer), 200)["expectedDzd"] == 1000
    service_report = expect(professional.request(items + "&kind=service"), 200)["entries"]
    assert [(row["item_name"], int(row["void_quantity"]), int(row["void_dzd"])) for row in service_report] == [("Coupe", 1, 500)]
    cancelled = expect(professional.request(void_report), 200)["entries"]
    assert [(row["id"], row["amount_dzd"], row["reason"]) for row in cancelled] == [(sale_id, -2900, "=Produit rendu")]
    assert expect(other.request(void_report), 200)["entries"] == []
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=items-report-csv&kind=product") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert rows[1:] == [[str(product), "Shampooing", "2", "2", "2400", "2400", "0"]]
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=voids-csv") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert len(rows) == 2 and rows[1][4:] == ["-2900", "-2900", "0", "'=Produit rendu"]
    assert history(professional, product)["product"]["quantity"] == 3
    assert len(history(professional, product)["movements"]) == 3
    journal = expect(professional.request(ENDPOINT), 200)
    assert sorted(row["amount_dzd"] for row in journal["entries"]) == [-2900, 2900]
    assert journal["netDzd"] == 0
    overview = expect(professional.request(ENDPOINT + "?view=overview"), 200)
    assert overview["summary"]["net_dzd"] == 0 and overview["summary"]["received_dzd"] == 0
    assert overview["summary"]["gross_dzd"] == 2900 and overview["summary"]["void_dzd"] == 2900
    assert overview["days"][0]["net_dzd"] == 0 and overview["days"][0]["void_count"] == 1
    assert expect(other.request(ENDPOINT), 200)["entries"] == []
    expect(professional.request(ENDPOINT + "?from=2025-02-30"), 422)
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=csv") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert len(rows) == 3 and {row[4] for row in rows[1:]} == {"2900", "-2900"}
    assert next(row for row in rows[1:] if row[2] == "Annulation")[7] == "'=Produit rendu"
    payments = ENDPOINT + "?view=payments"
    cash_payments = expect(professional.request(payments + "&method=cash"), 200)
    assert cash_payments["totals"] == {"collected": 0, "gift": 0}
    assert sorted(int(row["collected_dzd"]) for row in cash_payments["entries"]) == [-2900, 2900]
    assert expect(other.request(payments), 200)["entries"] == []
    expect(professional.request(payments + "&method[]=cash"), 422)

    expect(professional.request(PRODUCTS, product_payload(id=product)), 200)
    second_session = Client()
    second_session.token()
    assert second_session.login(f"pro-{SUFFIX}-1@example.test", PASSWORD) == 200
    barrier = threading.Barrier(2)

    def buy(session):
        barrier.wait()
        return session.request(ENDPOINT, {**sale, "requestKey": str(uuid.uuid4())})

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(buy, (professional, second_session)))
    assert sorted(status for status, _ in results) == [201, 409], results
    assert history(professional, product)["product"]["quantity"] == 1

    ticket_lines = [dict(product_line, quantity=2), service_line]
    ticket_request = {"action": "save_ticket", "requestKey": str(uuid.uuid4()), "lines": ticket_lines}
    ticket_id = expect(professional.request(ENDPOINT, ticket_request), 201)["ticketId"]
    assert expect(professional.request(ENDPOINT, ticket_request), 200) == {
        "ticketId": ticket_id, "revision": 1, "duplicate": True,
    }
    assert history(professional, product)["product"]["quantity"] == 1
    assert [row["id"] for row in expect(professional.request(ENDPOINT + "?view=tickets"), 200)["tickets"]] == [ticket_id]
    assert expect(other.request(ENDPOINT + "?view=tickets"), 200)["tickets"] == []
    expect(other.request(ENDPOINT + f"?view=ticket&ticketId={ticket_id}"), 404)
    expect(professional.request(ENDPOINT, {**ticket_request, "lines": [service_line]}), 409)
    checkout = {
        "action": "record", "requestKey": str(uuid.uuid4()), "paymentMethod": "cash",
        "ticketId": ticket_id, "ticketRevision": 1, "lines": ticket_lines,
    }
    expect(professional.request(ENDPOINT, checkout), 409)
    assert history(professional, product)["product"]["quantity"] == 1

    expect(professional.request(PRODUCTS, product_payload(id=product, price=1300)), 200)
    revised_lines = [{**product_line, "quantity": 1, "expectedPrice": 1300}, service_line]
    update = {
        "action": "update_ticket", "ticketId": ticket_id, "expectedRevision": 1,
        "requestKey": str(uuid.uuid4()), "lines": revised_lines,
    }
    assert expect(professional.request(ENDPOINT, update), 200) == {
        "ticketId": ticket_id, "revision": 2, "duplicate": False,
    }
    assert expect(professional.request(ENDPOINT, update), 200) == {
        "ticketId": ticket_id, "revision": 2, "duplicate": True,
    }
    expect(professional.request(ENDPOINT, {
        **update, "requestKey": str(uuid.uuid4()), "expectedRevision": 1,
    }), 409)
    checkout.update({"ticketRevision": 2, "lines": revised_lines})
    ticket_sale_id = expect(professional.request(ENDPOINT, checkout), 201)["saleId"]
    assert expect(professional.request(ENDPOINT, checkout), 200) == {"saleId": ticket_sale_id, "duplicate": True}
    assert expect(professional.request(ENDPOINT + "?view=ticket&ticketId=" + str(ticket_id)), 404)
    assert history(professional, product)["product"]["quantity"] == 0

    cancelled_ticket = expect(professional.request(ENDPOINT, {
        "action": "save_ticket", "requestKey": str(uuid.uuid4()), "lines": [service_line],
    }), 201)
    cancel_ticket = {
        "action": "cancel_ticket", "ticketId": cancelled_ticket["ticketId"], "expectedRevision": 1,
    }
    assert expect(professional.request(ENDPOINT, cancel_ticket), 200)["duplicate"] is False
    assert expect(professional.request(ENDPOINT, cancel_ticket), 200)["duplicate"] is True
    assert expect(professional.request(ENDPOINT + "?view=tickets"), 200)["tickets"] == []

    gifts = "professional-gift-cards.php"
    expect(guest.request(gifts), 401)
    expect(customer.request(gifts), 403)
    expect(professional.request(gifts, {"action": "issue", "valueDzd": 2000, "paymentMethod": "cash", "requestKey": str(uuid.uuid4())}, csrf=False), 403)
    for bad_value in (499, 10000001, 1.5, "2000", True):
        expect(professional.request(gifts, {"action": "issue", "valueDzd": bad_value, "paymentMethod": "cash", "requestKey": str(uuid.uuid4())}), 422)
    gift_request = {"action": "issue", "valueDzd": 2000, "paymentMethod": "cash", "requestKey": str(uuid.uuid4())}
    issued = expect(professional.request(gifts, gift_request), 201)
    assert len(issued["code"]) == 32 and issued["valueDzd"] == 2000
    replay = expect(professional.request(gifts, gift_request), 200)
    assert replay["duplicate"] and replay["code"] is None and replay["saleId"] == issued["saleId"]
    card_list = expect(professional.request(ENDPOINT + "?view=cards"), 200)["cards"]
    assert len(card_list) == 1 and "code" not in card_list[0]
    assert expect(professional.request(ENDPOINT + "?view=cards&status=expired"), 200)["cards"] == []
    assert expect(other.request(ENDPOINT + "?view=cards"), 200)["cards"] == []
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=cards-csv") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert len(rows) == 2 and rows[1][0] == str(issued["cardId"])
    assert rows[1][3:] == ["2000", "2000", "Active"]
    voucher_sale = {
        "action": "record", "requestKey": str(uuid.uuid4()), "paymentMethod": "cash",
        "giftCardCode": f"{issued['code'][:8]} {issued['code'][8:]}",
        "lines": [service_line],
    }
    expect(other.request(ENDPOINT, voucher_sale), 409)
    redeemed = expect(professional.request(ENDPOINT, voucher_sale), 201)
    assert redeemed["totalDzd"] == 500 and redeemed["giftCardAppliedDzd"] == 500
    assert redeemed["collectedDzd"] == 0 and redeemed["giftCardRemainingDzd"] == 1500
    overview = expect(professional.request(ENDPOINT + "?view=overview"), 200)
    assert overview["summary"]["gift_card_dzd"] == 500
    assert overview["summary"]["received_dzd"] == 6700
    gift_payments = expect(professional.request(payments + "&method=gift_card"), 200)
    assert gift_payments["totals"] == {"collected": 0, "gift": 500}
    assert len(gift_payments["entries"]) == 1
    remaining = expect(professional.request(ENDPOINT + "?view=cards"), 200)["cards"][0]["balance_dzd"]
    assert remaining == 1500
    expect(professional.request(ENDPOINT, voucher_sale), 200)
    refund = {"action": "void", "saleId": redeemed["saleId"], "reason": "Correction carte cadeau"}
    expect(professional.request(ENDPOINT, refund), 200)
    assert expect(professional.request(ENDPOINT + "?view=cards"), 200)["cards"][0]["balance_dzd"] == 2000
    assert expect(professional.request(ENDPOINT + "?view=overview"), 200)["summary"]["gift_card_dzd"] == 0
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=payments-csv&method=gift_card") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert len(rows) == 3 and {tuple(row[3:]) for row in rows[1:]} == {
        ("Carte cadeau", "0", "500"), ("Carte cadeau", "0", "-500"),
    }
    report = expect(professional.request(stats), 200)
    assert report["breakdown"]["other_dzd"] == 2000

    expect(professional.request("professional-salon.php", salon_payload(salon)), 200)
    staff = expect(professional.request("professional-staff.php", {
        "action": "save", "name": "Équipe test", "isActive": True,
    }), 200)["staff"][0]["id"]
    tomorrow = datetime.date.fromisoformat(report["to"]) + datetime.timedelta(days=1)
    booked = expect(professional.request("appointments.php", {
        "action": "book", "staffId": int(staff), "serviceIds": [service], "date": tomorrow.isoformat(),
        "time": "10:00", "expectedPrice": 500, "expectedDuration": 30,
        "newClient": {
            "firstName": "Client", "lastName": "Statistiques", "email": f"stats-{SUFFIX}@example.test",
            "phone": "0550123456", "dateOfBirth": "1994-05-06",
        },
    }), 201)
    assigned_sale = expect(professional.request(ENDPOINT, {
        **sale, "requestKey": str(uuid.uuid4()), "lines": [service_line], "appointmentId": booked["appointmentId"],
    }), 201)["saleId"]
    filtered = expect(professional.request(f"{stats}&staff={staff}"), 200)
    assert filtered["summary"]["sale_count"] == 1
    assert filtered["breakdown"] == {"services_dzd": 500, "products_dzd": 0, "other_dzd": 0}
    assert expect(professional.request(stats + "&staff=unassigned"), 200)["summary"] == report["summary"]
    expect(other.request(f"{stats}&staff={staff}"), 404)
    expect(professional.request(ENDPOINT, {"action": "void", "saleId": assigned_sale, "reason": "Correction"}), 200)
    filtered = expect(professional.request(f"{stats}&staff={staff}"), 200)
    assert filtered["summary"]["void_count"] == 1 and filtered["breakdown"]["services_dzd"] == 0
    team_path = ENDPOINT + "?view=team-report"
    team = expect(professional.request(team_path), 200)["entries"]
    assert len(team) == 2
    assigned, unassigned = team
    assert int(assigned["staff_id"]) == int(staff) and assigned["staff_name"] == "Équipe test"
    assert [int(assigned[key]) for key in ("sale_count", "void_count", "gross_dzd", "net_dzd")] == [1, 1, 500, 0]
    assert unassigned["staff_id"] is None and int(unassigned["net_dzd"]) == report["summary"]["net_dzd"]
    assert expect(other.request(team_path), 200)["entries"] == []
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=team-report-csv") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert rows[1] == [str(staff), "Équipe test", "Actif", "1", "1", "500", "500", "0", "0"]
    assert filtered["average_basket_dzd"] == 500
    with professional.opener.open(f"{account_tests.BASE}/api/{ENDPOINT}?view=statistics-csv&staff={staff}") as response:
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig")), delimiter=";"))
    assert rows[1] == [filtered["from"], filtered["to"], "Équipe test"]
    assert ["Prestations nettes (DA)", "0"] in rows
    assert ["Panier moyen brut (DA)", "500,00"] in rows

    agenda = f"professional-agenda.php?date={tomorrow}"
    client_id = expect(professional.request(agenda), 200)["appointments"][0]["client_id"]
    services = expect(professional.request("professional-services.php", {
        **service_payload, "name": "Soin", "price": 700,
    }), 200)["services"]
    soin = next(item["id"] for item in services if item["name"] == "Soin")
    booking = expect(professional.request("appointments.php", {
        "action": "book", "staffId": staff, "clientId": client_id, "serviceIds": [service, soin],
        "date": tomorrow.isoformat(), "time": "11:00", "expectedPrice": 1200, "expectedDuration": 60,
    }), 201)
    expect(professional.request("professional-services.php", {
        **service_payload, "id": service, "price": 800, "name": "Nouveau tarif", "isActive": False,
    }), 200)
    expect(professional.request(PRODUCTS, product_payload(id=product, name="Shampooing", price=1300)), 200)
    serum_data = product_payload(name="Sérum", reference="SER", price=400)
    serum = expect(professional.request(PRODUCTS, serum_data), 200)["productId"]
    expect(move(professional, product, 5), 200)
    expect(move(professional, serum, 2), 200)
    expect(professional.request(PRODUCTS, {**serum_data, "id": serum, "isActive": False}), 200)
    reserved = [service_line, {**service_line, "id": soin, "expectedPrice": 700}]
    shampoo = {**product_line, "expectedPrice": 1300}
    extra = {**product_line, "id": serum, "expectedPrice": 400, "quantity": 1}
    mixed = {
        **sale, "appointmentId": booking["appointmentId"], "requestKey": str(uuid.uuid4()),
        "giftCardCode": issued["code"], "lines": [*reserved, shampoo, extra],
    }
    expect(professional.request(ENDPOINT, mixed), 409)  # Archived product.
    expect(professional.request(PRODUCTS, {**serum_data, "id": serum}), 200)
    expect(other.request(ENDPOINT, mixed), 409)
    expect(professional.request(ENDPOINT, {**mixed, "ticketId": ticket_id, "ticketRevision": 2}), 422)
    for lines, status in (
        ([shampoo], 409),
        ([service_line, shampoo], 409),
        ([*reserved, {**service_line, "id": 999, "expectedPrice": 0}, shampoo], 409),
        ([{**service_line, "quantity": 2, "expectedPrice": 250}, reserved[1], shampoo], 409),
        ([{**service_line, "expectedPrice": 700}, {**reserved[1], "expectedPrice": 500}, extra], 409),
        ([*reserved, shampoo, shampoo], 422),
        ([*reserved, product_line], 409),  # Stale product price.
        ([*reserved, shampoo, {**extra, "quantity": 3}], 409),
        ([*reserved, {**product_line, "id": own_other_product}], 404),
    ):
        expect(professional.request(ENDPOINT, {**mixed, "lines": lines}), status)
    assert history(professional, product)["product"]["quantity"] == 5
    assert history(professional, serum)["product"]["quantity"] == 2
    assert expect(professional.request(ENDPOINT + "?view=cards"), 200)["cards"][0]["balance_dzd"] == 2000

    def settle(session):
        body = {**mixed, "requestKey": str(uuid.uuid4())}
        barrier.wait()
        return body, session.request(ENDPOINT, body)

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        attempts = list(pool.map(settle, (professional, second_session)))
    assert sorted(result[0] for _, result in attempts) == [201, 409], attempts
    request, result = next(attempt for attempt in attempts if attempt[1][0] == 201)
    receipt = expect(result, 201)
    assert (receipt["totalDzd"], receipt["giftCardAppliedDzd"], receipt["collectedDzd"]) == (4200, 2000, 2200)
    assert expect(professional.request(ENDPOINT, {**request, "lines": mixed["lines"][::-1]}), 200) == {
        "saleId": receipt["saleId"], "duplicate": True,
    }
    expect(professional.request(ENDPOINT, {**request, "lines": [*reserved, shampoo]}), 409)
    assert history(professional, product)["product"]["quantity"] == 3
    assert history(professional, serum)["product"]["quantity"] == 1
    detail = expect(professional.request(ENDPOINT + f"?view=sale&saleId={receipt['saleId']}"), 200)
    assert {(line["item_kind"], line["item_name"], line["quantity"], line["unit_price_dzd"]) for line in detail["lines"]} == {
        ("service", "Coupe", 1, 500), ("service", "Soin", 1, 700),
        ("product", "Shampooing", 2, 1300), ("product", "Sérum", 1, 400),
    }
    linked = next(row for row in expect(professional.request(agenda), 200)["appointments"] if row["id"] == booking["appointmentId"])
    assert linked["services"] == booking["services"] and linked["price_dzd"] == 1200 and linked["cash_sale_id"] == receipt["saleId"]
    assert expect(professional.request(f"{stats}&staff={staff}"), 200)["breakdown"] == {
        "services_dzd": 1200, "products_dzd": 3000, "other_dzd": 0,
    }
    ranking = "professional-client-statistics.php?view=ranking&metric="
    for metric, amount in (("total", 4200), ("services", 1200), ("products", 3000)):
        row, = expect(professional.request(ranking + metric), 200)["rows"]
        assert (row["id"], row["amount"]) == (client_id, amount)
    undo = {"action": "void", "saleId": receipt["saleId"], "reason": "Retour des produits et annulation"}
    for duplicate in (False, True):
        assert expect(professional.request(ENDPOINT, undo), 200)["duplicate"] is duplicate
    assert history(professional, product)["product"]["quantity"] == 5
    assert history(professional, serum)["product"]["quantity"] == 2
    assert expect(professional.request(ENDPOINT + "?view=cards"), 200)["cards"][0]["balance_dzd"] == 2000
    assert not expect(professional.request(ranking + "products"), 200)["rows"]
    expect(professional.request(ENDPOINT, mixed), 409)
    print("Cash checks passed: pending tickets, mixed appointments, stock, journal, client spending, gift cards and concurrency.")


if __name__ == "__main__":
    main()
