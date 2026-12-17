from datetime import datetime, timezone
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user_optional, require_roles
from app.core.database import get_db
from app.models.admin_setting import AdminPermissionSetting
from app.models.audit_log import AuditLog
from app.models.user import User

router = APIRouter(prefix="/admin-settings", tags=["Admin Permissions"])

KEY_FIELD_VISIBILITY = "log_field_visibility"
KEY_MANAGER_PERMISSIONS = "manager_edit_permissions"

DEFAULT_LOG_FIELD_VISIBILITY: Dict[str, bool] = {
    "name": True,
    "registerNumber": True,
    "class": True,
    "department": True,
    "year": True,
    "batch": True,
    "institute": True,
    "accommodationType": True,
    "hostelName": True,
    "roomNumber": True,
    "transportationType": True,
    "location": True,
    "vehicleNumber": True,
    "boardingPoint": True,
    "routeNumber": True,
}

DEFAULT_MANAGER_EDIT_PERMISSIONS: Dict[str, bool] = {
    "name": True,
    "department": True,
    "year": True,
    "batch": True,
    "section": True,
    "accommodationType": True,
    "hostelName": True,
    "roomNumber": True,
    "transportationType": True,
    "residentialLocation": True,
    "vehicleNumber": True,
    "boardingPoint": True,
    "routeNumber": True,
}


class PermissionChecklistPayload(BaseModel):
    config: Dict[str, bool]
    comments: Optional[str] = None


def _merge_config(defaults: Dict[str, bool], saved: Optional[Dict[str, Any]]) -> Dict[str, bool]:
    merged = dict(defaults)
    if isinstance(saved, dict):
        for key in defaults:
            if key in saved:
                merged[key] = bool(saved[key])
    return merged


def get_permission_config(
    db: Session,
    setting_key: str,
    defaults: Dict[str, bool],
) -> tuple[Dict[str, bool], Optional[AdminPermissionSetting]]:
    row = (
        db.query(AdminPermissionSetting)
        .filter(AdminPermissionSetting.setting_key == setting_key)
        .first()
    )
    if not row:
        return dict(defaults), None
    return _merge_config(defaults, row.config_json), row


def _build_permissions_response(db: Session) -> Dict[str, Any]:
    vis_cfg, vis_row = get_permission_config(db, KEY_FIELD_VISIBILITY, DEFAULT_LOG_FIELD_VISIBILITY)
    perm_cfg, perm_row = get_permission_config(db, KEY_MANAGER_PERMISSIONS, DEFAULT_MANAGER_EDIT_PERMISSIONS)
    return {
        "log_field_visibility": vis_cfg,
        "manager_edit_permissions": perm_cfg,
        "visibility_updated_by": vis_row.updated_by if vis_row else None,
        "visibility_updated_at": vis_row.updated_at.isoformat() if vis_row and vis_row.updated_at else None,
        "permissions_updated_by": perm_row.updated_by if perm_row else None,
        "permissions_updated_at": perm_row.updated_at.isoformat() if perm_row and perm_row.updated_at else None,
    }


def _save_permission_setting(
    db: Session,
    *,
    setting_key: str,
    defaults: Dict[str, bool],
    payload: PermissionChecklistPayload,
    actor: User,
    action_label: str,
) -> Dict[str, Any]:
    clean_cfg = _merge_config(defaults, payload.config)
    now = datetime.now(timezone.utc)
    clean_comment = (payload.comments or "").strip() or None

    row = (
        db.query(AdminPermissionSetting)
        .filter(AdminPermissionSetting.setting_key == setting_key)
        .first()
    )
    prev_cfg = _merge_config(defaults, row.config_json if row else None)
    if row:
        row.config_json = clean_cfg
        row.comments = clean_comment
        row.updated_by = actor.full_name
        row.updated_at = now
    else:
        row = AdminPermissionSetting(
            setting_key=setting_key,
            config_json=clean_cfg,
            comments=clean_comment,
            updated_by=actor.full_name,
            updated_at=now,
        )
        db.add(row)

    diffs = [
        {"field": k, "old": prev_cfg[k], "new": clean_cfg[k]}
        for k in defaults
        if prev_cfg.get(k) != clean_cfg.get(k)
    ]
    db.add(
        AuditLog(
            actor_username=actor.username,
            actor_role="Super admin" if actor.role == "admin" else actor.role,
            action=action_label,
            target_type="AdminPermissionSetting",
            target_id=setting_key,
            details={"comments": clean_comment, "changes": diffs},
            timestamp=now,
        )
    )
    db.commit()
    return _build_permissions_response(db)


@router.get("/permissions")
def get_admin_permissions(
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    return _build_permissions_response(db)


@router.put("/field-visibility")
def update_field_visibility(
    payload: PermissionChecklistPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    return _save_permission_setting(
        db,
        setting_key=KEY_FIELD_VISIBILITY,
        defaults=DEFAULT_LOG_FIELD_VISIBILITY,
        payload=payload,
        actor=current_user,
        action_label="Settings Modified",
    )


@router.put("/manager-permissions")
def update_manager_permissions(
    payload: PermissionChecklistPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    return _save_permission_setting(
        db,
        setting_key=KEY_MANAGER_PERMISSIONS,
        defaults=DEFAULT_MANAGER_EDIT_PERMISSIONS,
        payload=payload,
        actor=current_user,
        action_label="Access Permissions Updated",
    )


@router.post("/flush-data")
def flush_operational_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    """
    Flush fed/student/log/report data for clean testing while keeping
    12 institutions, portal user accounts, guards, supervisors, locations, and permission settings.
    """
    from app.models.access_log import AccessLog
    from app.models.biometric import BiometricTemplate
    from app.models.manager_request import ManagerRequest
    from app.models.notification import Notification
    from app.models.report import Report, ReportHistory
    from app.models.student import AccommodationHistory, Student
    from app.models.user_device import UserDeviceSession
    from app.models.visitor_pass import VisitorPass

    deleted: Dict[str, int] = {}
    for label, model in [
        ("report_history", ReportHistory),
        ("reports", Report),
        ("access_logs", AccessLog),
        ("accommodation_history", AccommodationHistory),
        ("students", Student),
        ("biometric_templates", BiometricTemplate),
        ("notifications", Notification),
        ("visitor_passes", VisitorPass),
        ("manager_requests", ManagerRequest),
        ("audit_logs", AuditLog),
        ("user_device_sessions", UserDeviceSession),
    ]:
        deleted[label] = db.query(model).delete(synchronize_session=False)

    db.commit()
    return {"status": "flushed", "deleted": deleted}
