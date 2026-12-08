from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


class Validation(Base):
    __tablename__ = "validations"
    __table_args__ = (
        CheckConstraint("result IN ('accepted', 'already_used', 'unknown')", name="valid_validation_result"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ticket_id: Mapped[str] = mapped_column(String(36), nullable=True)
    qr_data: Mapped[str] = mapped_column(String, nullable=False)
    result: Mapped[str] = mapped_column(String, nullable=False)
    validated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
