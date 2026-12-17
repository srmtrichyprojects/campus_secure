import base64
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, Any, List, Optional, Tuple
from fastapi import HTTPException, status
from sqlalchemy import desc, func, or_
from sqlalchemy.orm import Session, selectinload

from app.models.report import Report, ReportHistory
from app.models.staff import Staff
from app.models.student import Student
from app.models.user import User
from app.schemas.report import (
    CLASSIFICATION_AUTHORISED,
    CLASSIFICATION_UNAUTHORISED,
    STATUS_ACTION_TAKEN,
    STATUS_ESCALATED_TO_CSO,
    STATUS_PENDING_REVIEW,
    STATUS_REVOKED,
    DirectActionReportCreate,
    ReportAuthorisedLookupOut,
    ReportCreate,
)
from app.services.notification_service import create_notification
from app.services.institution_scope import (
    InstitutionLookupContext,
    attach_institution_to_reports,
    effective_cso_institution_id,
    resolve_report_institution_id,
)
from app.services.media_utils import persist_captured_photo, sanitize_media_ref


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _persist_proof_photo(proof_photo: Optional[str]) -> Optional[str]:
    if not proof_photo or not proof_photo.strip():
        return None
    raw = sanitize_media_ref(proof_photo, allow_audio=False)
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported or unsafe proof photo format.",
        )
    if raw.startswith("data:image/"):
        try:
            header, b64_part = raw.split(",", 1)
            ext = "png" if "png" in header.lower() else "jpg"
            mime = "image/png" if ext == "png" else "image/jpeg"
            raw_bytes = base64.b64decode(b64_part)
            ts_str = _utcnow().strftime("%Y%m%d_%H%M%S")
            filename = f"proof_{ts_str}_{uuid.uuid4().hex[:6]}.{ext}"
            return persist_captured_photo(
                raw_bytes=raw_bytes,
                upload_subdir="proofs",
                public_subdir="captured",
                filename=filename,
                mime_type=mime,
            ) or raw
        except Exception:
            return raw
    return raw


def _persist_voice_note(voice_note: Optional[str]) -> Optional[str]:
    if not voice_note or not voice_note.strip():
        return None
    raw = sanitize_media_ref(voice_note, allow_audio=True)
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported or unsafe voice note format.",
        )
    if raw.startswith("data:audio/"):
        if "," not in raw:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid audio voice note format.",
            )
        if len(raw) > 8_000_000:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Voice note recording is too large.",
            )
        return raw
    return raw


def _generate_unique_report_id(db: Session) -> str:
    today = _utcnow().strftime("%Y%m%d")
    for _ in range(25):
        token = f"RPT-{today}-{secrets.token_hex(3).upper()}"
        exists = db.query(Report.id).filter(Report.report_id == token).first()
        if not exists:
            return token
    return f"RPT-{today}-{int(_utcnow().timestamp())}"


def lookup_authorised_person(db: Session, identifier: str) -> Tuple[str, str, str, Dict[str, Any]]:
    cleaned = identifier.strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Register Number / ID is required to look up an authorised person.",
        )

    student = (
        db.query(Student)
        .filter(func.lower(Student.register_number) == cleaned.lower())
        .first()
    )
    if student:
        mobile = (student.phone_number or student.contact_number or "Not on record").strip()
        res_raw = (student.residence_type or "").strip()
        norm_res = "Hosteller" if res_raw.lower() in ("hostel", "hosteller", "hosteler") else res_raw
        details: Dict[str, Any] = {
            "person_type": "Student",
            "register_number": student.register_number,
            "department": student.department,
            "year": student.year_roman,
            "batch": student.batch,
            "residence_type": norm_res,
        }
        if student.hostel_name:
            details["hostel_name"] = student.hostel_name
        if student.room_number:
            details["room_number"] = student.room_number
        if student.transportation_type:
            details["transportation_type"] = student.transportation_type
        if student.bus_route:
            details["bus_route"] = student.bus_route
        if student.bus_boarding_point:
            details["bus_boarding_point"] = student.bus_boarding_point
        if student.residential_address:
            details["residential_address"] = student.residential_address
        if student.photo_url:
            details["photo_url"] = student.photo_url
        return student.name, student.register_number, mobile, details

    staff = (
        db.query(Staff)
        .filter(func.lower(Staff.employee_id) == cleaned.lower())
        .first()
    )
    if staff:
        details = {
            "person_type": "Staff",
            "employee_id": staff.employee_id,
            "department": staff.department,
            "designation": staff.designation,
        }
        if staff.photo_url:
            details["photo_url"] = staff.photo_url
        return staff.name, staff.employee_id, "Not on record", details

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"Authorised person record '{cleaned}' was not found in the database.",
    )


