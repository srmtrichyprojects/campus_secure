import uuid
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy import desc, func, or_
from app.models.access_log import AccessLog
from app.models.guard import SecurityGuard
from app.models.user import User
from app.schemas.access_log import AccessLogCreate, AccessLogReviewRequest
from app.services.institution_scope import (
    InstitutionLookupContext,
    attach_institution_to_access_logs,
    resolve_access_log_institution_id,
)


def log_access_event(
    db: Session,
    log_data: AccessLogCreate,
) -> AccessLog:
    if log_data.record_identifier:
        existing = (
            db.query(AccessLog)
            .filter(AccessLog.record_identifier == log_data.record_identifier)
            .first()
        )
        if existing:
            return existing
    else:
        now_str = datetime.now().strftime("%Y%m%d%H%M%S")
        suffix = uuid.uuid4().hex[:4].upper()
        prefix = "ENT" if log_data.verification_status == "Authorized" else "SEC"
        log_data.record_identifier = f"{prefix}-{now_str}-{suffix}"

    initial_actions = []
    if log_data.verification_status != "Authorized":
        initial_actions.append({
            "type": "Unauthorised",
            "actor": log_data.guard_name or "Security Guard",
            "actorNumber": "GUARD-AUTO",
            "timestamp": datetime.now().strftime("%d-%m-%Y %H:%M"),
            "reason": log_data.flag_reason or "Flagged at entry gate",
        })

    guard_id = log_data.guard_id
    if not guard_id and log_data.guard_name:
        guard_record = (
            db.query(SecurityGuard)
            .filter(func.lower(SecurityGuard.name) == log_data.guard_name.strip().lower())
            .first()
        )
        if guard_record:
            guard_id = guard_record.id

    access_log = AccessLog(
        record_identifier=log_data.record_identifier,
        person_type=log_data.person_type,
        name=log_data.name,
        identifier_value=log_data.identifier_value,
        phone_number=log_data.phone_number,
        department=log_data.department,
        location_block=log_data.location_block,
        guard_name=log_data.guard_name,
        guard_id=guard_id,
        event_type=log_data.event_type,
        verification_method=log_data.verification_method,
        verification_status=log_data.verification_status,
        review_status=log_data.review_status,
        review_actions=initial_actions,
        flag_reason=log_data.flag_reason,
        snapshot_url=log_data.snapshot_url,
        proof_photo=log_data.proof_photo,
        voice_note=log_data.voice_note,
        student_id=log_data.student_id,
        staff_id=log_data.staff_id,
        visitor_pass_id=log_data.visitor_pass_id,
    )
    db.add(access_log)
    db.commit()
    db.refresh(access_log)
    attach_institution_to_access_logs(db, [access_log])
    return access_log


def filter_access_logs_for_guard(db: Session, query, guard_user: User):
    """Restrict an AccessLog SQLAlchemy query to scans/events recorded by the given security user."""
    guard = db.query(SecurityGuard).filter(SecurityGuard.user_id == guard_user.id).first()
    if not guard and guard_user.phone:
        guard = db.query(SecurityGuard).filter(SecurityGuard.phone == guard_user.phone).first()
    if not guard and guard_user.full_name and guard_user.full_name.strip():
        guard = (
            db.query(SecurityGuard)
            .filter(func.lower(SecurityGuard.name) == guard_user.full_name.strip().lower())
            .first()
        )
    candidate_names = {
        n.strip().lower()
        for n in [guard_user.full_name, guard.name if guard else None]
        if n and n.strip()
    }
    conds = []
    if guard is not None:
        conds.append(AccessLog.guard_id == guard.id)
    if candidate_names:
        conds.append(func.lower(AccessLog.guard_name).in_(candidate_names))
    if not conds:
        return query.filter(AccessLog.id == -1)
    return query.filter(or_(*conds))


