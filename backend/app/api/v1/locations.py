from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.api.deps import get_current_user_optional, require_roles
from app.core.database import get_db
from app.core.institutions import get_institution_name_by_id, normalize_institution_name
from app.models.institution import Institution
from app.models.location import CampusLocation
from app.models.user import User
from app.schemas.location import LocationCreate, LocationOut, LocationUpdate

router = APIRouter(prefix="/locations", tags=["Blocks & Locations"])


def _to_out(loc: CampusLocation) -> LocationOut:
    raw_inst_name = (
        loc.institution.name
        if getattr(loc, "institution", None) is not None and getattr(loc.institution, "name", None)
        else get_institution_name_by_id(loc.institution_id)
    )
    inst_name = get_institution_name_by_id(
        loc.institution_id,
        normalize_institution_name(raw_inst_name),
    )
    return LocationOut(
        id=loc.id,
        name=loc.name,
        category=loc.category or "Block / Gate",
        institution_id=loc.institution_id,
        institution_name=inst_name,
        is_active=bool(loc.is_active),
        created_at=loc.created_at,
    )


@router.get("/", response_model=List[LocationOut])
def list_locations(
    institution_id: Optional[int] = Query(None),
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    """
    List blocks/locations.
    - Super Admin sees all locations across all institutions (with optional institution_id filter).
    - CSO, Manager, Supervisor, Security, and other institution-scoped roles ONLY receive
      locations belonging to their assigned institution_id.
    """
    q = db.query(CampusLocation)
    effective_inst_id = institution_id
    if current_user and current_user.role != "admin":
        if current_user.institution_id:
            effective_inst_id = current_user.institution_id
        elif current_user.role in ("cso", "manager"):
            return []

    if effective_inst_id is not None:
        q = q.filter(CampusLocation.institution_id == effective_inst_id)
    if active_only:
        q = q.filter(CampusLocation.is_active.is_(True))

    rows = q.order_by(CampusLocation.institution_id.asc(), CampusLocation.name.asc()).all()
    return [_to_out(row) for row in rows]


@router.post("/", response_model=LocationOut, status_code=status.HTTP_201_CREATED)
def create_location(
    payload: LocationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    inst = db.query(Institution).filter(Institution.id == payload.institution_id).first()
    if not inst:
        raise HTTPException(status_code=400, detail="Selected institution does not exist.")

    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Block / Location name cannot be empty.")

    dup = (
        db.query(CampusLocation)
        .filter(
            CampusLocation.institution_id == payload.institution_id,
            func.lower(CampusLocation.name) == clean_name.lower(),
        )
        .first()
    )
    if dup:
        raise HTTPException(
            status_code=400,
            detail=f"'{clean_name}' already exists for {inst.name}.",
        )

    loc = CampusLocation(
        name=clean_name,
        category=(payload.category or "Block / Gate").strip() or "Block / Gate",
        institution_id=payload.institution_id,
        is_active=payload.is_active,
    )
    db.add(loc)
    db.commit()
    db.refresh(loc)
    return _to_out(loc)


@router.patch("/{location_id}", response_model=LocationOut)
def update_location(
    location_id: int,
    payload: LocationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    loc = db.query(CampusLocation).filter(CampusLocation.id == location_id).first()
    if not loc:
        raise HTTPException(status_code=404, detail="Location not found.")

    next_inst_id = payload.institution_id if payload.institution_id is not None else loc.institution_id
    if payload.institution_id is not None:
        inst = db.query(Institution).filter(Institution.id == next_inst_id).first()
        if not inst:
            raise HTTPException(status_code=400, detail="Selected institution does not exist.")

    next_name = payload.name.strip() if payload.name is not None else loc.name
    if not next_name:
        raise HTTPException(status_code=400, detail="Block / Location name cannot be empty.")

    dup = (
        db.query(CampusLocation)
        .filter(
            CampusLocation.id != loc.id,
            CampusLocation.institution_id == next_inst_id,
            func.lower(CampusLocation.name) == next_name.lower(),
        )
        .first()
    )
    if dup:
        raise HTTPException(status_code=400, detail=f"'{next_name}' already exists in this institution.")

    loc.name = next_name
    loc.institution_id = next_inst_id
    if payload.category is not None:
        loc.category = payload.category.strip() or "Block / Gate"
    if payload.is_active is not None:
        loc.is_active = payload.is_active

    db.commit()
    db.refresh(loc)
    return _to_out(loc)


@router.delete("/{location_id}", status_code=status.HTTP_200_OK)
def delete_location(
    location_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    loc = db.query(CampusLocation).filter(CampusLocation.id == location_id).first()
    if not loc:
        raise HTTPException(status_code=404, detail="Location not found.")
    db.delete(loc)
    db.commit()
    return {"deleted": True, "id": location_id}
