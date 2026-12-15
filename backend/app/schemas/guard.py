from typing import List, Optional
from datetime import datetime
from pydantic import BaseModel


class GuardBase(BaseModel):
    guard_code: str
    name: str
    phone: str
    institution: str = "SRM Institute of Science and Technology"
    current_gate: str = "Gate 1 Main Entrance"
    shift_name: str = "General Shift"
    shift_start: str = "08:00 AM"
    shift_end: str = "04:00 PM"
    status: str = "On Duty"
    is_active: bool = True
    assigned_supervisor_id: Optional[int] = None


class GuardCreate(GuardBase):
    pass


class GuardUpdate(BaseModel):
    guard_code: Optional[str] = None
    name: Optional[str] = None
    phone: Optional[str] = None
    institution: Optional[str] = None
    current_gate: Optional[str] = None
    shift_name: Optional[str] = None
    shift_start: Optional[str] = None
    shift_end: Optional[str] = None
    status: Optional[str] = None
    is_active: Optional[bool] = None
    assigned_supervisor_id: Optional[int] = None


class GuardOut(GuardBase):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True


class SupervisorBase(BaseModel):
    supervisor_code: str
    name: str
    department: str = "Campus Security & Safety"
    assigned_zone: str = "Main Campus Zone"
    institution: str = "SRM Institute of Science and Technology"
    phone: Optional[str] = None
    is_active: bool = True


class SupervisorCreate(SupervisorBase):
    pass


class SupervisorUpdate(BaseModel):
    supervisor_code: Optional[str] = None
    name: Optional[str] = None
    department: Optional[str] = None
    assigned_zone: Optional[str] = None
    institution: Optional[str] = None
    phone: Optional[str] = None
    is_active: Optional[bool] = None


class SupervisorOut(SupervisorBase):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True


class GuardBulkImportResponse(BaseModel):
    created_count: int
    skipped_count: int
    skipped_codes: List[str]
    created_records: List[GuardOut]


class SupervisorBulkImportResponse(BaseModel):
    created_count: int
    skipped_count: int
    skipped_codes: List[str]
    created_records: List[SupervisorOut]
