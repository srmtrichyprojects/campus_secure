import hashlib
import re
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.models.user import User, REMOVED_PORTAL_ROLES
from app.models.user_device import UserDeviceSession
from app.core.institutions import get_institution_name_by_id
from app.core.security import verify_password, create_access_token, create_refresh_token
from app.schemas.auth import DeviceCountOut, Token


def _normalize_phone_digits(value: Optional[str]) -> str:
    digits = re.sub(r"\D", "", value or "")
    return digits[-10:] if len(digits) >= 10 else digits


def resolve_device_id(explicit_device_id: Optional[str], client_host: Optional[str], user_agent: Optional[str]) -> str:
    if explicit_device_id and explicit_device_id.strip():
        return explicit_device_id.strip()[:128]
    raw_fp = f"{client_host or 'unknown'}|{user_agent or 'unknown'}"
    digest = hashlib.sha256(raw_fp.encode("utf-8")).hexdigest()[:24]
    return f"auto-{digest}"


def record_device_login(
    db: Session,
    user: User,
    device_id: str,
    user_agent: Optional[str] = None,
    enforce_single_device: bool = False,
) -> UserDeviceSession:
    now = datetime.now(timezone.utc)
    if enforce_single_device:
        # Single-device login enforcement: one mobile number / account can only be active on one device at a time.
        other_active = (
            db.query(UserDeviceSession)
            .filter(
                UserDeviceSession.user_id == user.id,
                UserDeviceSession.is_active.is_(True),
                UserDeviceSession.device_id != device_id,
            )
            .first()
        )
        if other_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This mobile number is already logged in on another device. Please log out from the other device first.",
            )

    session = (
        db.query(UserDeviceSession)
        .filter(
            UserDeviceSession.user_id == user.id,
            UserDeviceSession.device_id == device_id,
        )
        .first()
    )
    if session:
        session.is_active = True
        session.last_login_at = now
        session.logged_out_at = None
        if user_agent:
            session.user_agent = user_agent[:255]
    else:
        session = UserDeviceSession(
            user_id=user.id,
            device_id=device_id,
            user_agent=(user_agent or "")[:255] or None,
            is_active=True,
            first_login_at=now,
            last_login_at=now,
        )
        db.add(session)
    db.commit()
    db.refresh(session)
    return session


def record_device_logout(db: Session, user_id: int, device_id: Optional[str] = None) -> int:
    now = datetime.now(timezone.utc)
    q = db.query(UserDeviceSession).filter(
        UserDeviceSession.user_id == user_id,
        UserDeviceSession.is_active.is_(True),
    )
    if device_id and device_id.strip():
        q = q.filter(UserDeviceSession.device_id == device_id.strip()[:128])
    sessions = q.all()
    for sess in sessions:
        sess.is_active = False
        sess.logged_out_at = now
    db.commit()
    return len(sessions)


def get_active_device_counts(
    db: Session,
    institution_id: Optional[int] = None,
) -> List[DeviceCountOut]:
    from sqlalchemy import case

    active_sum = func.sum(case((UserDeviceSession.is_active.is_(True), 1), else_=0))
    query = (
        db.query(
            User.id,
            User.username,
            User.full_name,
            User.role,
            User.phone,
            User.institution_id,
            active_sum.label("active_devices"),
            func.count(UserDeviceSession.id).label("total_sessions"),
            func.min(UserDeviceSession.first_login_at).label("first_login_at"),
            func.max(UserDeviceSession.last_login_at).label("last_login_at"),
            func.max(UserDeviceSession.logged_out_at).label("logged_out_at"),
        )
        .join(UserDeviceSession, UserDeviceSession.user_id == User.id)
    )
    if institution_id is not None:
        query = query.filter(User.institution_id == int(institution_id))
    rows = (
        query.filter(func.lower(User.role).notin_(REMOVED_PORTAL_ROLES))
        .group_by(User.id)
        .order_by(func.max(UserDeviceSession.last_login_at).desc())
        .all()
    )
    return [
        DeviceCountOut(
            user_id=r.id,
            username=r.username,
            full_name=r.full_name,
            role=r.role,
            phone=r.phone,
            institution_id=r.institution_id,
            device_count=int(r.active_devices or 0),
            is_active=bool((r.active_devices or 0) > 0),
            first_login_at=r.first_login_at,
            last_login_at=r.last_login_at,
            logged_out_at=None if (r.active_devices or 0) > 0 else r.logged_out_at,
        )
        for r in rows
    ]


def authenticate_user(db: Session, username: str, password: str) -> Optional[User]:
    raw = (username or "").strip()
    identifier = raw.lower()
    if not identifier:
        return None
    canonical = "admin" if identifier in ("super admin", "super-admin", "superadmin") else identifier
    digits = re.sub(r"\D", "", raw)
    phone_candidates = [raw]
    if len(digits) >= 10:
        phone_candidates.append(digits[-10:])

    user = (
        db.query(User)
        .filter(
            (User.phone.in_(phone_candidates))
            | (User.email.ilike(identifier))
            | (User.username.ilike(canonical))
        )
        .first()
    )
    if not user and len(digits) >= 10:
        target_last10 = digits[-10:]
        for candidate in db.query(User).filter(User.phone.isnot(None)).all():
            if _normalize_phone_digits(candidate.phone) == target_last10:
                user = candidate
                break
    if not user:
        return None
    if (user.role or "").strip().lower() in REMOVED_PORTAL_ROLES:
        return None
    if not verify_password(password, user.hashed_password):
        return None
    if not user.is_active:
        return None
    
    # Update last login
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    return user


def resolve_user_work_location(db: Session, user: User) -> Optional[str]:
    """Resolve the active block/location label for a portal user or security guard."""
    from app.models.guard import SecurityGuard

    role_key = (user.role or "").strip().lower()
    dept = (user.department or "").strip() or None
    display_name = (user.full_name or user.username or "").strip()

    if role_key == "security":
        guard = db.query(SecurityGuard).filter(SecurityGuard.user_id == user.id).first()
        if not guard and user.phone:
            guard = (
                db.query(SecurityGuard)
                .filter(SecurityGuard.phone == user.phone)
                .first()
            )
        if not guard and display_name:
            guard = (
                db.query(SecurityGuard)
                .filter(func.lower(SecurityGuard.name) == display_name.lower())
                .first()
            )
        if guard and (guard.current_gate or "").strip():
            return guard.current_gate.strip()
        return dept or "Main Gate"

    if role_key in ("supervisor", "staff", "access-supervisor"):
        return None

    if dept:
        return dept
    if role_key == "cso":
        return "Central Security Office"
    return None


def generate_user_tokens(
    user: User,
    device_id: Optional[str] = None,
    work_location: Optional[str] = None,
) -> Token:
    extra_claims = {
        "username": user.username,
        "email": user.email,
        "phone": user.phone,
        "full_name": user.full_name,
        "institution_id": user.institution_id,
    }
    if device_id:
        extra_claims["device_id"] = device_id
    access_token = create_access_token(
        subject=user.id,
        role=user.role,
        extra_claims=extra_claims,
    )
    refresh_token = create_refresh_token(subject=user.id, role=user.role)
    return Token(
        access_token=access_token,
        refresh_token=refresh_token,
        role=user.role,
        user_id=user.id,
        username=user.username,
        email=user.email,
        phone=user.phone,
        full_name=user.full_name,
        institution_id=user.institution_id,
        institution_name=(
            get_institution_name_by_id(user.institution_id)
            if user.institution_id is not None
            else None
        ),
        work_location=work_location,
        device_id=device_id,
    )
