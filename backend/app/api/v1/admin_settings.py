from datetime import datetime, timezone
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user_optional, require_roles
from app.core.database import get_db
from app.models.admin_setting import AdminPermissionSetting
from app.models.audit_log import AuditLog
from app.models.user import User
from app.services.db_clearance_service import (
    compute_db_clearance_status,
    execute_auto_clearance,
    execute_manual_clearance,
    save_db_clearance_policy,
)

router = APIRouter(prefix="/admin-settings", tags=["Admin Permissions"])

KEY_FIELD_VISIBILITY = "log_field_visibility"
KEY_ROLE_FIELD_VISIBILITY = "role_field_visibility"
KEY_MANAGER_PERMISSIONS = "manager_edit_permissions"
KEY_CSO_PERMISSIONS = "cso_edit_permissions"

VISIBILITY_ROLES = (
    "security",
    "supervisor",
    "cso",
    "manager",
    "warden",
    "welfare",
    "admin",
)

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
    "boardingPoint": True,
    "routeNumber": True,
}

DEFAULT_ROLE_FIELD_VISIBILITY: Dict[str, Dict[str, bool]] = {
    r: dict(DEFAULT_LOG_FIELD_VISIBILITY) for r in VISIBILITY_ROLES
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
    "boardingPoint": True,
    "routeNumber": True,
}

DEFAULT_CSO_EDIT_PERMISSIONS: Dict[str, bool] = {
    "name": True,
    "employeeId": True,
    "phone": True,
    "currentGate": True,
    "shiftName": True,
    "shiftTiming": True,
    "dutyStatus": True,
    "accountStatus": True,
}


class PermissionChecklistPayload(BaseModel):
    config: Dict[str, bool] = {}
    role_configs: Optional[Dict[str, Dict[str, bool]]] = None
    comments: Optional[str] = None


def _merge_config(defaults: Dict[str, bool], saved: Optional[Dict[str, Any]]) -> Dict[str, bool]:
    merged = dict(defaults)
    if isinstance(saved, dict):
        for key in defaults:
            if key in saved:
                merged[key] = bool(saved[key])
    return merged