def get_authorised_lookup(db: Session, identifier: str) -> ReportAuthorisedLookupOut:
    name, reg_num, mobile, details = lookup_authorised_person(db, identifier)
    return ReportAuthorisedLookupOut(
        classification=CLASSIFICATION_AUTHORISED,
        person_name=name,
        register_number=reg_num,
        mobile_number=mobile,
        authorisation_details=details,
    )


def _add_history_entry(
    db: Session,
    report: Report,
    action_type: str,
    actor: User,
    comments: str,
    previous_status: Optional[str],
    new_status: str,
    timestamp: datetime,
) -> None:
    entry = ReportHistory(
        report_pk=report.id,
        report_id=report.report_id,
        action_type=action_type,
        actor_user_id=actor.id,
        actor_name=actor.full_name,
        actor_role=actor.role,
        actor_identifier=actor.username,
        comments=comments,
        previous_status=previous_status,
        new_status=new_status,
        action_timestamp=timestamp,
    )
    db.add(entry)


def _fetch_report_or_404(db: Session, report_id: str) -> Report:
    report = (
        db.query(Report)
        .options(selectinload(Report.history))
        .filter(Report.report_id == report_id.strip())
        .first()
    )
    if not report:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Report '{report_id}' not found.",
        )
    attach_institution_to_reports(db, [report])
    return report


def create_report(db: Session, payload: ReportCreate, current_user: User) -> Report:
    if payload.client_submission_id:
        existing = (
            db.query(Report)
            .options(selectinload(Report.history))
            .filter(Report.client_submission_id == payload.client_submission_id)
            .first()
        )
        if existing:
            return existing

    if payload.classification == CLASSIFICATION_AUTHORISED:
        person_name, reg_num, mobile_number, auth_details = lookup_authorised_person(
            db, payload.register_number or ""
        )
    else:
        person_name = payload.person_name or ""
        mobile_number = payload.mobile_number or ""
        reg_num = payload.register_number.strip() if payload.register_number else None
        auth_details = {"status": "Unauthorised Entry"}

    now = _utcnow()
    report_id = _generate_unique_report_id(db)
    comments_text = (payload.comments or "").strip()
    saved_proof = _persist_proof_photo(getattr(payload, "proof_photo", None))
    saved_scan_photo = _persist_proof_photo(getattr(payload, "scan_photo", None))
    if saved_scan_photo:
        auth_details = {**auth_details, "scan_photo": saved_scan_photo}
    saved_voice_note = _persist_voice_note(getattr(payload, "voice_note", None))
    forward_to_cso = bool(getattr(payload, "notify_cso", False))
    initial_status = STATUS_ESCALATED_TO_CSO if forward_to_cso else STATUS_PENDING_REVIEW

    report = Report(
        report_id=report_id,
        client_submission_id=payload.client_submission_id,
        classification=payload.classification,
        person_name=person_name,
        mobile_number=mobile_number,
        register_number=reg_num,
        authorisation_details=auth_details,
        location_block=payload.location_block or "Main Gate",
        security_comments=comments_text,
        proof_photo=saved_proof,
        voice_note=saved_voice_note,
        reported_by_user_id=current_user.id,
        reported_by_name=current_user.full_name,
        reported_by_username=current_user.username,
        reported_by_role=current_user.role,
        reported_by_identifier=current_user.username,
        status=initial_status,
        escalated_at=now if forward_to_cso else None,
        created_at=now,
        updated_at=now,
    )
    db.add(report)
    db.flush()

    report_inst_id = resolve_report_institution_id(InstitutionLookupContext(db), report)

    _add_history_entry(
        db=db,
        report=report,
        action_type="RESTRICTED",
        actor=current_user,
        comments=comments_text or (
            f"Misbehave reported ({payload.classification}) and forwarded to CSO, Manager & Supervisor"
            if forward_to_cso
            else f"Restricted ({payload.classification}) via Security Portal"
        ),
        previous_status=None,
        new_status=initial_status,
        timestamp=now,
    )
    db.commit()

    # Route notifications per business rules:
    # - Authorised person misbehaviour -> CSO, Manager, and Supervisor
    # - Unauthorised -> CSO and Supervisor
    target_roles = (
        ("cso", "manager", "supervisor")
        if payload.classification == CLASSIFICATION_AUTHORISED
        else ("cso", "supervisor")
    )
    for target_role in target_roles:
        create_notification(
            db,
            title="Misbehaviour Report" if payload.classification == CLASSIFICATION_AUTHORISED else "Unauthorised Alert",
            message=f"{person_name} ({reg_num or mobile_number}) reported at {report.location_block}",
            recipient_role=target_role,
            notification_type="MISBEHAVIOUR" if payload.classification == CLASSIFICATION_AUTHORISED else "UNAUTHORISED",
            reference_id=report.report_id,
            metadata_json={
                "classification": payload.classification,
                "report_id": report.report_id,
                "institution_id": report_inst_id,
            },
        )

    return _fetch_report_or_404(db, report.report_id)


