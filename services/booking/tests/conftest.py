import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine


@pytest.fixture
def client(tmp_path, monkeypatch):
    database_url = f"sqlite:///{tmp_path / 'booking.db'}"
    monkeypatch.setenv("DATABASE_URL", database_url)
    monkeypatch.setenv("APP_VERSION", "test")
    monkeypatch.setenv("TICKET_PRICE", "50")

    from app import database, main

    engine = create_engine(database_url, connect_args={"check_same_thread": False})
    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(main, "engine", engine)
    try:
        with TestClient(main.app) as test_client:
            yield test_client
    finally:
        engine.dispose()
