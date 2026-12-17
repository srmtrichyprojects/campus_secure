from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.report import (
    DirectActionReportCreate,
    ReportAuthorisedLookupOut,
    ReportCommentActionRequest,
    ReportCreate,
    ReportOut,
    ReportRevokeRequest,
)
from app.services import report_service

router = APIRouter(prefix="/reports", tags=["Security Reports"])


def _require_exact_roles(current_user: User, allowed_roles: tuple[str, ...]) -> User:
    if current_user.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{current_user.role}' is not authorized to perform this action.",
        )
    return current_user


@router.get("/lookup/{identifier}", response_model=ReportAuthorisedLookupOut)
def lookup_authorised_record(
    identifier: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("security", "supervisor", "cso", "manager"))
    return report_service.get_authorised_lookup(db, identifier)


@router.post("/", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
def submit_report(
    payload: ReportCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("security",))
    return report_service.create_report(db, payload, current_user)


@router.post("/action-report", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
def submit_direct_action_report(
    payload: DirectActionReportCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("supervisor", "cso"))
    return report_service.create_direct_action_report(db, payload, current_user)


@router.get("/", response_model=List[ReportOut])
def list_reports(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    classification: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("security", "supervisor", "cso", "manager", "admin"))
    return report_service.list_reports(
        db,
        viewer_role=current_user.role,
        status_filter=status_filter,
        classification_filter=classification,
        limit=limit,
        viewer_user=current_user,
    )


@router.get("/{report_id}", response_model=ReportOut)
def get_report(
    report_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("security", "supervisor", "cso", "manager", "admin"))
    return report_service.get_report(
        db,
        report_id,
        viewer_role=current_user.role,
        viewer_user=current_user,
    )


@router.post("/{report_id}/maintenance", response_model=ReportOut)
def record_maintenance(
    report_id: str,
    payload: ReportCommentActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("supervisor", "cso"))
    return report_service.record_maintenance(
        db,
        report_id,
        payload.comments,
        current_user,
        proof_photo=payload.proof_photo,
        voice_note=payload.voice_note,
    )


@router.post("/{report_id}/escalate", response_model=ReportOut)
def escalate_report(
    report_id: str,
    payload: ReportCommentActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("supervisor",))
    return report_service.escalate_report(
        db,
        report_id,
        payload.comments,
        current_user,
        proof_photo=payload.proof_photo,
        voice_note=payload.voice_note,
        questionnaire=payload.questionnaire.model_dump() if payload.questionnaire else None,
    )


@router.post("/{report_id}/cso-notes", response_model=ReportOut)
def save_cso_notes(
    report_id: str,
    payload: ReportCommentActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("cso",))
    return report_service.save_cso_notes(db, report_id, payload.comments, current_user)


@router.post("/{report_id}/action", response_model=ReportOut)
def take_cso_action(
    report_id: str,
    payload: ReportCommentActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("cso",))
    return report_service.take_cso_action(
        db,
        report_id,
        payload.comments,
        current_user,
        cso_notes=payload.cso_notes,
        close_case=bool(payload.close_case),
    )


@router.post("/{report_id}/close", response_model=ReportOut)
def close_report(
    report_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("cso",))
    return report_service.close_report(db, report_id, current_user)


@router.post("/{report_id}/revoke", response_model=ReportOut)
def revoke_report(
    report_id: str,
    payload: ReportRevokeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("cso",))
    return report_service.revoke_report(db, report_id, payload.reason or "", current_user)


@router.post("/{report_id}/flag", response_model=ReportOut)
def toggle_misbehave_flag(
    report_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_exact_roles(current_user, ("cso",))
    return report_service.toggle_misbehave_flag(db, report_id, current_user)