def _hydrate_reports_scan_photos(db: Session, reports: List[Report]) -> List[Report]:
    if not reports:
        return reports
    missing_regs = {
        r.register_number.strip().lower()
        for r in reports
        if r.register_number
        and not (r.authorisation_details or {}).get("scan_photo")
        and not (r.authorisation_details or {}).get("photo_url")
    }
    photo_by_reg: Dict[str, str] = {}
    if missing_regs:
        for st in db.query(Student).filter(Student.photo_url.isnot(None)).all():
            if st.register_number and st.register_number.strip().lower() in missing_regs and st.photo_url:
                photo_by_reg[st.register_number.strip().lower()] = st.photo_url
        for sf in db.query(Staff).filter(Staff.photo_url.isnot(None)).all():
            if sf.employee_id and sf.employee_id.strip().lower() in missing_regs and sf.photo_url:
                photo_by_reg.setdefault(sf.employee_id.strip().lower(), sf.photo_url)

    for r in reports:
        details = dict(r.authorisation_details or {})
        if not details.get("scan_photo") and not details.get("photo_url") and r.register_number:
            fallback_photo = photo_by_reg.get(r.register_number.strip().lower())
            if fallback_photo:
                details["photo_url"] = fallback_photo
                # Touch history before expunging so selectinloaded history stays available
                _ = list(r.history)
                r.authorisation_details = details
                db.expunge(r)
    return reports


def purge_expired_misbehave_reports(db: Session) -> int:
    """Auto-clear expired Misbehave reports while retaining CVRT HIGH flagged records for 2 months."""
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    normal_cutoff = now_naive - timedelta(days=30)
    flagged_cutoff = now_naive - timedelta(days=60)
    candidates = (
        db.query(Report)
        .filter(Report.classification == CLASSIFICATION_AUTHORISED)
        .all()
    )
    deleted = 0
    for rpt in candidates:
        created = rpt.created_at.replace(tzinfo=None) if rpt.created_at else now_naive
        if rpt.is_flagged:
            ret_until = rpt.retention_until.replace(tzinfo=None) if rpt.retention_until else (created + timedelta(days=60))
            if now_naive >= ret_until and created < flagged_cutoff:
                db.delete(rpt)
                deleted += 1
        else:
            if created < normal_cutoff:
                db.delete(rpt)
                deleted += 1
    if deleted:
        db.commit()
    return deleted