def _merge_role_configs(
    fallback: Dict[str, bool],
    saved: Optional[Dict[str, Any]],
) -> Dict[str, Dict[str, bool]]:
    result: Dict[str, Dict[str, bool]] = {}
    for role_key in VISIBILITY_ROLES:
        role_saved = saved.get(role_key) if isinstance(saved, dict) else None
        result[role_key] = _merge_config(fallback, role_saved if isinstance(role_saved, dict) else None)
    return result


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
    role_vis_row = (
        db.query(AdminPermissionSetting)
        .filter(AdminPermissionSetting.setting_key == KEY_ROLE_FIELD_VISIBILITY)
        .first()
    )
    role_vis_cfg = _merge_role_configs(
        vis_cfg,
        role_vis_row.config_json if role_vis_row else None,
    )
    perm_cfg, perm_row = get_permission_config(db, KEY_MANAGER_PERMISSIONS, DEFAULT_MANAGER_EDIT_PERMISSIONS)
    cso_cfg, cso_row = get_permission_config(db, KEY_CSO_PERMISSIONS, DEFAULT_CSO_EDIT_PERMISSIONS)
    eff_vis_row = role_vis_row or vis_row
    return {
        "log_field_visibility": vis_cfg,
        "role_field_visibility": role_vis_cfg,
        "manager_edit_permissions": perm_cfg,
        "cso_edit_permissions": cso_cfg,
        "visibility_updated_by": eff_vis_row.updated_by if eff_vis_row else None,
        "visibility_updated_at": eff_vis_row.updated_at.isoformat() if eff_vis_row and eff_vis_row.updated_at else None,
        "permissions_updated_by": perm_row.updated_by if perm_row else None,
        "permissions_updated_at": perm_row.updated_at.isoformat() if perm_row and perm_row.updated_at else None,
        "cso_permissions_updated_by": cso_row.updated_by if cso_row else None,
        "cso_permissions_updated_at": cso_row.updated_at.isoformat() if cso_row and cso_row.updated_at else None,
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
    now = datetime.now(timezone.utc)
    clean_comment = (payload.comments or "").strip() or None

    if isinstance(payload.role_configs, dict) and payload.role_configs:
        clean_role_configs = _merge_role_configs(DEFAULT_LOG_FIELD_VISIBILITY, payload.role_configs)
        role_row = (
            db.query(AdminPermissionSetting)
            .filter(AdminPermissionSetting.setting_key == KEY_ROLE_FIELD_VISIBILITY)
            .first()
        )
        if role_row:
            role_row.config_json = clean_role_configs
            role_row.comments = clean_comment
            role_row.updated_by = current_user.full_name
            role_row.updated_at = now
        else:
            db.add(
                AdminPermissionSetting(
                    setting_key=KEY_ROLE_FIELD_VISIBILITY,
                    config_json=clean_role_configs,
                    comments=clean_comment,
                    updated_by=current_user.full_name,
                    updated_at=now,
                )
            )
        # Keep legacy key aligned with Security role or provided fallback config
        fallback_cfg = _merge_config(
            DEFAULT_LOG_FIELD_VISIBILITY,
            payload.config if payload.config else clean_role_configs.get("security"),
        )
        legacy_row = (
            db.query(AdminPermissionSetting)
            .filter(AdminPermissionSetting.setting_key == KEY_FIELD_VISIBILITY)
            .first()
        )
        if legacy_row:
            legacy_row.config_json = fallback_cfg
            legacy_row.comments = clean_comment
            legacy_row.updated_by = current_user.full_name
            legacy_row.updated_at = now
        else:
            db.add(
                AdminPermissionSetting(
                    setting_key=KEY_FIELD_VISIBILITY,
                    config_json=fallback_cfg,
                    comments=clean_comment,
                    updated_by=current_user.full_name,
                    updated_at=now,
                )
            )
        db.add(
            AuditLog(
                actor_username=current_user.username,
                actor_role="Super admin",
                action="Settings Modified",
                target_type="AdminPermissionSetting",
                target_id=KEY_ROLE_FIELD_VISIBILITY,
                details={"comments": clean_comment, "roles": list(clean_role_configs.keys())},
                timestamp=now,
            )
        )
        db.commit()
        return _build_permissions_response(db)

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


@router.put("/cso-permissions")
def update_cso_permissions(
    payload: PermissionChecklistPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    return _save_permission_setting(
        db,
        setting_key=KEY_CSO_PERMISSIONS,
        defaults=DEFAULT_CSO_EDIT_PERMISSIONS,
        payload=payload,
        actor=current_user,
        action_label="Access Permissions Updated",
    )


class DbClearancePolicyPayload(BaseModel):
    auto_enabled: bool = False
    apply_all_including_severe: bool = False
    rules: Dict[str, Dict[str, Any]]
    comments: Optional[str] = None


class DbClearanceRunPayload(BaseModel):
    mode: str = "manual"  # manual | auto
    scope: Optional[str] = "entry_records"
    comments: Optional[str] = None


@router.get("/db-clearance")
def get_db_clearance_endpoint(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    execute_auto_clearance(db, force=False)
    return compute_db_clearance_status(db)


@router.put("/db-clearance")
def update_db_clearance_policy_endpoint(
    payload: DbClearancePolicyPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    return save_db_clearance_policy(
        db,
        raw_policy={
            "auto_enabled": payload.auto_enabled,
            "apply_all_including_severe": payload.apply_all_including_severe,
            "rules": payload.rules,
        },
        comments=payload.comments,
        actor=current_user,
    )


@router.post("/db-clearance/run")
def run_db_clearance_endpoint(
    payload: DbClearanceRunPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    mode = (payload.mode or "manual").strip().lower()
    if mode == "auto":
        deleted_total = execute_auto_clearance(db, force=True, actor=current_user)
        status_after = compute_db_clearance_status(db)
        return {
            "status": "cleared",
            "mode": "auto",
            "deleted_total": deleted_total,
            "deleted": status_after["policy"].get("last_run_deleted") or {},
            "db_status": status_after,
        }

    try:
        res = execute_manual_clearance(
            db,
            scope=payload.scope or "entry_records",
            actor=current_user,
            comments=payload.comments,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    res["db_status"] = compute_db_clearance_status(db)
    return res


@router.post("/flush-data")
def flush_operational_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    """
    Flush fed/student/log/report data for clean testing while keeping
    12 institutions, portal user accounts, guards, supervisors, locations, and permission settings.
    """
    res = execute_manual_clearance(db, scope="all_data", actor=current_user, comments="Full operational DB flush")
    return {"status": "flushed", "deleted": res["deleted"]}
