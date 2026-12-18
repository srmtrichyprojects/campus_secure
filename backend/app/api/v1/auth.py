import os
from typing import List, Optional
from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.schemas.auth import DeviceCountOut, LoginRequest, LogoutRequest, Token
from app.schemas.user import UserOut
from app.services.auth_service import (
    authenticate_user,
    generate_user_tokens,
    get_active_device_counts,
    record_device_login,
    record_device_logout,
    resolve_device_id,
    resolve_user_work_location,
)
from app.api.deps import get_current_user, get_current_user_optional
from app.models.user import User

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _should_enforce_single_device(req: Request) -> bool:
    """Allow the same account/mobile number to log in across multiple devices simultaneously."""
    return False


@router.post("/login", response_model=Token)
def login(request: LoginRequest, req: Request, db: Session = Depends(get_db)):
    user = authenticate_user(db, request.username, request.password)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password.",
        )
    device_id = resolve_device_id(
        request.device_id,
        req.client.host if req.client else None,
        req.headers.get("user-agent"),
    )
    record_device_login(
        db,
        user,
        device_id,
        req.headers.get("user-agent"),
        enforce_single_device=_should_enforce_single_device(req),
    )
    return generate_user_tokens(
        user,
        device_id=device_id,
        work_location=resolve_user_work_location(db, user),
    )


@router.post("/logout")
def logout(
    req: Request,
    payload: Optional[LogoutRequest] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    if not current_user:
        return {"logged_out_devices": 0}
    explicit_id = payload.device_id if payload else None
    device_id = (
        explicit_id.strip()[:128]
        if explicit_id and explicit_id.strip()
        else resolve_device_id(
            None,
            req.client.host if req.client else None,
            req.headers.get("user-agent"),
        )
    )
    count = record_device_logout(db, current_user.id, device_id=device_id)
    return {"logged_out_devices": count}


@router.get("/device-counts", response_model=List[DeviceCountOut])
def list_active_device_counts(
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    return get_active_device_counts(db)


@router.get("/me", response_model=UserOut)
def get_current_user_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    out = UserOut.model_validate(current_user)
    out.work_location = resolve_user_work_location(db, current_user)
    return out