def list_reports(
    db: Session,
    viewer_role: str,
    status_filter: Optional[str] = None,
    classification_filter: Optional[str] = None,
    limit: int = 100,
    viewer_user: Optional[User] = None,
) -> List[Report]:
    purge_expired_misbehave_reports(db)
    query = db.query(Report).options(selectinload(Report.history))
    if viewer_role == "cso":
        query = query.filter(
            or_(Report.escalated_at.isnot(None), Report.classification == CLASSIFICATION_UNAUTHORISED)
        )
    elif viewer_role == "manager":
        # Manager only sees Authorised person misbehaviour (Unauthorised is CSO/Supervisor)
        query = query.filter(Report.classification == CLASSIFICATION_AUTHORISED)
    if status_filter:
        query = query.filter(Report.status == status_filter.strip())
    if classification_filter:
        query = query.filter(Report.classification == classification_filter.strip())

    cso_inst_id = effective_cso_institution_id(viewer_user)
    ordered = query.order_by(desc(Report.created_at), desc(Report.id))
    if cso_inst_id is not None:
        rows = attach_institution_to_reports(db, ordered.all(), filter_inst_id=cso_inst_id)[:limit]
    else:
        rows = ordered.limit(limit).all()
    rows = _hydrate_reports_scan_photos(db, rows)
    return attach_institution_to_reports(db, rows)


def _assert_cso_report_scope(db: Session, report: Report, viewer_user: Optional[User]) -> None:
    cso_inst_id = effective_cso_institution_id(viewer_user)
    if cso_inst_id is None:
        return
    resolved = resolve_report_institution_id(InstitutionLookupContext(db), report)
    if resolved != int(cso_inst_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Report belongs to another institution.",
        )


def get_report(
    db: Session,
    report_id: str,
    viewer_role: Optional[str] = None,
    viewer_user: Optional[User] = None,
) -> Report:
    report = _fetch_report_or_404(db, report_id)
    if viewer_role == "manager" and report.classification != CLASSIFICATION_AUTHORISED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unauthorised records are not visible in the Manager Portal.",
        )
    if viewer_role == "cso" and report.escalated_at is None and report.classification != CLASSIFICATION_UNAUTHORISED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only reports escalated to CSO are visible in the CSO Portal.",
        )
    if viewer_role == "cso":
        _assert_cso_report_scope(db, report, viewer_user)
    _hydrate_reports_scan_photos(db, [report])
    attach_institution_to_reports(db, [report])
    return report


def record_maintenance(
    db: Session,
    report_id: str,
    comments: str,
    current_user: User,
    proof_photo: Optional[str] = None,
    voice_note: Optional[str] = None,
) -> Report:
    report = _fetch_report_or_404(db, report_id)

    if report.status == STATUS_REVOKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This report has been REVOKED and cannot be modified.",
        )
    if report.status == STATUS_ACTION_TAKEN:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Final action has already been taken on this report.",
        )

    now = _utcnow()
    prev_status = report.status
    report.maintenance_comments = comments
    report.maintenance_by_name = current_user.full_name
    report.maintenance_by_id = current_user.username
    report.maintenance_at = now
    report.updated_at = now

    updated_details = dict(report.authorisation_details or {})
    if proof_photo:
        saved_sup_photo = _persist_proof_photo(proof_photo)
        updated_details["supervisor_proof_photo"] = saved_sup_photo
        if not report.proof_photo:
            report.proof_photo = saved_sup_photo
    if voice_note:
        saved_sup_voice = _persist_voice_note(voice_note)
        updated_details["supervisor_voice_note"] = saved_sup_voice
        if not report.voice_note:
            report.voice_note = saved_sup_voice
    if proof_photo or voice_note:
        report.authorisation_details = updated_details

    _add_history_entry(
        db=db,
        report=report,
        action_type="MAINTENANCE",
        actor=current_user,
        comments=comments,
        previous_status=prev_status,
        new_status=prev_status,
        timestamp=now,
    )
    db.commit()
    return _fetch_report_or_404(db, report.report_id)


