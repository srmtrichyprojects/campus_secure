import os
import uuid
import base64
from datetime import datetime, timezone
from pydantic import BaseModel
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import desc
from app.core.database import get_db
from app.schemas.access_log import (
    AccessLogOut,
    AccessLogCreate,
    AccessLogReviewRequest,
    SupervisorUnauthorizedResponse,
)
from app.models.access_log import AccessLog
from app.models.guard import SecurityGuard, Supervisor
from app.services.access_log_service import (
    filter_access_logs_for_guard,
    log_access_event,
    list_access_logs,
    review_access_log,
)
from app.services.report_service import _persist_proof_photo, _persist_voice_note
from app.services.institution_scope import (
    InstitutionLookupContext,
    attach_institution_to_access_logs,
    effective_cso_institution_id,
    effective_cso_institution_name,
    resolve_access_log_institution_id,
    resolve_report_institution_id,
)
from app.core.institutions import normalize_institution_name
from app.services.media_utils import persist_captured_photo, sanitize_media_ref
from app.api.deps import get_current_user, get_current_user_optional, require_roles
from app.models.user import User

router = APIRouter(prefix="/access-logs", tags=["Access Logs & Audits"])


@router.get("/", response_model=List[AccessLogOut])
def get_logs(
    person_type: Optional[str] = Query(None),
    review_status: Optional[str] = Query(None),
    verification_status: Optional[str] = Query(None),
    query: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_inst_id = effective_cso_institution_id(current_user)
    if scoped_inst_id is None and current_user.role == "manager" and current_user.institution_id:
        scoped_inst_id = int(current_user.institution_id)
    from app.services.db_clearance_service import execute_auto_clearance

    execute_auto_clearance(db, force=False)
    return list_access_logs(
        db,
        role=current_user.role,
        person_type=person_type,
        review_status=review_status,
        verification_status=verification_status,
        query=query,
        skip=skip,
        limit=limit,
        institution_id=scoped_inst_id,
        guard_user=current_user,
    )


@router.post("/", response_model=AccessLogOut, status_code=status.HTTP_201_CREATED)
def record_access_log(
    log_data: AccessLogCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if log_data.snapshot_url:
        log_data.snapshot_url = sanitize_media_ref(log_data.snapshot_url, allow_audio=False)
    if log_data.proof_photo:
        log_data.proof_photo = sanitize_media_ref(log_data.proof_photo, allow_audio=False)
    if log_data.voice_note:
        log_data.voice_note = sanitize_media_ref(log_data.voice_note, allow_audio=True)
    if not log_data.guard_name:
        log_data.guard_name = current_user.full_name or "Security Officer"
    return log_access_event(db, log_data)


@router.post("/{log_id}/review", response_model=AccessLogOut)
def review_log_endpoint(
    log_id: str,
    review: AccessLogReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    effective_sup_id = 1
    actor_name = "Campus Supervisor"
    actor_number = "SUP-01"
    actor_role = "supervisor"

    if review.action_type == "Revoked" and current_user.role != "cso":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only CSO can revoke records.",
        )

    if current_user.role == "supervisor":
        sup = db.query(Supervisor).filter(
            (Supervisor.user_id == current_user.id) | (Supervisor.name == current_user.full_name)
        ).first()
        if sup:
            effective_sup_id = sup.id
            actor_number = sup.supervisor_code
        else:
            actor_number = f"SUP-{current_user.id:02d}"
        actor_name = current_user.full_name
        actor_role = "supervisor"
    elif current_user.role in ("admin", "cso"):
        actor_name = current_user.full_name
        actor_number = f"CSO-{current_user.id:02d}" if current_user.role == "cso" else f"ADM-{current_user.id:02d}"
        actor_role = current_user.role
        effective_sup_id = None
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: User role does not have permission to review access logs.",
        )

    if review.proof_photo:
        review.proof_photo = sanitize_media_ref(review.proof_photo, allow_audio=False)
    if review.voice_note:
        review.voice_note = sanitize_media_ref(review.voice_note, allow_audio=True)

    try:
        return review_access_log(
            db,
            log_id=log_id,
            review=review,
            actor_name=actor_name,
            actor_number=actor_number,
            actor_role=actor_role,
            effective_sup_id=effective_sup_id,
            cso_institution_id=effective_cso_institution_id(current_user),
        )
    except PermissionError as pe:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(pe))
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.post("/review-event", response_model=AccessLogOut)
def review_event_endpoint(
    review: AccessLogReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_id = review.event_id or "unauthorized-event"
    return review_log_endpoint(
        log_id=target_id,
        review=review,
        db=db,
        current_user=current_user,
    )


@router.get("/locations", response_model=List[str])
def get_campus_locations(db: Session = Depends(get_db)):
    """Retrieve actual available college locations from application config and database."""
    locations = set()
    try:
        db_locs = [r[0] for r in db.query(AccessLog.location_block).distinct().all() if r[0]]
        guard_locs = [r[0] for r in db.query(SecurityGuard.current_gate).distinct().all() if r[0]]
        for loc in db_locs + guard_locs:
            locations.add(loc.strip())
    except Exception:
        pass

    defaults = [
        "Main Gate",
        "Main Block",
        "Medical College",
        "Hospital",
        "Administrative Block",
        "Library",
        "Hostel",
        "Parking Area",
        "Gate 1 Main Entrance",
        "Gate 2 Hospital Entrance",
        "Block A",
        "Block B",
        "Library Block",
        "Bharathi Hostel",
        "Auditorium",
    ]
    for loc in defaults:
        locations.add(loc)
    return sorted(list(locations))


@router.get("/alerts", response_model=List[AccessLogOut])
def get_pending_alerts(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["supervisor", "cso", "admin"])),
):
    # Retrieve flagged or pending verification logs for Supervisor, CSO, and Admin
    from app.services.db_clearance_service import execute_auto_clearance

    execute_auto_clearance(db, force=False)
    return list_access_logs(
        db,
        role=current_user.role if current_user else "admin",
        review_status="Pending Verification",
        limit=100,
        institution_id=effective_cso_institution_id(current_user),
    )


