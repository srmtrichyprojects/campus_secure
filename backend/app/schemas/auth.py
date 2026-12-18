from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(..., max_length=150)
    password: str = Field(..., max_length=256)
    device_id: Optional[str] = Field(None, max_length=128)


class LogoutRequest(BaseModel):
    device_id: Optional[str] = Field(None, max_length=128)


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(..., min_length=16, max_length=2048)
    device_id: Optional[str] = Field(None, max_length=128)


class Token(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    role: str
    user_id: int
    username: str
    email: Optional[str] = None
    phone: Optional[str] = None
    full_name: str
    institution_id: Optional[int] = None
    institution_name: Optional[str] = None
    work_location: Optional[str] = None
    device_id: Optional[str] = None


class DeviceCountOut(BaseModel):
    user_id: int
    username: str
    full_name: str
    role: str
    phone: Optional[str] = None
    institution_id: Optional[int] = None
    device_count: int
    is_active: bool = True
    first_login_at: Optional[datetime] = None
    last_login_at: Optional[datetime] = None
    logged_out_at: Optional[datetime] = None


class TokenPayload(BaseModel):
    sub: Optional[str] = None
    role: Optional[str] = None
    exp: Optional[int] = None
