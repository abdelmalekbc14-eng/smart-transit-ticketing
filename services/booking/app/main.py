import asyncio
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Annotated

import qrcode
from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from .database import Base, engine, get_session
from .models import Ticket
from .schemas import BookingCreate, BookingResponse, TicketUseResponse

APP_VERSION = os.getenv("APP_VERSION", "dev")
TICKET_PRICE = float(os.getenv("TICKET_PRICE", "50"))
STATIC_DIR = Path(__file__).parent / "static"
DatabaseSession = Annotated[Session, Depends(get_session)]


@asynccontextmanager
async def lifespan(app: FastAPI):
    for attempt in range(10):
        try:
            Base.metadata.create_all(engine)
            break
        except OperationalError:
            if attempt == 9:
                raise
            await asyncio.sleep(2)
    yield


app = FastAPI(lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


def get_ticket(ticket_id: str, session: Session) -> Ticket:
    ticket = session.get(Ticket, ticket_id)
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket


def ticket_qr_data(ticket_id: str) -> str:
    return f"TICKET:{ticket_id}"


def booking_response(ticket: Ticket) -> BookingResponse:
    return BookingResponse(
        ticket_id=ticket.id,
        passenger_name=ticket.passenger_name,
        origin=ticket.origin,
        destination=ticket.destination,
        travel_date=ticket.travel_date,
        price=ticket.price,
        status=ticket.status,
        qr_data=ticket_qr_data(ticket.id),
        created_at=ticket.created_at,
    )


@app.get("/", include_in_schema=False)
def web_interface():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
def health():
    return {"status": "ok", "service": "booking-service", "version": APP_VERSION}


@app.post("/bookings", status_code=201)
def create_booking(booking: BookingCreate, session: DatabaseSession) -> BookingResponse:
    ticket = Ticket(**booking.model_dump(), price=TICKET_PRICE)
    session.add(ticket)
    session.commit()
    session.refresh(ticket)
    return booking_response(ticket)


@app.get("/bookings")
def list_bookings(session: DatabaseSession) -> list[BookingResponse]:
    tickets = session.scalars(select(Ticket).order_by(Ticket.created_at.desc()).limit(50))
    return [booking_response(ticket) for ticket in tickets]


@app.get("/bookings/{ticket_id}")
def read_booking(ticket_id: str, session: DatabaseSession) -> BookingResponse:
    return booking_response(get_ticket(ticket_id, session))


@app.get(
    "/bookings/{ticket_id}/qr",
    response_class=Response,
    responses={200: {"content": {"image/png": {}}}},
)
def read_booking_qr(ticket_id: str, session: DatabaseSession) -> Response:
    ticket = get_ticket(ticket_id, session)
    image = qrcode.make(ticket_qr_data(ticket.id))
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return Response(content=buffer.getvalue(), media_type="image/png")


@app.post("/tickets/{ticket_id}/use")
def use_ticket(ticket_id: str, session: DatabaseSession) -> TicketUseResponse:
    result = session.execute(
        update(Ticket)
        .where(Ticket.id == ticket_id, Ticket.status == "valid")
        .values(status="used", used_at=datetime.now(timezone.utc))
    )
    if result.rowcount == 1:
        session.commit()
        return TicketUseResponse(ticket_id=ticket_id, status="used")

    get_ticket(ticket_id, session)
    raise HTTPException(status_code=409, detail="Ticket already used")
