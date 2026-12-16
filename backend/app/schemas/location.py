from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class LocationCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: Optional[str] = Field(default="Block / Gate", max_length=60)
    institution_id: int
    is_active: bool = True


class LocationUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    category: Optional[str] = Field(default=None, max_length=60)
    institution_id: Optional[int] = None
    is_active: Optional[bool] = None


class LocationOut(BaseModel):
    id: int
    name: str
    category: str
    institution_id: int
    institution_name: str
    is_active: bool
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True