def escalate_report(
    db: Session,
    report_id: str,
    comments: str,
    current_user: User,
    proof_photo: Optional[str] = None,
    voice_note: Optional[str] = None,
) -> Report:
    report = _fetch_report_or_404(db, report_id)

    if report.status == STATUS_REVOKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This report has been REVOKED and cannot be escalated.",
        )
    if report.status == STATUS_ACTION_TAKEN:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Final action has already been taken on this report.",
        )
    if report.status == STATUS_ESCALATED_TO_CSO:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This report has already been escalated to the CSO.",
        )
    if report.status != STATUS_PENDING_REVIEW:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot escalate report in status '{report.status}'.",
        )

    now = _utcnow()
    prev_status = report.status
    report.supervisor_comments = comments
    report.supervisor_name = current_user.full_name
    report.supervisor_id = current_user.username
    if proof_photo:
        report.proof_photo = _persist_proof_photo(proof_photo)
    if voice_note:
        report.voice_note = _persist_voice_note(voice_note)
    report.escalated_at = now
    report.status = STATUS_ESCALATED_TO_CSO
    report.updated_at = now

    _add_history_entry(
        db=db,
        report=report,
        action_type=STATUS_ESCALATED_TO_CSO,
        actor=current_user,
        comments=comments,
        previous_status=prev_status,
        new_status=STATUS_ESCALATED_TO_CSO,
        timestamp=now,
    )
    db.commit()
    return _fetch_report_or_404(db, report.report_id)


def take_cso_action(db: Session, report_id: str, comments: str, current_user: User) -> Report:
    report = _fetch_report_or_404(db, report_id)
    if current_user.role == "cso":
        _assert_cso_report_scope(db, report, current_user)

    if report.status == STATUS_REVOKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This report has been REVOKED and cannot be modified.",
        )
    if report.status == STATUS_ACTION_TAKEN:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Final action has already been taken on this report.",
        )
    if report.status != STATUS_ESCALATED_TO_CSO:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="CSO can only act on reports that have been ESCALATED TO CSO by the Supervisor.",
        )

    now = _utcnow()
    prev_status = report.status
    report.cso_comments = comments
    report.cso_name = current_user.full_name
    report.cso_id = current_user.username
    report.action_taken_at = now
    report.status = STATUS_ACTION_TAKEN
    report.updated_at = now

    _add_history_entry(
        db=db,
        report=report,
        action_type=STATUS_ACTION_TAKEN,
        actor=current_user,
        comments=comments,
        previous_status=prev_status,
        new_status=STATUS_ACTION_TAKEN,
        timestamp=now,
    )
    db.commit()
    return _fetch_report_or_404(db, report.report_id)


def revoke_report(db: Session, report_id: str, reason: str, current_user: User) -> Report:
    if current_user.role != "cso":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only CSO can revoke reports.",
        )
    report = _fetch_report_or_404(db, report_id)
    _assert_cso_report_scope(db, report, current_user)

    if report.status == STATUS_REVOKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This report has already been REVOKED.",
        )
    if report.status == STATUS_ACTION_TAKEN:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This report is already closed (ACTION TAKEN) and cannot be revoked.",
        )
    if report.status not in (STATUS_PENDING_REVIEW, STATUS_ESCALATED_TO_CSO):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot revoke report in status '{report.status}'.",
        )

    now = _utcnow()
    prev_status = report.status
    report.revocation_reason = reason
    report.revoked_by_name = current_user.full_name
    report.revoked_by_role = current_user.role
    report.revoked_at = now
    report.status = STATUS_REVOKED
    report.updated_at = now

    _add_history_entry(
        db=db,
        report=report,
        action_type=STATUS_REVOKED,
        actor=current_user,
        comments=reason,
        previous_status=prev_status,
        new_status=STATUS_REVOKED,
        timestamp=now,
    )
    db.commit()
    return _fetch_report_or_404(db, report.report_id)


def toggle_misbehave_flag(db: Session, report_id: str, current_user: User) -> Report:
    if current_user.role != "cso":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only CSO can flag Misbehave reports.",
        )
    report = _fetch_report_or_404(db, report_id)
    _assert_cso_report_scope(db, report, current_user)
    if report.classification != CLASSIFICATION_AUTHORISED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only Misbehave reports can be flagged as CVRT HIGH.",
        )

    now = _utcnow()
    base_created = report.created_at or now
    next_flagged = not bool(report.is_flagged)
    report.is_flagged = next_flagged
    if next_flagged:
        report.flag_label = "CVRT HIGH"
        report.flagged_at = now
        report.retention_until = base_created + timedelta(days=60)
    else:
        report.flag_label = None
        report.flagged_at = None
        report.retention_until = base_created + timedelta(days=30)
    report.updated_at = now

    db.commit()
    return _fetch_report_or_404(db, report.report_id)


