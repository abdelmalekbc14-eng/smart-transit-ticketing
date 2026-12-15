def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "validation-service",
        "version": "dev",
    }


def test_validation_accepted(client):
    response = client.post("/validate", json={"qr_data": "TICKET:11111111-1111-4111-8111-111111111111"})
    assert response.status_code == 200
    assert response.json()["result"] == "accepted"


def test_validation_already_used(client):
    qr_data = "TICKET:22222222-2222-4222-8222-222222222222"
    assert client.post("/validate", json={"qr_data": qr_data}).json()["result"] == "accepted"
    assert client.post("/validate", json={"qr_data": qr_data}).json()["result"] == "already_used"


def test_validation_unknown_ticket(client):
    response = client.post("/validate", json={"qr_data": "TICKET:00000000-0000-0000-0000-000000000404"})
    assert response.status_code == 200
    assert response.json()["result"] == "unknown"


def test_invalid_format_does_not_call_booking(client):
    response = client.post("/validate", json={"qr_data": "not-a-ticket"})
    assert response.status_code == 200
    assert response.json()["result"] == "unknown"
    assert response.json()["ticket_id"] is None
    assert client.booking_calls == []


def test_booking_connection_error_returns_503(client):
    client.fail_transport["enabled"] = True
    response = client.post("/validate", json={"qr_data": "TICKET:33333333-3333-4333-8333-333333333333"})
    assert response.status_code == 503
    assert response.json() == {"detail": "Booking service unavailable"}


def test_stats_count_saved_validations(client):
    qr_data = "TICKET:44444444-4444-4444-8444-444444444444"
    client.post("/validate", json={"qr_data": qr_data})
    client.post("/validate", json={"qr_data": qr_data})
    client.post("/validate", json={"qr_data": "invalid"})
    assert client.get("/stats").json() == {
        "total": 3,
        "accepted": 1,
        "already_used": 1,
        "unknown": 1,
        "acceptance_rate": 0.33,
    }


def test_stats_acceptance_rate_is_zero_without_validations(client):
    response = client.get("/stats")
    assert response.status_code == 200
    assert response.json()["acceptance_rate"] == 0.0


def test_metrics_include_validation_counter(client):
    client.post("/validate", json={"qr_data": "invalid"})
    response = client.get("/metrics")
    assert response.status_code == 200
    assert "ticket_validations_total" in response.text


def test_cors_allows_the_web_interface(client):
    response = client.options(
        "/validate",
        headers={
            "Origin": "http://localhost:30080",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "*"
