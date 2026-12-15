BOOKING = {
    "passenger_name": "Amine Malki",
    "origin": "Alger",
    "destination": "Oran",
    "travel_date": "2027-01-15",
}


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "booking-service",
        "version": "test",
    }


def test_create_booking(client):
    response = client.post("/bookings", json=BOOKING)
    assert response.status_code == 201
    ticket = response.json()
    assert ticket["qr_data"] == f"TICKET:{ticket['ticket_id']}"
    assert ticket["status"] == "valid"
    assert ticket["price"] == 50
    assert client.get(f"/bookings/{ticket['ticket_id']}").json() == ticket
    assert client.get("/bookings").json() == [ticket]


def test_create_booking_with_same_origin_and_destination(client):
    response = client.post("/bookings", json={**BOOKING, "destination": BOOKING["origin"]})
    assert response.status_code == 422


def test_read_unknown_booking(client):
    response = client.get("/bookings/unknown")
    assert response.status_code == 404
    assert response.json() == {"detail": "Ticket not found"}


def test_booking_qr_is_png(client):
    ticket_id = client.post("/bookings", json=BOOKING).json()["ticket_id"]
    response = client.get(f"/bookings/{ticket_id}/qr")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content.startswith(b"\x89PNG")


def test_use_ticket_twice(client):
    ticket_id = client.post("/bookings", json=BOOKING).json()["ticket_id"]
    response = client.post(f"/tickets/{ticket_id}/use")
    assert response.status_code == 200
    assert response.json() == {"ticket_id": ticket_id, "status": "used"}

    response = client.post(f"/tickets/{ticket_id}/use")
    assert response.status_code == 409
    assert response.json() == {"detail": "Ticket already used"}


def test_use_unknown_ticket(client):
    response = client.post("/tickets/unknown/use")
    assert response.status_code == 404
    assert response.json() == {"detail": "Ticket not found"}


def test_web_interface(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    assert "Smart Transit" in response.text
    assert client.get("/static/app.js").status_code == 200
