from typing import List, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import decode_token
from app.models.user import User, REMOVED_PORTAL_ROLES
from app.models.user_device import UserDeviceSession

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)


def _resolve_active_user_from_token(db: Session, token: str, *, strict: bool) -> Optional[User]:
    payload = decode_token(token)
    if not payload:
        if strict:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired authentication token.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None

    if payload.get("type") == "refresh":
        if strict:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Refresh tokens cannot be used as access tokens.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None

    user_id = payload.get("sub")
    if not user_id:
        if strict:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token missing user subject identifier.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None

    try:
        parsed_user_id = int(user_id)
    except (TypeError, ValueError):
        if strict:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token subject identifier.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None

    user = db.query(User).filter(User.id == parsed_user_id).first()
    if not user or not user.is_active or (user.role or "").strip().lower() in REMOVED_PORTAL_ROLES:
        if strict:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found or account is deactivated.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None

    token_device_id = payload.get("device_id")
    if token_device_id:
        active_sess = (
            db.query(UserDeviceSession)
            .filter(
                UserDeviceSession.user_id == user.id,
                UserDeviceSession.device_id == token_device_id,
                UserDeviceSession.is_active.is_(True),
            )
            .first()
        )
        if not active_sess:
            if strict:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Session has been logged out on this device.",
                    headers={"WWW-Authenticate": "Bearer"},
                )
            return None

    return user


def get_current_user(
    db: Session = Depends(get_db),
    token: Optional[str] = Depends(oauth2_scheme),
) -> User:
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = _resolve_active_user_from_token(db, token, strict=True)
    assert user is not None
    return user


def get_current_user_optional(
    db: Session = Depends(get_db),
    token: Optional[str] = Depends(oauth2_scheme),
) -> Optional[User]:
    if not token:
        return None
    try:
        return _resolve_active_user_from_token(db, token, strict=False)
    except Exception:
        return None


def require_roles(allowed_roles: List[str]):
    def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles and current_user.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Operation not permitted for role '{current_user.role}'. Required roles: {allowed_roles}",
            )
        return current_user

    return role_checker