def list_access_logs(
    db: Session,
    role: str = "security",
    person_type: Optional[str] = None,
    review_status: Optional[str] = None,
    verification_status: Optional[str] = None,
    query: Optional[str] = None,
    skip: int = 0,
    limit: int = 200,
    institution_id: Optional[int] = None,
    guard_user: Optional[User] = None,
) -> List[AccessLog]:
    q = db.query(AccessLog)

    # Scoping by role where appropriate
    if role == "security" and guard_user is not None:
        q = filter_access_logs_for_guard(db, q, guard_user)
    elif role == "staff":
        # Faculty & Department activity
        q = q.filter(AccessLog.person_type.in_(["Student", "Staff"]))
    elif role == "manager":
        # Managers only see authorised/verified institutional entries, never unauthorized security alerts
        q = q.filter(
            AccessLog.verification_status != "Unauthorized",
            AccessLog.review_status != "Unauthorised",
        )

    if person_type and person_type != "All":
        q = q.filter(AccessLog.person_type == person_type)

    if review_status and review_status != "All":
        q = q.filter(AccessLog.review_status == review_status)

    if verification_status and verification_status != "All":
        q = q.filter(AccessLog.verification_status == verification_status)

    if query:
        term = f"%{query.strip()}%"
        q = q.filter(
            (AccessLog.name.ilike(term))
            | (AccessLog.identifier_value.ilike(term))
            | (AccessLog.record_identifier.ilike(term))
            | (AccessLog.location_block.ilike(term))
        )

    if institution_id is not None:
        raw_rows = q.order_by(desc(AccessLog.id)).all()
        scoped = attach_institution_to_access_logs(db, raw_rows, filter_inst_id=institution_id)
        return scoped[skip : skip + limit]

    rows = q.order_by(desc(AccessLog.id)).offset(skip).limit(limit).all()
    return attach_institution_to_access_logs(db, rows)


def _is_cso_final_action(act: Dict[str, Any]) -> bool:
    actor_role = str(act.get("actor_role") or "").lower()
    actor_num = str(act.get("actorNumber") or act.get("supervisor_id") or "").upper()
    return (
        bool(act.get("is_final_decision"))
        or act.get("type") == "Revoked"
        or actor_role in ("cso", "admin")
        or actor_num.startswith(("CSO-", "ADM-"))
    )


