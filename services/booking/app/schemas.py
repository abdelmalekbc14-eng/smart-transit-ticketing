from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class BookingCreate(BaseModel):
    passenger_name: str = Field(min_length=1, max_length=100)
    origin: str
    destination: str
    travel_date: date

    @model_validator(mode="after")
    def validate_route(self):
        if self.origin == self.destination:
            raise ValueError("Origin and destination must be different")
        return self


class BookingResponse(BookingCreate):
    ticket_id: str
    price: float
    status: Literal["valid", "used"]
    qr_data: str
    created_at: datetime


class TicketUseResponse(BaseModel):
    ticket_id: str
    status: Literal["used"]
