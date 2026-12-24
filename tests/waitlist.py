#!/usr/bin/env python3
"""Run with an empty disposable database and a multi-worker PHP server."""
import concurrent.futures
import datetime
import os

from bookings import Client, PASSWORD, SUFFIX, expect, new_client, new_professional, salon_payload


def main():
    guest, admin = Client(), Client()
    admin.token()
    email = f"waiting-admin-{SUFFIX}@example.test"
    expect(admin.request("setup-admin.php", {
        "setupToken": os.environ["BOOKILI_TEST_SETUP_TOKEN"], "email": email, "password": PASSWORD,
    }), 201)
    assert admin.login(email, PASSWORD) == 200
    pro, salon = new_professional(admin, 1)
    other_pro, other_salon = new_professional(admin, 2)
    first, second, third = (new_client(n) for n in (1, 2, 3))
    prices = "professional-services.php"
    service = {"name": "Coupe", "category": "coiffeur", "duration": 30, "price": 1500, "isActive": True}
    first_id = expect(pro.request(prices, service), 200)["services"][0]["id"]
    second_id = expect(pro.request(prices, {**service, "name": "Soin"}), 200)["services"][1]["id"]
    foreign = expect(other_pro.request(prices, service), 200)["services"][0]["id"]
    settings = salon_payload(salon)
    for hours in settings["hours"]:
        hours["closes_at"] = "10:00"
    expect(pro.request("professional-salon.php", settings), 200)
    today = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1))).date()
    day, next_day, later = [(today + datetime.timedelta(days=offset)).isoformat() for offset in (5, 6, 7)]
    path = "waitlist.php"
    appointments = "appointments.php"
    agenda = f"professional-agenda.php?date={day}"
    availability = f"availability.php?salonId={salon['id']}&serviceIds={first_id},{second_id}&date={day}&anyStaff=1"
    join = {"action": "join", "salonId": salon["id"], "serviceIds": [first_id, second_id], "date": day}
    booking = {**join, "action": "book", "time": "09:00", "expectedPrice": 3000, "expectedDuration": 60}
    enable = {"action": "settings", "enabled": True}
    expect(guest.request(path), 401)
    expect(admin.request(path), 403)
    expect(first.request(path, enable), 403)
    expect(pro.request(path, enable, csrf=False), 403)
    expect(pro.request(path, {**enable, "enabled": "true"}), 422)
    assert not expect(pro.request(path), 200)["enabled"]
    expect(second.request(path, join), 409)
    expect(pro.request(path, enable), 200)
    assert not expect(other_pro.request(path), 200)["enabled"]
    expect(second.request(path, {**join, "salonId": other_salon["id"]}), 404)
    assert expect(second.request(path, join), 409)["code"] == "slot_available"
    booked = expect(first.request(appointments, booking), 201)["appointmentId"]
    assert expect(first.request(path, {**join, "serviceIds": [second_id, first_id]}), 409)["code"] == "already_booked"
    assert expect(guest.request(availability), 200)["waitlistAvailable"] is True
    assert not expect(first.request(availability + f"&appointmentId={booked}"), 200)["waitlistAvailable"]
    expect(second.request(path, join, csrf=False), 403)
    for bad in ({"serviceIds": [first_id, foreign]}, {"serviceIds": [first_id, first_id]}, {"serviceIds": []},
                {"staffId": 999999}, {"date": (today + datetime.timedelta(days=61)).isoformat()}):
        expect(second.request(path, {**join, **bad}), 422)
    expect(pro.request("professional-closures.php", {"action": "add", "date": later}), 200)
    assert not expect(guest.request(availability.replace(day, later)), 200)["waitlistAvailable"]
    expect(second.request(path, {**join, "date": later}), 422)

    again = Client()
    again.token()
    assert again.login(f"client-{SUFFIX}-2@example.test", PASSWORD) == 200
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda session: session.request(path, join), [second, again]))
    assert sorted(response[0] for response in results) == [201, 409], results
    assert expect(second.request(path, {**join, "serviceIds": [second_id, first_id]}), 409)["code"] == "already_waiting"
    entry = expect(second.request(path), 200)["entries"][0]
    assert entry["slot"] is None and not entry["paused"] and "client" not in entry
    assert entry["serviceName"] == "Coupe + Soin" and entry["serviceIds"] == [first_id, second_id]
    assert expect(pro.request(agenda), 200)["waitlistCount"] == 1
    assert not expect(pro.request(f"{path}?date={next_day}"), 200)["entries"]
    assert not expect(other_pro.request(path), 200)["entries"] and not expect(first.request(path), 200)["entries"]
    remove = {"action": "leave", "entryId": entry["id"]}
    expect(other_pro.request(path, remove), 404)
    expect(first.request(path, remove), 404)
    pro_entry = expect(pro.request(path), 200)["entries"][0]
    assert not pro_entry["canBook"] and pro_entry["client"]["first_name"] == "Client 2"
    expect(pro.request(path, {**join, "clientId": pro_entry["client"]["id"]}), 404)

    # A move frees the day, but a suggestion is never a hold or a reservation.
    expect(first.request(appointments, {**booking, "action": "reschedule", "appointmentId": booked,
                                       "expectedVersion": 1, "date": next_day}), 200)
    assert expect(second.request(path), 200)["entries"][0]["slot"] == {
        "time": "09:00", "staffId": None, "staffName": None, "duration": 60, "price": 3000,
    }
    assert not expect(second.request(appointments), 200)["appointments"]
    expect(pro.request(path, {**enable, "enabled": False}), 200)
    paused = expect(second.request(path), 200)["entries"][0]
    assert paused["paused"] and paused["slot"] is None
    expect(pro.request(path, enable), 200)
    expect(pro.request("professional-salon.php", {**settings, "isPublic": False}), 200)
    assert expect(second.request(path), 200)["entries"][0]["salonName"] is None
    assert expect(pro.request(path), 200)["entries"][0]["slot"] is None
    expect(pro.request("professional-salon.php", settings), 200)
    taken = expect(third.request(appointments, booking), 201)["appointmentId"]
    expect(second.request(appointments, booking), 409)
    assert expect(second.request(path), 200)["entries"][0]["slot"] is None
    expect(pro.request(appointments, {"action": "cancel", "appointmentId": taken, "expectedVersion": 1}), 200)
    expect(pro.request(prices, {**service, "id": first_id, "price": 1700}), 200)
    assert expect(second.request(path), 200)["entries"][0]["slot"]["price"] == 3200
    expect(second.request(appointments, booking), 409)
    booking.update(expectedPrice=3200, serviceIds=[second_id, first_id])
    expect(second.request(appointments, booking), 201)
    assert not expect(second.request(path), 200)["entries"] and not expect(pro.request(path), 200)["entries"]

    # A professional can take a request by phone for a known client. Staff restrictions
    # still apply after the reserved time becomes free.
    member = {"action": "save", "name": "Lina", "isActive": True}
    staff = "professional-staff.php"
    staff_id = expect(pro.request(staff, member), 200)["staff"][0]["id"]
    client_id = expect(pro.request("professional-agenda.php?clients=Client%201"), 200)["clients"][0]["id"]
    manual = {**join, "clientId": client_id, "staffId": staff_id}
    manual_id = expect(pro.request(path, manual), 201)["entryId"]
    assert expect(first.request(path), 200)["entries"][0]["joinedBySalon"]
    second_appointment = expect(second.request(appointments), 200)["appointments"][0]
    expect(second.request(appointments, {"action": "cancel", "appointmentId": second_appointment["id"], "expectedVersion": 1}), 200)
    assert expect(pro.request(path), 200)["entries"][0]["slot"]["staffId"] == staff_id
    edit_staff = {**member, "staffId": staff_id}
    expect(pro.request(staff, {**edit_staff, "serviceIds": [first_id]}), 200)
    assert expect(first.request(path), 200)["entries"][0]["slot"] is None
    expect(pro.request(staff, {**edit_staff, "serviceIds": None}), 200)
    expect(pro.request("professional-staff-absences.php", {
        "action": "add", "staffId": staff_id, "startDate": day, "endDate": day,
    }), 200)
    assert expect(pro.request(path), 200)["entries"][0]["slot"] is None
    expect(pro.request(path, {"action": "leave", "entryId": manual_id}), 200)
    expect(third.request(path, {**join, "date": next_day}), 201)
    third_entry = expect(third.request(path), 200)["entries"][0]
    expect(third.request(path, {"action": "leave", "entryId": third_entry["id"]}), 200)
    assert not expect(pro.request(path), 200)["entries"]

    # Moving an existing appointment also fulfills the request, even in a different service order.
    future = (today + datetime.timedelta(days=8)).isoformat()
    move = expect(third.request(appointments, {**booking, "staffId": staff_id, "date": future}), 201)["appointmentId"]
    expect(third.request(path, {**join, "date": next_day}), 201)
    expect(first.request(appointments, {"action": "cancel", "appointmentId": booked, "expectedVersion": 2}), 200)
    offered = expect(pro.request(path), 200)["entries"][0]
    assert offered["canBook"] and offered["slot"]["time"] == "09:00"
    expect(pro.request(appointments, {**booking, "action": "reschedule", "appointmentId": move, "expectedVersion": 1,
                                     "date": next_day, "staffId": staff_id}), 200)
    assert not expect(third.request(path), 200)["entries"] and not expect(pro.request(path), 200)["entries"]
    print("Waitlist passed: access, concurrent signup, live offers, skills, rescheduling, conflicts and removal.")


if __name__ == "__main__":
    main()
