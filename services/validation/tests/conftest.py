import os
import tempfile

import httpx
import pytest
from fastapi.testclient import TestClient

_bootstrap_dir = tempfile.mkdtemp(prefix="validation-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_bootstrap_dir}/bootstrap.db"

from app import database
from app.main import app, get_booking_client


@pytest.fixture
def client(tmp_path):
    database.configure_database(f"sqlite:///{tmp_path / 'validation.db'}")
    used_tickets = set()
    calls = []
    fail_transport = {"enabled": False}

    def handler(request):
        calls.append(request.url.path)
        if fail_transport["enabled"]:
            raise httpx.ConnectError("booking unavailable", request=request)
        ticket_id = request.url.path.split("/")[-2]
        if ticket_id == "00000000-0000-0000-0000-000000000404":
            return httpx.Response(404)
        if ticket_id in used_tickets:
            return httpx.Response(409)
        used_tickets.add(ticket_id)
        return httpx.Response(200)

    def override_booking_client():
        mock_client = httpx.Client(
            base_url="http://booking",
            transport=httpx.MockTransport(handler),
        )
        try:
            yield mock_client
        finally:
            mock_client.close()

    app.dependency_overrides[get_booking_client] = override_booking_client
    with TestClient(app) as test_client:
        test_client.booking_calls = calls
        test_client.fail_transport = fail_transport
        yield test_client
    app.dependency_overrides.clear()
    database.engine.dispose()
