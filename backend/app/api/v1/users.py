from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.guard import SecurityGuard, Supervisor
from app.models.institution import Institution
from app.models.user import User, REMOVED_PORTAL_ROLES
from app.schemas.user import UserOut, UserCreate, UserUpdate
from app.core.security import get_password_hash
from app.api.deps import require_roles, get_current_user
from app.services.guard_sync_service import sync_user_to_roster
from app.services.institution_scope import effective_cso_institution_id
from app.services.auth_service import record_device_logout, resolve_user_work_location

router = APIRouter(prefix="/users", tags=["User Administration"])


def _attach_work_location(db: Session, user: User) -> UserOut:
    out = UserOut.model_validate(user)
    out.work_location = resolve_user_work_location(db, user)
    return out


def _validate_portal_role(role: Optional[str]) -> None:
    if (role or "").strip().lower() in REMOVED_PORTAL_ROLES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported or removed portal role.",
        )


@router.get("/", response_model=List[UserOut])
def list_users(
    role: Optional[str] = Query(None),
    institution_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "manager", "cso"])),
):
    q = db.query(User).filter(func.lower(User.role).notin_(REMOVED_PORTAL_ROLES))
    if current_user.role == "cso":
        cso_inst_id = effective_cso_institution_id(current_user)
        q = q.filter(User.institution_id == cso_inst_id)
    elif current_user.role == "manager":
        mgr_inst_id = int(current_user.institution_id or 1)
        q = q.filter(User.institution_id == mgr_inst_id)
    elif institution_id:
        q = q.filter(User.institution_id == institution_id)
    if role:
        q = q.filter(User.role == role)
    return [_attach_work_location(db, u) for u in q.all()]


def _validate_single_cso_per_institution(
    db: Session,
    role: Optional[str],
    institution_id: Optional[int],
    is_active: bool,
    exclude_user_id: Optional[int] = None,
) -> Optional[int]:
    if role == "admin":
        return None
    resolved_inst_id = int(institution_id) if institution_id is not None else None
    if resolved_inst_id is not None:
        inst_exists = db.query(Institution).filter(Institution.id == resolved_inst_id).first()
        if not inst_exists:
            raise HTTPException(
                status_code=400,
                detail="Selected institution does not exist.",
            )
    if role == "cso":
        if resolved_inst_id is None:
            raise HTTPException(
                status_code=400,
                detail="CSO must be assigned to one specific institution.",
            )
        if is_active:
            q = db.query(User).filter(
                User.role == "cso",
                User.is_active.is_(True),
                User.institution_id == resolved_inst_id,
            )
            if exclude_user_id is not None:
                q = q.filter(User.id != exclude_user_id)
            conflict = q.first()
            if conflict:
                raise HTTPException(
                    status_code=400,
                    detail=f"An active CSO ({conflict.full_name}) is already assigned to this institution. Only one active CSO is allowed per institution.",
                )
    return resolved_inst_id


@router.post("/", response_model=UserOut)
def create_new_user(
    user_in: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    _validate_portal_role(user_in.role)
    existing = db.query(User).filter(User.username == user_in.username).first()
    if existing:
        raise HTTPException(status_code=400, detail="Username already exists.")

    inst_id = _validate_single_cso_per_institution(
        db,
        role=user_in.role,
        institution_id=user_in.institution_id,
        is_active=user_in.is_active,
    )

    new_user = User(
        username=user_in.username,
        email=user_in.email,
        full_name=user_in.full_name,
        role=user_in.role,
        phone=user_in.phone,
        department=(user_in.work_location or user_in.department),
        notes=user_in.notes,
        is_active=user_in.is_active,
        institution_id=inst_id,
        hashed_password=get_password_hash(user_in.password),
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    if sync_user_to_roster(db, new_user):
        db.commit()
    return _attach_work_location(db, new_user)


@router.patch("/{user_id}", response_model=UserOut)
def update_user_endpoint(
    user_id: int,
    user_update: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    update_dict = user_update.model_dump(exclude_unset=True)
    explicit_work_loc = update_dict.pop("work_location", None)
    if explicit_work_loc is not None and not update_dict.get("department"):
        update_dict["department"] = explicit_work_loc
    next_role = update_dict.get("role", user.role)
    _validate_portal_role(next_role)
    next_active = update_dict.get("is_active", user.is_active)
    next_inst = update_dict.get("institution_id", user.institution_id)
    validated_inst = _validate_single_cso_per_institution(
        db,
        role=next_role,
        institution_id=next_inst,
        is_active=bool(next_active),
        exclude_user_id=user.id,
    )
    if next_role in ("cso", "admin") or "institution_id" in update_dict or "role" in update_dict:
        update_dict["institution_id"] = validated_inst
    password_updated = False
    if "password" in update_dict:
        raw_password = update_dict.pop("password")
        if raw_password is not None and raw_password != "":
            if not raw_password.strip():
                raise HTTPException(status_code=400, detail="Password cannot be only spaces.")
            user.hashed_password = get_password_hash(raw_password)
            password_updated = True

    for field, val in update_dict.items():
        setattr(user, field, val)

    db.commit()
    db.refresh(user)
    if sync_user_to_roster(db, user, update_existing=True):
        db.commit()
    if password_updated and user.id != current_user.id:
        record_device_logout(db, user.id)
    return _attach_work_location(db, user)
