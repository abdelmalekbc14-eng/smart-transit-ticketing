from datetime import datetime

from pydantic import BaseModel


class ValidationRequest(BaseModel):
    qr_data: str


class ValidationResponse(BaseModel):
    ticket_id: str | None
    result: str
    validated_at: datetime


class ValidationRecord(ValidationResponse):
    id: int
    qr_data: str


class ValidationStats(BaseModel):
    total: int
    accepted: int
    already_used: int
    unknown: int
    acceptance_rate: float
