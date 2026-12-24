#!/usr/bin/env python3
"""Use only with a fresh disposable database and a PHP test server."""

import datetime
import os
import uuid

from bookings import Client, PASSWORD, SUFFIX, expect, new_client, new_professional, salon_payload


ENDPOINT = "professional-clients.php"
FIELDS = "professional-client-fields.php"


def main():
    guest, admin = Client(), Client()
    admin.token()
    email = f"clients-admin-{SUFFIX}@example.test"
    expect(admin.request("setup-admin.php", {
        "setupToken": os.environ["BOOKILI_TEST_SETUP_TOKEN"], "email": email, "password": PASSWORD,
    }), 201)
    assert admin.login(email, PASSWORD) == 200
    professional, salon = new_professional(admin, 1)
    other_professional, other_salon = new_professional(admin, 2)
    client = new_client(1)

    service = expect(professional.request("professional-services.php", {
        "name": "Coupe test", "category": "coiffeur", "duration": 30, "price": 1800, "isActive": True,
    }), 200)["services"][0]
    expect(professional.request("professional-salon.php", salon_payload(salon)), 200)
    date = (
        datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1))).date()
        + datetime.timedelta(days=30)
    ).isoformat()
    booking = {
        "action": "book", "salonId": int(salon["id"]), "serviceId": int(service["id"]),
        "date": date, "time": "10:00", "expectedPrice": 1800, "expectedDuration": 30,
    }
    appointment_id = expect(client.request("appointments.php", booking), 201)["appointmentId"]
    appointment_note = "Coupe en douceur à privilégier."
    expect(professional.request("professional-agenda.php", {
        "appointmentId": appointment_id, "note": appointment_note,
    }), 200)

    expect(guest.request(ENDPOINT), 401)
    expect(client.request(ENDPOINT), 403)
    assert expect(other_professional.request(ENDPOINT), 200)["clients"] == []
    directory = expect(professional.request(ENDPOINT), 200)
    assert directory["total"] == 1 and len(directory["clients"]) == 1
    row = directory["clients"][0]
    assert row["first_name"] == "Client 1" and row["email"] == f"client-{SUFFIX}-1@example.test"
    assert row["appointment_count"] == 1
    for query in ("Client 1", "0550123456", f"client-{SUFFIX}-1@example.test"):
        assert len(expect(professional.request(f"{ENDPOINT}?q={query.replace(' ', '%20')}"), 200)["clients"]) == 1
    expect(professional.request(ENDPOINT + "?q=C"), 422)

    detail_path = f"{ENDPOINT}?clientId={row['id']}"
    expect(guest.request(detail_path), 401)
    expect(client.request(detail_path), 403)
    expect(other_professional.request(detail_path), 404)
    detail = expect(professional.request(detail_path), 200)
    assert detail["client"]["private_note"] == ""
    assert detail["client"]["appointment_count"] == 1
    assert detail["client"]["paid_visit_days"] == 0 and detail["client"]["last_paid_visit"] is None
    assert detail["client"]["average_visit_interval_days"] is None
    assert detail["client"]["total_collected_dzd"] == detail["client"]["total_gift_card_dzd"] == 0
    assert len(detail["appointments"]) == 1 and detail["appointments"][0]["private_note"] == appointment_note

    note = "Préférence : prévenir avant le brushing.\nInformations privées au salon."
    save = {"action": "save_note", "clientId": row["id"], "note": note}
    expect(professional.request(ENDPOINT, save, csrf=False), 403)
    expect(client.request(ENDPOINT, save), 403)
    expect(other_professional.request(ENDPOINT, save), 404)
    expect(professional.request(ENDPOINT, {**save, "note": "x" * 4001}), 422)
    saved = expect(professional.request(ENDPOINT, save), 200)
    assert saved["updatedAt"]
    detail = expect(professional.request(detail_path), 200)
    assert detail["client"]["private_note"] == note
    assert detail["appointments"][0]["private_note"] == appointment_note

    expect(professional.request(ENDPOINT, {**save, "note": ""}), 200)
    assert expect(professional.request(detail_path), 200)["client"]["private_note"] == ""
    expect(professional.request(ENDPOINT + "?clientId=999999"), 404)
    expect(professional.request(ENDPOINT + "?page=0"), 422)
    fields = {
        "firstName": "Nadia", "lastName": "Test", "phone": "+213 550 12 34 56",
        "dateOfBirth": "1989-06-02", "email": f"manual-{SUFFIX}@example.test", "clientType": "woman", "wilaya": "16",
    }
    create = {"action": "create", "newClient": fields}
    expect(professional.request(ENDPOINT, create, csrf=False), 403)
    expect(client.request(ENDPOINT, create), 403)
    for invalid in ({"phone": "--------"}, {"dateOfBirth": "2099-01-01"}, {"dateOfBirth": "2025-02-29"},
                    {"clientType": "invalid"}, {"wilaya": "00"}, {"wilaya": 16}):
        expect(professional.request(ENDPOINT, {**create, "newClient": {**fields, **invalid}}), 422)
    primary = expect(professional.request(ENDPOINT, create), 201)["clientId"]
    expect(professional.request(ENDPOINT, create), 409)
    expect(other_professional.request(ENDPOINT, create), 409)
    main_path = f"{ENDPOINT}?clientId={primary}"
    expect(other_professional.request(main_path), 404)
    assert expect(professional.request(main_path), 200)["appointments"] == []
    manual = expect(professional.request(ENDPOINT + "?q=Nadia"), 200)["clients"]
    assert len(manual) == 1 and manual[0]["id"] == primary and manual[0]["appointment_count"] == 0
    matches = expect(professional.request("professional-agenda.php?clients=Nadia"), 200)["clients"]
    assert [entry["id"] for entry in matches] == [primary]
    expect(professional.request(ENDPOINT, {**save, "clientId": primary, "note": "Fiche principale"}), 200)
    expect(professional.request(ENDPOINT, save), 200)
    manual_booking = {**booking, "clientId": primary, "time": "11:00"}
    expect(other_professional.request("appointments.php", manual_booking), 404)
    manual_id = expect(professional.request("appointments.php", manual_booking), 201)["appointmentId"]
    expect(professional.request("professional-cash.php", {
        "action": "record", "appointmentId": appointment_id, "requestKey": str(uuid.uuid4()), "paymentMethod": "cash",
        "lines": [{"kind": "service", "id": int(service["id"]), "quantity": 1, "expectedPrice": 1800}],
    }), 201)
    other_service = expect(other_professional.request("professional-services.php", {
        "name": "Soin", "category": "coiffeur", "duration": 30, "price": 1800, "isActive": True,
    }), 200)["services"][0]
    expect(other_professional.request("professional-salon.php", salon_payload(other_salon)), 200)
    expect(client.request("appointments.php", {
        **booking, "salonId": other_salon["id"], "serviceId": other_service["id"], "time": "12:00",
    }), 201)
    field = {"label": "Référence couleur", "type": "text", "required": False, "active": True}
    expect(guest.request(FIELDS), 401)
    expect(client.request(FIELDS), 403)
    expect(professional.request(FIELDS, field, csrf=False), 403)
    for invalid in ({"type": "unknown"}, {"label": " "}, {"label": "é" * 81}, {"required": 1}):
        expect(professional.request(FIELDS, {**field, **invalid}), 422)
    color = expect(professional.request(FIELDS, field), 200)["fields"][0]
    expect(professional.request(FIELDS, {**field, "label": "référence couleur"}), 409)
    expect(professional.request(FIELDS, {**color, "type": "date"}), 422)
    expect(other_professional.request(FIELDS, color), 404)
    assert expect(other_professional.request(FIELDS), 200)["fields"] == []
    color_key = str(color["id"])
    custom = {"action": "save_fields", "clientId": row["id"], "customFields": {color_key: "Acajou"}}
    local = {**custom, "clientType": "other", "wilaya": "01"}
    expect(professional.request(ENDPOINT, {**local, "wilaya": "59"}), 422)
    expect(professional.request(ENDPOINT, local), 200)
    expect(professional.request(ENDPOINT, custom, csrf=False), 403)
    expect(other_professional.request(ENDPOINT, custom), 422)
    expect(professional.request(ENDPOINT, custom), 200)
    for invalid in ("x" * 256, None, 1):
        expect(professional.request(ENDPOINT, {**custom, "customFields": {color_key: invalid}}), 422)
    expect(professional.request(ENDPOINT, {**custom, "clientId": primary, "customFields": {color_key: "Cuivre"}}), 200)
    assert not {"customFields", "clientType", "wilaya"}.intersection(expect(client.request("client-profile.php"), 200)["profile"])
    other_record = expect(other_professional.request(detail_path), 200)["client"]
    assert other_record["customFields"] == {} and other_record["wilaya"] is None and other_record["clientType"] is None
    duplicates = ENDPOINT + "?view=duplicates"
    pairs = expect(professional.request(duplicates), 200)["pairs"]
    assert len(pairs) == 1 and pairs[0]["reason"] == "Même téléphone"
    assert {pairs[0]["first"]["id"], pairs[0]["second"]["id"]} == {primary, row["id"]}
    assert expect(other_professional.request(duplicates), 200)["pairs"] == []
    merge = {"action": "merge", "clientId": primary, "sourceId": row["id"]}
    expect(professional.request(ENDPOINT, merge, csrf=False), 403)
    expect(other_professional.request(ENDPOINT, merge), 404)
    expect(professional.request(ENDPOINT, {**merge, "sourceId": primary}), 422)
    expect(professional.request(ENDPOINT, merge), 200)
    delete = {"action": "delete", "clientId": row["id"]}
    expect(professional.request(ENDPOINT, delete), 404)
    expect(professional.request(ENDPOINT, {**delete, "clientId": primary}), 409)
    expect(professional.request(ENDPOINT, custom), 404)
    expect(professional.request(ENDPOINT, merge), 404)
    expect(professional.request(ENDPOINT, save), 404)
    expect(professional.request("appointments.php", {**manual_booking, "clientId": row["id"], "time": "13:00"}), 404)
    assert expect(professional.request(duplicates), 200)["pairs"] == []
    assert expect(professional.request(ENDPOINT), 200)["total"] == 1
    by_alias = expect(professional.request(ENDPOINT + "?q=Client%201"), 200)["clients"]
    assert len(by_alias) == 1 and by_alias[0]["id"] == primary and by_alias[0]["appointment_count"] == 2
    assert expect(professional.request("professional-agenda.php?clients=Client%201"), 200)["clients"][0]["id"] == primary
    grouped = expect(professional.request(detail_path), 200)
    assert grouped["client"]["clientType"] == "woman" and grouped["client"]["wilaya"] == "16"
    assert grouped["linkedClients"][0]["wilaya"] == "01"
    assert grouped["client"]["customFields"] == {color_key: "Cuivre"}
    assert grouped["linkedClients"][0]["customFields"] == {color_key: "Acajou"}
    assert grouped["client"]["id"] == primary and grouped["client"]["private_note"] == "Fiche principale"
    assert grouped["linkedClients"][0]["private_note"] == note and grouped["client"]["total_spent_dzd"] == 1800
    assert {item["id"] for item in grouped["appointments"]} == {appointment_id, manual_id}
    assert all(int(item["id"]) != manual_id for item in expect(client.request("appointments.php"), 200)["appointments"])
    other_detail = expect(other_professional.request(detail_path), 200)
    assert other_detail["client"]["id"] == row["id"] and other_detail["client"]["private_note"] == ""
    assert not other_detail["linkedClients"] and len(other_detail["appointments"]) == 1
    expect(client.request("appointments.php", {**booking, "time": "14:00"}), 201)
    assert expect(professional.request(main_path), 200)["client"]["appointment_count"] == 3

    def add(extra, **changes):
        new_fields = {**fields, "email": f"{extra}-{SUFFIX}@example.test", **changes}
        return expect(professional.request(ENDPOINT, {**create, "newClient": new_fields}), 201)["clientId"]

    unrelated = add("unrelated", firstName="Autre", phone="0660112233")
    expect(professional.request(ENDPOINT, {**merge, "sourceId": unrelated}), 409)
    same_name = add("identity", firstName="NADIA", phone="0770112233")
    assert expect(professional.request(duplicates), 200)["pairs"][0]["reason"].startswith("Même nom")
    expect(professional.request(ENDPOINT, {**merge, "clientId": same_name, "sourceId": primary}), 409)
    separate = {**merge, "action": "unmerge"}
    expect(other_professional.request(ENDPOINT, separate), 404)
    expect(professional.request(ENDPOINT, separate), 200)
    expect(professional.request(ENDPOINT, separate), 404)
    assert expect(professional.request(main_path), 200)["client"]["total_spent_dzd"] == 0
    restored = expect(professional.request(detail_path), 200)
    assert restored["client"]["wilaya"] == "01" and restored["client"]["clientType"] == "other"
    expect(professional.request(ENDPOINT, {**local, "wilaya": "", "clientType": ""}), 200)
    cleared = expect(professional.request(detail_path), 200)["client"]
    assert cleared["wilaya"] is None and cleared["clientType"] is None
    assert restored["client"]["customFields"] == {color_key: "Acajou"}
    assert restored["client"]["private_note"] == note and restored["client"]["appointment_count"] == 2
    assert restored["client"]["total_spent_dzd"] == 1800
    family = add("family", firstName="Sami", phone="00213-550-12-34-56")
    phone_pairs = [pair for pair in expect(professional.request(duplicates), 200)["pairs"] if pair["reason"] == "Même téléphone"]
    assert len(phone_pairs) == 3 and any({p["first"]["id"], p["second"]["id"]} == {primary, family} for p in phone_pairs)

    deleted = ENDPOINT + "?view=deleted"
    restore = {**delete, "action": "restore"}
    expect(professional.request(ENDPOINT, delete, csrf=False), 403)
    expect(other_professional.request(ENDPOINT, {**delete, "clientId": primary}), 404)
    expect(professional.request(ENDPOINT, restore), 404)
    expect(professional.request(ENDPOINT, delete), 200)
    expect(professional.request(ENDPOINT, delete), 404)
    assert expect(professional.request(ENDPOINT + "?q=Client%201"), 200)["total"] == 0
    assert expect(professional.request("professional-agenda.php?clients=Client%201"), 200)["clients"] == []
    assert all(row["id"] not in (p["first"]["id"], p["second"]["id"]) for p in expect(professional.request(duplicates), 200)["pairs"])
    expect(professional.request(ENDPOINT, merge), 404)
    assert expect(professional.request(detail_path), 410)["code"] == "client_archived"
    day = expect(professional.request(f"professional-agenda.php?date={date}"), 200)
    assert next(item for item in day["appointments"] if item["id"] == appointment_id)["private_note"] == appointment_note
    expect(professional.request(ENDPOINT, custom), 404)
    expect(professional.request(ENDPOINT, save), 404)
    expect(professional.request("appointments.php", {**manual_booking, "clientId": row["id"], "time": "15:00"}), 404)
    expect(other_professional.request(ENDPOINT, restore), 404)
    assert expect(other_professional.request(deleted), 200)["total"] == 0
    assert expect(other_professional.request(detail_path), 200)["client"]["id"] == row["id"]
    expect(client.request("appointments.php", {**booking, "time": "15:00"}), 201)
    trash = expect(professional.request(deleted + "&q=Client%201"), 200)
    assert trash["total"] == 1 and trash["clients"][0]["deleted_at"]
    expect(professional.request(ENDPOINT, restore), 200)
    assert expect(professional.request(deleted), 200)["total"] == 0
    returned = expect(professional.request(detail_path), 200)["client"]
    assert returned["appointment_count"] == 3 and returned["private_note"] == note
    assert returned["customFields"] == {color_key: "Acajou"} and returned["total_spent_dzd"] == 1800

    expect(professional.request(FIELDS, {**color, "active": False}), 200)
    hidden = expect(professional.request(detail_path), 200)
    assert hidden["fields"] == [] and hidden["client"]["customFields"] == {}
    expect(professional.request(ENDPOINT, custom), 422)
    expect(professional.request(FIELDS, {**color, "label": "Teinte"}), 200)
    assert expect(professional.request(detail_path), 200)["client"]["customFields"] == {color_key: "Acajou"}
    expect(professional.request(ENDPOINT, {**custom, "customFields": {color_key: ""}}), 200)
    assert expect(professional.request(detail_path), 200)["client"]["customFields"] == {}
    date_field = expect(professional.request(FIELDS, {**field, "label": "Dernier soin", "type": "date"}), 200)["fields"][-1]
    choice = expect(professional.request(FIELDS, {
        **field, "label": "Café", "type": "yes_no", "required": True,
    }), 200)["fields"][-1]
    expect(professional.request(ENDPOINT, save), 200)
    expect(professional.request(ENDPOINT, custom), 422)
    assert expect(professional.request(detail_path), 200)["client"]["customFields"] == {}
    new = {**fields, "email": f"fields-{SUFFIX}@example.test"}
    answers = {str(choice["id"]): "no", str(date_field["id"]): "2024-02-29"}
    for invalid in ({}, {str(choice["id"]): "maybe"}, {**answers, str(date_field["id"]): "2025-02-29"}):
        expect(professional.request(ENDPOINT, {**create, "newClient": {**new, "customFields": invalid}}), 422)
    extra_id = add("fields", customFields=answers)
    assert expect(professional.request(f"{ENDPOINT}?clientId={extra_id}"), 200)["client"]["customFields"] == answers
    walk_in = {**booking, "time": "16:00", "newClient": {**fields, "firstName": "Nora", "email": f"walk-in-{SUFFIX}@example.test"}}
    expect(professional.request("appointments.php", walk_in), 422)
    walk_in["newClient"]["customFields"] = answers
    walk_in_id = expect(professional.request("appointments.php", walk_in), 201)["appointmentId"]
    matches = expect(professional.request(ENDPOINT + "?q=walk-in"), 200)["clients"]
    assert expect(professional.request(f"{ENDPOINT}?clientId={matches[0]['id']}"), 200)["client"]["customFields"] == answers
    expect(professional.request(ENDPOINT, {**delete, "clientId": matches[0]["id"]}), 200)
    expect(professional.request("appointments.php", {
        "action": "cancel", "appointmentId": walk_in_id, "expectedVersion": 1,
    }), 200)
    journal = "professional-cancellations.php?by=salon"
    archived, = expect(professional.request(journal), 200)["appointments"]
    assert archived["archived"] and archived["client"] is None and archived["cancelled_by"] == "salon"
    assert "phone_number" not in archived and "email" not in archived
    resume = {**booking, "time": "16:00", "clientId": matches[0]["id"], "rebookFrom": walk_in_id}
    expect(professional.request("appointments.php", resume), 404)
    expect(professional.request(ENDPOINT, {**restore, "clientId": matches[0]["id"]}), 200)
    assert expect(professional.request(ENDPOINT + "?q=walk-in"), 200)["clients"][0]["appointment_count"] == 0
    expect(client.request("appointments.php", resume), 403)
    expect(other_professional.request("appointments.php", {**resume, "clientId": row["id"]}), 409)
    link = {**merge, "sourceId": matches[0]["id"]}
    expect(professional.request(ENDPOINT, link), 200)
    linked, = expect(professional.request(journal + "&q=Nadia"), 200)["appointments"]
    assert linked["merged"] and linked["first_name"] == "Nora" and linked["client"]["id"] == primary
    expect(professional.request("appointments.php", resume), 404)
    expect(professional.request(ENDPOINT, {**link, "action": "unmerge"}), 200)
    expect(professional.request("appointments.php", {**resume, "clientId": primary}), 409)
    expect(professional.request("appointments.php", {**resume, "time": "10:00"}), 409)
    expect(professional.request("appointments.php", {**resume, "expectedPrice": 1200}), 409)
    replacement = expect(professional.request("appointments.php", resume), 201)["appointmentId"]
    assert replacement != walk_in_id
    expect(professional.request("appointments.php", {**resume, "time": "16:30"}), 409)
    original, = expect(professional.request(journal), 200)["appointments"]
    assert original["id"] == walk_in_id and original["replacement_start"] == date + " 16:00:00"
    assert original["replacement_status"] == "confirmed" and not original["client"]
    records = expect(professional.request(f"{ENDPOINT}?clientId={resume['clientId']}"), 200)["appointments"]
    assert {b["id"]: b["status"] for b in records} == {walk_in_id: "cancelled", replacement: "confirmed"}
    expect(client.request("appointments.php", {**booking, "time": "16:30"}), 201)
    print("Professional clients passed: creation, search, local fields, trash, restoration, notes, merges and isolation.")


if __name__ == "__main__":
    main()
