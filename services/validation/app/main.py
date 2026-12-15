import os
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, generate_latest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import database
from .booking_client import use_ticket
from .database import get_db
from .models import Validation
from .schemas import ValidationRecord, ValidationRequest, ValidationResponse, ValidationStats

BOOKING_URL = os.getenv("BOOKING_URL", "http://localhost:8000")
APP_VERSION = os.getenv("APP_VERSION", "dev")
ticket_validations = Counter("ticket_validations_total", "Ticket validations", ["result"])


def get_booking_client():
    client = httpx.Client(base_url=BOOKING_URL, timeout=5)
    try:
        yield client
    finally:
        client.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    for attempt in range(10):
        try:
            database.create_tables()
            break
        except Exception:
            if attempt == 9:
                raise
            time.sleep(2)
    yield


app = FastAPI(lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "validation-service", "version": APP_VERSION}


@app.post("/validate", response_model=ValidationResponse)
def validate(
    payload: ValidationRequest,
    db: Session = Depends(get_db),
    booking_client: httpx.Client = Depends(get_booking_client),
):
    ticket_id = None
    result = "unknown"
    if payload.qr_data.startswith("TICKET:"):
        try:
            ticket_id = str(UUID(payload.qr_data.removeprefix("TICKET:")))
        except ValueError:
            ticket_id = None
        if ticket_id is not None:
            try:
                status_code = use_ticket(booking_client, ticket_id)
            except httpx.HTTPError as exc:
                raise HTTPException(status_code=503, detail="Booking service unavailable") from exc
            results = {200: "accepted", 409: "already_used", 404: "unknown"}
            if status_code not in results:
                raise HTTPException(status_code=503, detail="Booking service unavailable")
            result = results[status_code]

    validated_at = datetime.now(timezone.utc).replace(tzinfo=None)
    validation = Validation(ticket_id=ticket_id, qr_data=payload.qr_data, result=result, validated_at=validated_at)
    db.add(validation)
    db.commit()
    ticket_validations.labels(result=result).inc()
    return ValidationResponse(ticket_id=ticket_id, result=result, validated_at=validated_at)


@app.get("/validations", response_model=list[ValidationRecord])
def list_validations(db: Session = Depends(get_db)):
    return db.scalars(select(Validation).order_by(Validation.validated_at.desc(), Validation.id.desc()).limit(50)).all()


@app.get("/stats", response_model=ValidationStats)
def stats(db: Session = Depends(get_db)):
    counts = dict(db.execute(select(Validation.result, func.count()).group_by(Validation.result)).all())
    return ValidationStats(
        total=sum(counts.values()),
        accepted=counts.get("accepted", 0),
        already_used=counts.get("already_used", 0),
        unknown=counts.get("unknown", 0),
        acceptance_rate=round(counts.get("accepted", 0) / sum(counts.values()), 2)
        if counts
        else 0.0,
    )


@app.get("/metrics")
def metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)
