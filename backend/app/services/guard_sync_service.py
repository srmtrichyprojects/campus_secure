from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.institutions import get_institution_name_by_id
from app.models.guard import SecurityGuard, Supervisor
from app.models.user import User


def _next_unique_code(
    db: Session,
    column,
    prefix: str,
    start_num: int,
    *,
    preferred: str | None = None,
    pad: int = 0,
) -> str:
    existing = {
        str(row[0]).strip().upper()
        for row in db.query(column).all()
        if row[0]
    }
    if preferred and preferred.upper() not in existing:
        return preferred
    idx = start_num
    while True:
        suffix = str(idx).zfill(pad) if pad else str(idx)
        candidate = f"{prefix}{suffix}"
        if candidate.upper() not in existing:
            return candidate
        idx += 1


def _resolve_default_supervisor(db: Session, institution: str) -> Supervisor | None:
    sup = (
        db.query(Supervisor)
        .filter(Supervisor.institution == institution, Supervisor.is_active == True)
        .order_by(Supervisor.id)
        .first()
    )
    if sup:
        return sup
    return (
        db.query(Supervisor)
        .filter(Supervisor.is_active == True)
        .order_by(Supervisor.id)
        .first()
    )


def sync_user_to_roster(
    db: Session,
    user: User,
    *,
    update_existing: bool = False,
) -> bool:
    """Ensure active security/supervisor portal accounts have matching roster rows."""
    role = (user.role or "").strip().lower()
    if role not in ("security", "supervisor"):
        return False

    inst_name = get_institution_name_by_id(user.institution_id)
    display_name = (user.full_name or user.username or "").strip()
    phone = (user.phone or "").strip() or "Not provided"
    changed = False

    if role == "supervisor":
        sup = db.query(Supervisor).filter(Supervisor.user_id == user.id).first()
        if not sup and display_name:
            sup = (
                db.query(Supervisor)
                .filter(func.lower(Supervisor.name) == display_name.lower())
                .first()
            )
            if sup and sup.user_id is None:
                sup.user_id = user.id
                changed = True

        if not sup:
            if not user.is_active:
                return False
            preferred = "SUP-01" if (user.username or "").lower() == "supervisor" else None
            code = _next_unique_code(
                db,
                Supervisor.supervisor_code,
                "SUP-",
                1,
                preferred=preferred,
                pad=2,
            )
            sup = Supervisor(
                supervisor_code=code,
                name=display_name or "Campus Supervisor",
                department="Campus Security & Safety",
                assigned_zone=(user.department or "").strip() or "Main Campus",
                institution=inst_name,
                phone=user.phone,
                is_active=bool(user.is_active),
                user_id=user.id,
            )
            db.add(sup)
            return True

        if update_existing:
            if display_name and sup.name != display_name:
                sup.name = display_name
                changed = True
            if user.phone and sup.phone != user.phone:
                sup.phone = user.phone
                changed = True
            if sup.institution != inst_name:
                sup.institution = inst_name
                changed = True
            if (user.department or "").strip() and sup.assigned_zone != user.department.strip():
                sup.assigned_zone = user.department.strip()
                changed = True
            if bool(sup.is_active) != bool(user.is_active):
                sup.is_active = bool(user.is_active)
                changed = True
        return changed

    guard = db.query(SecurityGuard).filter(SecurityGuard.user_id == user.id).first()
    if not guard and display_name:
        guard = (
            db.query(SecurityGuard)
            .filter(func.lower(SecurityGuard.name) == display_name.lower())
            .first()
        )
        if guard and guard.user_id is None:
            guard.user_id = user.id
            changed = True

    default_sup = _resolve_default_supervisor(db, inst_name)

    if not guard:
        if not user.is_active:
            return False
        preferred = "SG-101" if (user.username or "").lower() == "security" else None
        code = _next_unique_code(
            db,
            SecurityGuard.guard_code,
            "SG-",
            101,
            preferred=preferred,
        )
        guard = SecurityGuard(
            guard_code=code,
            name=display_name or "Security Officer",
            phone=phone,
            institution=inst_name,
            current_gate=(user.department or "").strip() or "Gate 1 Main Entrance",
            shift_name="Full-time",
            shift_start="08:00 AM",
            shift_end="04:00 PM",
            status="On Duty" if user.is_active else "Off Duty",
            is_active=bool(user.is_active),
            assigned_supervisor_id=default_sup.id if default_sup else None,
            user_id=user.id,
        )
        db.add(guard)
        return True

    if guard.assigned_supervisor_id is None and default_sup:
        guard.assigned_supervisor_id = default_sup.id
        changed = True

    if update_existing:
        if display_name and guard.name != display_name:
            guard.name = display_name
            changed = True
        if user.phone and guard.phone != user.phone:
            guard.phone = user.phone
            changed = True
        if guard.institution != inst_name:
            guard.institution = inst_name
            changed = True
        if (user.department or "").strip() and guard.current_gate != user.department.strip():
            guard.current_gate = user.department.strip()
            changed = True
        next_active = bool(user.is_active)
        if bool(guard.is_active) != next_active:
            guard.is_active = next_active
            guard.status = "On Duty" if next_active else "Off Duty"
            changed = True
    return changed


def sync_all_users_to_roster(db: Session) -> bool:
    """Sync existing supervisor and security users into roster tables if missing."""
    changed = False
    sup_users = (
        db.query(User)
        .filter(User.role == "supervisor")
        .order_by(User.id)
        .all()
    )
    for user in sup_users:
        if sync_user_to_roster(db, user):
            changed = True
    if changed:
        db.flush()

    sec_users = (
        db.query(User)
        .filter(User.role == "security")
        .order_by(User.id)
        .all()
    )
    for user in sec_users:
        if sync_user_to_roster(db, user):
            changed = True

    if changed:
        db.commit()
    return changed
