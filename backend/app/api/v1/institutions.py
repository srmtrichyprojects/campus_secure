from typing import List
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.institution import Institution

router = APIRouter(prefix="/institutions", tags=["Institutions"])


class InstitutionOut(BaseModel):
    id: int
    name: str
    short_code: str
    campus_code: str | None = None
    address: str | None = None
    is_active: bool = True

    class Config:
        from_attributes = True


@router.get("/", response_model=List[InstitutionOut])
def list_institutions(db: Session = Depends(get_db)):
    return (
        db.query(Institution)
        .filter(Institution.is_active.is_(True))
        .order_by(Institution.id)
        .all()
    )
