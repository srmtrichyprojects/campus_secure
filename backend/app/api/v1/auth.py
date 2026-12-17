import os
from typing import List, Optional
from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.rate_limit import login_rate_limiter
from app.core.security import decode_token
from app.schemas.auth import DeviceCountOut, LoginRequest, LogoutRequest, RefreshTokenRequest, Token
from app.schemas.user import UserOut
from app.services.auth_service import (
    authenticate_user,
    generate_user_tokens,
    get_active_device_counts,
    record_device_login,
    record_device_logout,
    resolve_device_id,
)
from app.services.institution_scope import effective_cso_institution_id
from app.api.deps import get_current_user, get_current_user_optional, require_roles
from app.models.user import User
from app.models.user_device import UserDeviceSession

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _should_enforce_single_device(req: Request) -> bool:
    """Enforce single-device login in hosted/non-local environments, but allow multi-tab/local testing on localhost."""
    if (
        os.getenv("RAILWAY_ENVIRONMENT")
        or os.getenv("RAILWAY_SERVICE_ID")
        or os.getenv("VERCEL")
        or os.getenv("RENDER")
    ):
        return True
    hostname = (req.url.hostname or "").strip("[]").lower()
    if hostname in {"localhost", "127.0.0.1", "::1"}:
        return False
    return True


def _client_ip(req: Request) -> str:
    forwarded = req.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return req.client.host if req.client else "unknown"


@router.post("/login", response_model=Token)
def login(request: LoginRequest, req: Request, db: Session = Depends(get_db)):
    ip = _client_ip(req)
    limited, retry_after = login_rate_limiter.is_limited(ip, request.username)
    if limited:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Try again in {retry_after} seconds.",
            headers={"Retry-After": str(retry_after)},
        )

    user = authenticate_user(db, request.username, request.password)
    if not user:
        login_rate_limiter.record_failure(ip, request.username)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password.",
        )

    login_rate_limiter.reset(ip, request.username)
    device_id = resolve_device_id(
        request.device_id,
        ip,
        req.headers.get("user-agent"),
    )
    record_device_login(
        db,
        user,
        device_id,
        req.headers.get("user-agent"),
        enforce_single_device=_should_enforce_single_device(req),
    )
    return generate_user_tokens(user, device_id=device_id)


@router.post("/refresh", response_model=Token)
def refresh_access_token(payload: RefreshTokenRequest, req: Request, db: Session = Depends(get_db)):
    decoded = decode_token(payload.refresh_token)
    if not decoded or decoded.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token.",
        )
    sub = decoded.get("sub")
    try:
        user_id = int(sub)
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject.")

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive.")

    device_id = resolve_device_id(
        payload.device_id,
        _client_ip(req),
        req.headers.get("user-agent"),
    )
    if _should_enforce_single_device(req) and payload.device_id:
        active_sess = (
            db.query(UserDeviceSession)
            .filter(
                UserDeviceSession.user_id == user.id,
                UserDeviceSession.device_id == device_id,
                UserDeviceSession.is_active.is_(True),
            )
            .first()
        )
        if not active_sess:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Device session is no longer active.",
            )
    return generate_user_tokens(user, device_id=device_id)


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
            _client_ip(req),
            req.headers.get("user-agent"),
        )
    )
    count = record_device_logout(db, current_user.id, device_id=device_id)
    return {"logged_out_devices": count}


@router.get("/device-counts", response_model=List[DeviceCountOut])
def list_active_device_counts(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "cso", "manager"])),
):
    scoped_inst_id = None
    if current_user.role == "cso":
        scoped_inst_id = effective_cso_institution_id(current_user)
    elif current_user.role == "manager":
        scoped_inst_id = int(current_user.institution_id or 1)
    return get_active_device_counts(db, institution_id=scoped_inst_id)


@router.get("/me", response_model=UserOut)
def get_current_user_profile(current_user: User = Depends(get_current_user)):
    return current_user
