from datetime import date, datetime, timezone
from uuid import uuid4

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


class Ticket(Base):
    __tablename__ = "tickets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    passenger_name: Mapped[str] = mapped_column(String(100))
    origin: Mapped[str]
    destination: Mapped[str]
    travel_date: Mapped[date]
    price: Mapped[float]
    status: Mapped[str] = mapped_column(String(5), default="valid")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