@router.get("/unrecognized", response_model=List[AccessLogOut])
def get_unrecognized_history(
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    """Retrieve only actual unrecognized face scans from access logs, sorted newest first."""
    q = db.query(AccessLog).filter(
        AccessLog.verification_method == "Face Recognition",
        AccessLog.verification_status == "Unauthorized",
    )
    if current_user and current_user.role == "security":
        q = filter_access_logs_for_guard(db, q, current_user)
    return q.order_by(desc(AccessLog.id)).limit(limit).all()


@router.get("/unauthorized-count")
def get_unauthorized_count(
    review_status: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """Retrieve count of unauthorized events requiring attention according to backend status logic."""
    target_status = review_status or "Pending Verification"
    count = (
        db.query(AccessLog)
        .filter(
            AccessLog.verification_status == "Unauthorized",
            AccessLog.review_status == target_status,
        )
        .count()
    )
    return {"count": count, "review_status": target_status}


@router.get("/supervisor-unauthorized", response_model=SupervisorUnauthorizedResponse)
def get_supervisor_unauthorized_records(
    guard_id: Optional[int] = Query(None),
    guard_name: Optional[str] = Query(None),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    supervisor_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Retrieve unauthorized person records within the Campus Supervisor's scope.
    Optionally filters by reporting security guard and date range.
    Enforces scope access security: unauthorized cross-scope queries return 403 Forbidden.
    """
    effective_sup_id = 1
    if current_user:
        if current_user.role in ("admin", "cso"):
            if supervisor_id:
                effective_sup_id = supervisor_id
        elif current_user.role == "supervisor":
            sup = db.query(Supervisor).filter(
                (Supervisor.user_id == current_user.id) | (Supervisor.name == current_user.full_name)
            ).first()
            effective_sup_id = sup.id if sup else 1
            if supervisor_id and supervisor_id != effective_sup_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: Selected supervisor is outside your permitted institutional scope.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Unauthorized records are visible to Supervisor and CSO only.",
            )
    elif supervisor_id:
        effective_sup_id = supervisor_id

    is_global_reviewer = bool(current_user and current_user.role == "admin" and supervisor_id is None)
    cso_inst_id = effective_cso_institution_id(current_user)
    cso_inst_name = effective_cso_institution_name(current_user)
    if is_global_reviewer:
        assigned_guards = db.query(SecurityGuard).all()
    elif cso_inst_name is not None:
        all_guards = db.query(SecurityGuard).all()
        assigned_guards = [
            g for g in all_guards if normalize_institution_name(g.institution) == cso_inst_name
        ]
    else:
        assigned_guards = (
            db.query(SecurityGuard)
            .filter(SecurityGuard.assigned_supervisor_id == effective_sup_id)
            .all()
        )
        if not assigned_guards:
            assigned_guards = db.query(SecurityGuard).all()

    assigned_guard_ids = {g.id for g in assigned_guards}
    assigned_guard_names = {g.name for g in assigned_guards}
    guard_code_map = {g.id: g.guard_code for g in assigned_guards}
    guard_name_to_code = {g.name: g.guard_code for g in assigned_guards}
    guard_name_to_id = {g.name: g.id for g in assigned_guards}

    clean_name = guard_name.split("(")[0].strip() if guard_name else None
    matched_guard = None
    if guard_name:
        for g in assigned_guards:
            if g.name.lower() == clean_name.lower() or g.guard_code.lower() in guard_name.lower():
                matched_guard = g
                break

    # Strict scope restriction check:
    if guard_id is not None and guard_id not in assigned_guard_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Selected guard is outside supervisor's permitted institutional scope.",
        )
    if clean_name and not matched_guard and clean_name not in assigned_guard_names:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Selected guard is outside supervisor's permitted institutional scope.",
        )

    q = db.query(AccessLog).filter(AccessLog.verification_status == "Unauthorized")

    if guard_id is not None:
        target_name = next((g.name for g in assigned_guards if g.id == guard_id), None)
        q = q.filter((AccessLog.guard_id == guard_id) | (AccessLog.guard_name == target_name))
    elif clean_name:
        matched_target_name = matched_guard.name if matched_guard else clean_name
        matched_target_id = matched_guard.id if matched_guard else guard_name_to_id.get(clean_name)
        q = q.filter((AccessLog.guard_name == matched_target_name) | (AccessLog.guard_id == matched_target_id))
    elif not is_global_reviewer and cso_inst_id is None:
        q = q.filter(
            (AccessLog.guard_id.in_(assigned_guard_ids))
            | (AccessLog.guard_name.in_(assigned_guard_names))
        )

    if from_date:
        try:
            from_dt = datetime.strptime(from_date[:10], "%Y-%m-%d").replace(hour=0, minute=0, second=0)
            q = q.filter(AccessLog.timestamp >= from_dt)
        except ValueError:
            pass

    if to_date:
        try:
            to_dt = datetime.strptime(to_date[:10], "%Y-%m-%d").replace(hour=23, minute=59, second=59)
            q = q.filter(AccessLog.timestamp <= to_dt)
        except ValueError:
            pass

    logs = q.order_by(desc(AccessLog.timestamp)).all()
    if cso_inst_id is not None:
        logs = attach_institution_to_access_logs(db, logs, filter_inst_id=cso_inst_id)
    else:
        logs = attach_institution_to_access_logs(db, logs)
    total_count = len(logs)

    for log in logs:
        if not getattr(log, "guard_code", None):
            if log.guard_id and log.guard_id in guard_code_map:
                log.guard_code = guard_code_map[log.guard_id]
            elif log.guard_name and log.guard_name in guard_name_to_code:
                log.guard_code = guard_name_to_code[log.guard_name]
            else:
                log.guard_code = "SG-101"

    return SupervisorUnauthorizedResponse(count=total_count, records=logs)


class UnauthorizedReportRequest(BaseModel):
    name: Optional[str] = "External Visitor"
    phone_number: Optional[str] = None
    location_block: str = "Gate 1 Main Entrance"
    guard_name: str = "G. Selvam"
    notes: Optional[str] = None
    image_base64: Optional[str] = None
    proof_photo: Optional[str] = None
    voice_note: Optional[str] = None
    log_id: Optional[str] = None


@router.post("/unauthorized", response_model=AccessLogOut)
def record_unauthorized_report(
    req: UnauthorizedReportRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    from app.services.notification_service import create_notification
    snapshot_url = None
    if req.image_base64 and req.image_base64.strip():
        raw_img = req.image_base64.strip()
        if raw_img.startswith(("/", "http://", "https://")):
            snapshot_url = sanitize_media_ref(raw_img, allow_audio=False)
        else:
            try:
                b64_str = raw_img
                if "," in b64_str:
                    _, b64_str = b64_str.split(",", 1)
                if len(b64_str) <= 15 * 1024 * 1024:
                    raw_bytes = base64.b64decode(b64_str)
                    snapshot_url = persist_captured_photo(
                        raw_bytes=raw_bytes,
                        upload_subdir="intruders",
                        public_subdir="captured",
                        prefix="intruder",
                    )
            except Exception as e:
                print(f"Error saving intruder image: {e}")

    saved_proof_photo = _persist_proof_photo(req.proof_photo) if req.proof_photo else None
    saved_voice_note = _persist_voice_note(req.voice_note)

    flag_notes = []
    if req.phone_number:
        flag_notes.append(f"Phone: {req.phone_number}")
    if req.notes:
        flag_notes.append(req.notes)
    flag_reason_str = ". ".join(flag_notes) if flag_notes else "Unauthorized person detected at security gate"

    effective_guard_name = (
        (current_user.full_name if current_user and current_user.role == "security" else None)
        or req.guard_name
    )
    guard_record = None
    if current_user and current_user.role == "security":
        guard_record = (
            db.query(SecurityGuard)
            .filter(SecurityGuard.user_id == current_user.id)
            .first()
        )
    if not guard_record and effective_guard_name and effective_guard_name.strip():
        guard_record = (
            db.query(SecurityGuard)
            .filter(SecurityGuard.name.ilike(effective_guard_name.strip()))
            .first()
        )
    guard_id = guard_record.id if guard_record else None

    created_log = log_access_event(
        db,
        AccessLogCreate(
            record_identifier=req.log_id,
            person_type="Unauthorized",
            name=req.name or "External Visitor",
            identifier_value=req.phone_number or "UNREC-FACE",
            phone_number=req.phone_number,
            department="N/A",
            location_block=req.location_block,
            guard_name=effective_guard_name,
            guard_id=guard_id,
            event_type="ENTRY",
            verification_method="Face Recognition",
            verification_status="Unauthorized",
            review_status="Pending Verification",
            flag_reason=flag_reason_str,
            snapshot_url=snapshot_url or saved_proof_photo,
            proof_photo=saved_proof_photo,
            voice_note=saved_voice_note,
        ),
    )
    log_inst_id = getattr(created_log, "institution_id", None)
    for target_role in ("cso", "supervisor"):
        meta = {"record_identifier": created_log.record_identifier, "location": created_log.location_block}
        if log_inst_id is not None:
            meta["institution_id"] = log_inst_id
        create_notification(
            db,
            title="Unauthorised Entry Alert",
            message=f"{created_log.name} detected at {created_log.location_block}",
            recipient_role=target_role,
            notification_type="UNAUTHORISED",
            reference_id=created_log.record_identifier,
            metadata_json=meta,
        )
    return created_log


class WorklogOfficerScanSummary(BaseModel):
    officer_name: str
    authorized: int
    unauthorized: int
    misbehaviors: int
    scans: int


@router.get("/worklog-scan-summary", response_model=List[WorklogOfficerScanSummary])
def get_worklog_scan_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "cso", "supervisor"])),
):
    """Aggregate per-officer Authorised, Unauthorised, and Misbehavior scan counts.

    `scans` is strictly `authorized + unauthorized + misbehaviors`.
    """
    from app.models.report import Report

    buckets: dict[str, dict[str, int | str]] = {}

    def _bucket(name: str) -> dict[str, int | str]:
        key = name.strip().lower()
        if key not in buckets:
            buckets[key] = {
                "officer_name": name.strip(),
                "authorized": 0,
                "unauthorized": 0,
                "misbehaviors": 0,
            }
        return buckets[key]

    cso_inst_id = effective_cso_institution_id(current_user)
    ctx = InstitutionLookupContext(db) if cso_inst_id is not None else None

    for row in db.query(AccessLog).all():
        if cso_inst_id is not None and ctx is not None:
            if resolve_access_log_institution_id(ctx, row) != int(cso_inst_id):
                continue
        guard_name = (row.guard_name or "").strip()
        if not guard_name:
            continue
        is_unauth = row.verification_status == "Unauthorized" or row.review_status == "Unauthorised"
        is_auth = (
            row.verification_status == "Authorized"
            and row.review_status != "Unauthorised"
            and (row.person_type or "") != "Visitor"
        )
        if is_unauth:
            _bucket(guard_name)["unauthorized"] = int(_bucket(guard_name)["unauthorized"]) + 1
        elif is_auth:
            _bucket(guard_name)["authorized"] = int(_bucket(guard_name)["authorized"]) + 1

    for rpt in db.query(Report).filter(Report.classification == "AUTHORISED").all():
        if cso_inst_id is not None and ctx is not None:
            if resolve_report_institution_id(ctx, rpt) != int(cso_inst_id):
                continue
        reporter = (rpt.reported_by_name or "").strip()
        if not reporter:
            continue
        _bucket(reporter)["misbehaviors"] = int(_bucket(reporter)["misbehaviors"]) + 1

    return [
        WorklogOfficerScanSummary(
            officer_name=str(b["officer_name"]),
            authorized=int(b["authorized"]),
            unauthorized=int(b["unauthorized"]),
            misbehaviors=int(b["misbehaviors"]),
            scans=int(b["authorized"]) + int(b["unauthorized"]) + int(b["misbehaviors"]),
        )
        for b in buckets.values()
    ]