def review_access_log(
    db: Session,
    log_id: Any,
    review: AccessLogReviewRequest,
    actor_name: str,
    actor_number: str,
    actor_role: str = "supervisor",
    effective_sup_id: Optional[int] = None,
    cso_institution_id: Optional[int] = None,
) -> AccessLog:
    # 1. Locate existing access log by integer id, record_identifier, or review.event_id
    log_entry = None
    if isinstance(log_id, int) or (isinstance(log_id, str) and log_id.isdigit()):
        log_entry = db.query(AccessLog).filter(AccessLog.id == int(log_id)).first()

    if not log_entry and isinstance(log_id, str):
        log_entry = db.query(AccessLog).filter(AccessLog.record_identifier == log_id).first()

    if not log_entry and review.event_id:
        log_entry = db.query(AccessLog).filter(AccessLog.record_identifier == review.event_id).first()

    # If log_entry does not exist in DB yet (e.g. initial seeded alert like DEN-•••-4039), insert it
    if not log_entry:
        rec_id = str(log_id) if log_id else (review.event_id or f"DEN-{datetime.now().strftime('%Y%m%d%H%M%S')}")
        log_entry = AccessLog(
            record_identifier=rec_id,
            person_type="Unauthorized",
            name=review.name or "External Visitor",
            identifier_value="UNREC-FACE",
            location_block=review.location_block or "Gate 1 Main Entrance",
            guard_name=review.guard_name or "G. Selvam",
            event_type="ENTRY",
            verification_method="Face Recognition",
            verification_status="Authorized" if review.action_type in ("Verified", "Authorised") else "Unauthorized",
            review_status="Pending Verification",
            review_actions=[],
            flag_reason=review.reason or "Unauthorized person detected at security gate",
        )
        db.add(log_entry)
        db.commit()
        db.refresh(log_entry)

    # 2. Scope check: verify guard is within supervisor's or CSO's institutional scope
    if cso_institution_id is not None:
        ctx = InstitutionLookupContext(db)
        resolved_inst_id = resolve_access_log_institution_id(ctx, log_entry)
        if resolved_inst_id != int(cso_institution_id):
            raise PermissionError("Access denied: Event is outside your assigned institution scope.")
    if effective_sup_id:
        from app.models.guard import SecurityGuard
        if log_entry.guard_id:
            guard = db.query(SecurityGuard).filter(SecurityGuard.id == log_entry.guard_id).first()
            if guard and guard.assigned_supervisor_id and guard.assigned_supervisor_id != effective_sup_id:
                raise PermissionError("Access denied: Event is outside supervisor's assigned institutional scope.")
        elif log_entry.guard_name:
            guard = db.query(SecurityGuard).filter(SecurityGuard.name == log_entry.guard_name).first()
            if guard and guard.assigned_supervisor_id and guard.assigned_supervisor_id != effective_sup_id:
                raise PermissionError("Access denied: Event is outside supervisor's assigned institutional scope.")

    # 3. Only CSO has the final decision; Supervisor actions escalate/record without locking CSO out
    current_actions = list(log_entry.review_actions or [])
    prev_status = log_entry.review_status
    is_cso_actor = actor_role in ("cso", "admin") or str(actor_number).upper().startswith(("CSO-", "ADM-"))
    has_cso_final = (prev_status == "Revoked") or any(_is_cso_final_action(a) for a in current_actions)

    # Once CSO has taken the final decision, neither Supervisor nor CSO can overwrite it
    if has_cso_final:
        return log_entry

    # Prevent duplicate Supervisor decision for the same status
    if not is_cso_actor and prev_status == review.action_type:
        if any(not _is_cso_final_action(a) and str(a.get("actorNumber") or "") != "GUARD-AUTO" and a.get("type") == review.action_type for a in current_actions):
            return log_entry

    # If already Authorised/Verified and requesting Authorised/Verified
    if prev_status in ("Authorised", "Verified") and review.action_type in ("Authorised", "Verified"):
        return log_entry

    decision_timestamp = datetime.now().strftime("%d-%m-%Y %H:%M")
    event_id = log_entry.record_identifier or str(log_entry.id)
    norm_status = "Authorized" if review.action_type in ("Verified", "Authorised") else "Unauthorized"
    action_taken_desc = review.action_taken or review.reason or (f"Action taken by {actor_name}" if review.action_type == "Unauthorised" else None)

    inc_date = review.incident_date
    inc_time = review.incident_time
    if review.incident_datetime:
        parts = review.incident_datetime.split("T")
        if len(parts) == 2:
            inc_date = inc_date or parts[0]
            inc_time = inc_time or parts[1]

    action_entry = {
        "type": review.action_type,
        "actor": actor_name,
        "actorNumber": actor_number,
        "actor_role": actor_role,
        "is_final_decision": is_cso_actor,
        "timestamp": decision_timestamp,
        "reason": action_taken_desc,
        "event_id": event_id,
        "verification_status": norm_status,
        "decision_made_by": actor_name,
        "supervisor_id": actor_number,
        "supervisor_name": actor_name,
        "action_taken": action_taken_desc,
        "decision_timestamp": decision_timestamp,
        "previous_status": prev_status,
        "updated_status": review.action_type,
        "full_name": review.full_name or (review.name if review.name and "unrecognized" not in review.name.lower() else None),
        "address": review.address,
        "contact_number": review.contact_number,
        "vehicle_number": review.vehicle_number,
        "purpose": review.purpose,
        "location": review.location or review.location_block,
        "incident_date": inc_date,
        "incident_time": inc_time,
        "incident_datetime": review.incident_datetime,
    }

    # Preserve non-auto human history (e.g. Supervisor's report) when CSO adds final decision, without duplicate same-role entries
    retained_actions = [
        a for a in current_actions
        if str(a.get("actorNumber") or "") != "GUARD-AUTO"
        and not (is_cso_actor and _is_cso_final_action(a))
        and not (not is_cso_actor and not _is_cso_final_action(a) and a.get("type") == review.action_type)
    ]
    log_entry.review_actions = retained_actions + [action_entry]
    log_entry.review_status = review.action_type
    log_entry.verification_status = norm_status
    if review.action_type == "Unauthorised" and action_taken_desc:
        log_entry.flag_reason = action_taken_desc
    if review.proof_photo:
        log_entry.proof_photo = review.proof_photo
    if review.voice_note:
        log_entry.voice_note = review.voice_note

    db.commit()
    db.refresh(log_entry)
    attach_institution_to_access_logs(db, [log_entry])
    return log_entry