def create_direct_action_report(
    db: Session,
    payload: DirectActionReportCreate,
    current_user: User,
) -> Report:
    if payload.client_submission_id:
        existing = (
            db.query(Report)
            .options(selectinload(Report.history))
            .filter(Report.client_submission_id == payload.client_submission_id)
            .first()
        )
        if existing:
            return existing

    now = _utcnow()
    today = now.strftime("%Y%m%d")
    report_id = f"ACT-{today}-{secrets.token_hex(3).upper()}"
    while db.query(Report.id).filter(Report.report_id == report_id).first():
        report_id = f"ACT-{today}-{secrets.token_hex(3).upper()}"

    person_name = payload.person_name or "Campus Incident / General"
    mobile_number = payload.mobile_number or "Not provided"
    reg_num = payload.register_number
    auth_details: Dict[str, Any] = {"source": f"{current_user.role.upper()} Direct Action Report"}

    if reg_num:
        try:
            db_name, db_reg, db_mobile, db_details = lookup_authorised_person(db, reg_num)
            person_name = db_name
            reg_num = db_reg
            if db_mobile and db_mobile != "Not on record":
                mobile_number = db_mobile
            auth_details = db_details
        except HTTPException:
            pass

    saved_proof = _persist_proof_photo(getattr(payload, "proof_photo", None))
    saved_scan_photo = _persist_proof_photo(getattr(payload, "scan_photo", None))
    if saved_scan_photo:
        auth_details = {**auth_details, "scan_photo": saved_scan_photo}
    saved_voice_note = _persist_voice_note(getattr(payload, "voice_note", None))
    is_cso = current_user.role == "cso"
    initial_status = STATUS_ACTION_TAKEN if is_cso else STATUS_ESCALATED_TO_CSO
    report = Report(
        report_id=report_id,
        client_submission_id=payload.client_submission_id,
        classification=payload.classification,
        person_name=person_name,
        mobile_number=mobile_number,
        register_number=reg_num,
        authorisation_details=auth_details,
        location_block=payload.location_block or "Main Gate",
        security_comments=payload.notes or "",
        proof_photo=saved_proof,
        voice_note=saved_voice_note,
        reported_by_user_id=current_user.id,
        reported_by_name=current_user.full_name,
        reported_by_username=current_user.username,
        reported_by_role=current_user.role,
        reported_by_identifier=current_user.username,
        status=initial_status,
        supervisor_comments=payload.action_taken if not is_cso else None,
        supervisor_name=current_user.full_name if not is_cso else None,
        supervisor_id=current_user.username if not is_cso else None,
        escalated_at=now,
        cso_comments=payload.action_taken if is_cso else None,
        cso_name=current_user.full_name if is_cso else None,
        cso_id=current_user.username if is_cso else None,
        action_taken_at=now if is_cso else None,
        created_at=now,
        updated_at=now,
    )
    db.add(report)
    db.flush()

    direct_inst_id = resolve_report_institution_id(InstitutionLookupContext(db), report)

    _add_history_entry(
        db=db,
        report=report,
        action_type=initial_status,
        actor=current_user,
        comments=payload.action_taken,
        previous_status=None,
        new_status=initial_status,
        timestamp=now,
    )
    db.commit()

    notify_targets = (
        ("cso", "manager")
        if payload.classification == CLASSIFICATION_AUTHORISED
        else ("cso",)
    )
    for target_role in notify_targets:
        if target_role == current_user.role:
            continue
        create_notification(
            db,
            title="Misbehaviour Report" if payload.classification == CLASSIFICATION_AUTHORISED else "Unauthorised Alert",
            message=f"{person_name} reported at {report.location_block}",
            recipient_role=target_role,
            notification_type="MISBEHAVIOUR" if payload.classification == CLASSIFICATION_AUTHORISED else "UNAUTHORISED",
            reference_id=report.report_id,
            metadata_json={
                "report_id": report.report_id,
                "classification": payload.classification,
                "institution_id": direct_inst_id,
            },
        )

    return _fetch_report_or_404(db, report.report_id)
