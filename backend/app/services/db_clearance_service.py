from copy import deepcopy
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.access_log import AccessLog
from app.models.admin_setting import AdminPermissionSetting
from app.models.audit_log import AuditLog
from app.models.biometric import BiometricTemplate
from app.models.manager_request import ManagerRequest
from app.models.notification import Notification
from app.models.report import Report, ReportHistory
from app.models.student import AccommodationHistory, Student
from app.models.user import User
from app.models.user_device import UserDeviceSession
from app.models.visitor_pass import VisitorPass

KEY_DB_CLEARANCE_POLICY = "db_clearance_policy"

DEFAULT_DB_CLEARANCE_POLICY: Dict[str, Any] = {
    "auto_enabled": False,
    "apply_all_including_severe": False,
    "rules": {
        "all_entry_records": {"enabled": False, "value": 1, "unit": "months"},
        "normal_records": {"enabled": True, "value": 1, "unit": "months"},
        "flagged_severe_records": {"enabled": True, "value": 3, "unit": "months"},
        "unauthorised_records": {"enabled": False, "value": 1, "unit": "months"},
        "audit_logs": {"enabled": False, "value": 3, "unit": "months"},
    },
    "last_run_at": None,
    "last_run_deleted": {},
    "updated_by": None,
    "updated_at": None,
}

# Avoid repeating expensive auto-purge sweeps on every single GET request.
_LAST_AUTO_SWEEP_MONOTONIC: Optional[float] = None


def _utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _normalize_rule(raw: Any, fallback: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        return dict(fallback)
    enabled = bool(raw.get("enabled", fallback["enabled"]))
    unit = str(raw.get("unit") or fallback["unit"]).strip().lower()
    if unit not in ("days", "weeks", "months", "years", "never"):
        unit = str(fallback["unit"])
    if unit == "never":
        enabled = False
        unit = str(fallback["unit"])
    try:
        val = int(raw.get("value", fallback["value"]))
    except (TypeError, ValueError):
        val = int(fallback["value"])
    val = max(1, min(val, 3650))
    return {"enabled": enabled, "value": val, "unit": unit}


def _merge_policy(saved: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    merged = deepcopy(DEFAULT_DB_CLEARANCE_POLICY)
    if not isinstance(saved, dict):
        return merged

    merged["auto_enabled"] = bool(saved.get("auto_enabled", merged["auto_enabled"]))
    merged["apply_all_including_severe"] = bool(
        saved.get("apply_all_including_severe", merged["apply_all_including_severe"])
    )
    saved_rules = saved.get("rules") if isinstance(saved.get("rules"), dict) else {}
    for key, fallback in DEFAULT_DB_CLEARANCE_POLICY["rules"].items():
        merged["rules"][key] = _normalize_rule(saved_rules.get(key), fallback)

    if saved.get("last_run_at"):
        merged["last_run_at"] = saved.get("last_run_at")
    if isinstance(saved.get("last_run_deleted"), dict):
        merged["last_run_deleted"] = saved.get("last_run_deleted")
    if saved.get("updated_by"):
        merged["updated_by"] = saved.get("updated_by")
    if saved.get("updated_at"):
        merged["updated_at"] = saved.get("updated_at")
    return merged


def _rule_timedelta(rule: Optional[Dict[str, Any]]) -> Optional[timedelta]:
    if not isinstance(rule, dict) or not rule.get("enabled"):
        return None
    try:
        value = int(rule.get("value") or 0)
    except (TypeError, ValueError):
        return None
    if value <= 0:
        return None
    unit = str(rule.get("unit") or "months").lower()
    if unit == "days":
        return timedelta(days=value)
    if unit == "weeks":
        return timedelta(days=value * 7)
    if unit == "years":
        return timedelta(days=value * 365)
    return timedelta(days=value * 30)


def get_db_clearance_policy(db: Session) -> Dict[str, Any]:
    row = (
        db.query(AdminPermissionSetting)
        .filter(AdminPermissionSetting.setting_key == KEY_DB_CLEARANCE_POLICY)
        .first()
    )
    return _merge_policy(row.config_json if row else None)


def get_flagged_retention_days(db: Session, flagged: bool) -> int:
    policy = get_db_clearance_policy(db)
    rules = policy["rules"]
    if flagged:
        delta = _rule_timedelta(rules.get("flagged_severe_records"))
        return max(1, delta.days) if delta else 90
    delta = _rule_timedelta(rules.get("normal_records")) or _rule_timedelta(rules.get("all_entry_records"))
    return max(1, delta.days) if delta else 30


def _collect_auto_candidates(db: Session, policy: Dict[str, Any]) -> Dict[str, List[Any]]:
    now_naive = _utcnow_naive()
    rules = policy["rules"]
    apply_all_incl_severe = bool(policy.get("apply_all_including_severe"))

    all_entry_td = _rule_timedelta(rules.get("all_entry_records"))
    normal_td = _rule_timedelta(rules.get("normal_records"))
    flagged_td = _rule_timedelta(rules.get("flagged_severe_records"))
    unauth_td = _rule_timedelta(rules.get("unauthorised_records"))
    audit_td = _rule_timedelta(rules.get("audit_logs"))

    effective_unauth_td = unauth_td or all_entry_td or normal_td
    effective_normal_td = normal_td or all_entry_td

    access_logs_to_delete: List[AccessLog] = []
    for log_row in db.query(AccessLog).all():
        ts = log_row.timestamp.replace(tzinfo=None) if log_row.timestamp else now_naive
        is_unauth = (
            log_row.verification_status == "Unauthorized"
            or log_row.review_status == "Unauthorised"
        )
        td = effective_unauth_td if is_unauth else (all_entry_td or normal_td)
        if td and ts <= now_naive - td:
            access_logs_to_delete.append(log_row)

    normal_reports_to_delete: List[Report] = []
    unauth_reports_to_delete: List[Report] = []
    flagged_reports_to_delete: List[Report] = []

    for rpt in db.query(Report).all():
        created = rpt.created_at.replace(tzinfo=None) if rpt.created_at else now_naive
        if rpt.is_flagged:
            td = all_entry_td if (apply_all_incl_severe and all_entry_td) else flagged_td
            if td:
                cutoff = now_naive - td
                ret_until = rpt.retention_until.replace(tzinfo=None) if rpt.retention_until else None
                if created <= cutoff and (ret_until is None or now_naive >= ret_until or flagged_td is not None):
                    flagged_reports_to_delete.append(rpt)
        elif rpt.classification == "UNAUTHORISED":
            if effective_unauth_td and created <= now_naive - effective_unauth_td:
                unauth_reports_to_delete.append(rpt)
        else:
            if effective_normal_td and created <= now_naive - effective_normal_td:
                normal_reports_to_delete.append(rpt)

    audit_logs_to_delete: List[AuditLog] = []
    if audit_td:
        audit_cutoff = now_naive - audit_td
        for audit_row in db.query(AuditLog).all():
            ts = audit_row.timestamp.replace(tzinfo=None) if audit_row.timestamp else now_naive
            if ts <= audit_cutoff:
                audit_logs_to_delete.append(audit_row)

    return {
        "access_logs": access_logs_to_delete,
        "normal_reports": normal_reports_to_delete,
        "unauthorised_reports": unauth_reports_to_delete,
        "flagged_reports": flagged_reports_to_delete,
        "audit_logs": audit_logs_to_delete,
    }


def compute_db_clearance_status(db: Session) -> Dict[str, Any]:
    policy = get_db_clearance_policy(db)

    access_logs_cnt = db.query(AccessLog.id).count()
    misbehave_cnt = db.query(Report.id).filter(Report.classification == "AUTHORISED").count()
    unauth_reports_cnt = db.query(Report.id).filter(Report.classification == "UNAUTHORISED").count()
    flagged_cnt = db.query(Report.id).filter(Report.is_flagged.is_(True)).count()
    normal_cnt = db.query(Report.id).filter(Report.is_flagged.is_(False)).count()
    students_cnt = db.query(Student.id).count()
    biometric_cnt = db.query(BiometricTemplate.id).count()
    audit_cnt = db.query(AuditLog.id).count()
    visitor_cnt = db.query(VisitorPass.id).count()

    candidates = _collect_auto_candidates(db, policy)
    eligible = {
        "access_logs": len(candidates["access_logs"]),
        "normal_reports": len(candidates["normal_reports"]),
        "unauthorised_reports": len(candidates["unauthorised_reports"]),
        "flagged_reports": len(candidates["flagged_reports"]),
        "audit_logs": len(candidates["audit_logs"]),
    }
    eligible["total"] = sum(eligible.values())

    return {
        "policy": policy,
        "counts": {
            "access_logs": access_logs_cnt,
            "misbehave_reports": misbehave_cnt,
            "unauthorised_reports": unauth_reports_cnt,
            "flagged_reports": flagged_cnt,
            "normal_reports": normal_cnt,
            "entry_records_total": access_logs_cnt + misbehave_cnt + unauth_reports_cnt,
            "students": students_cnt,
            "biometric_templates": biometric_cnt,
            "audit_logs": audit_cnt,
            "visitor_passes": visitor_cnt,
        },
        "eligible": eligible,
    }


def save_db_clearance_policy(
    db: Session,
    *,
    raw_policy: Dict[str, Any],
    comments: Optional[str],
    actor: User,
) -> Dict[str, Any]:
    existing_row = (
        db.query(AdminPermissionSetting)
        .filter(AdminPermissionSetting.setting_key == KEY_DB_CLEARANCE_POLICY)
        .first()
    )
    prev_policy = _merge_policy(existing_row.config_json if existing_row else None)
    next_policy = _merge_policy(raw_policy)
    now = datetime.now(timezone.utc)
    next_policy["last_run_at"] = prev_policy.get("last_run_at")
    next_policy["last_run_deleted"] = prev_policy.get("last_run_deleted") or {}
    next_policy["updated_by"] = actor.full_name
    next_policy["updated_at"] = now.isoformat()

    clean_comment = (comments or "").strip() or "Updated automated DB clearance schedule policy."
    if existing_row:
        existing_row.config_json = next_policy
        existing_row.comments = clean_comment
        existing_row.updated_by = actor.full_name
        existing_row.updated_at = now
    else:
        db.add(
            AdminPermissionSetting(
                setting_key=KEY_DB_CLEARANCE_POLICY,
                config_json=next_policy,
                comments=clean_comment,
                updated_by=actor.full_name,
                updated_at=now,
            )
        )

    db.add(
        AuditLog(
            actor_username=actor.username,
            actor_role="Super admin" if actor.role == "admin" else actor.role,
            action="Settings Modified",
            target_type="DBClearancePolicy",
            target_id=KEY_DB_CLEARANCE_POLICY,
            details={
                "comments": clean_comment,
                "auto_enabled": next_policy["auto_enabled"],
                "apply_all_including_severe": next_policy["apply_all_including_severe"],
                "rules": next_policy["rules"],
            },
            timestamp=now,
        )
    )
    db.commit()
    return compute_db_clearance_status(db)


def execute_auto_clearance(
    db: Session,
    *,
    force: bool = False,
    actor: Optional[User] = None,
) -> int:
    global _LAST_AUTO_SWEEP_MONOTONIC
    import time

    now_mono = time.monotonic()
    if not force and _LAST_AUTO_SWEEP_MONOTONIC is not None and (now_mono - _LAST_AUTO_SWEEP_MONOTONIC) < 1800:
        return 0
    _LAST_AUTO_SWEEP_MONOTONIC = now_mono

    policy = get_db_clearance_policy(db)
    if not force and not policy.get("auto_enabled"):
        return 0

    candidates = _collect_auto_candidates(db, policy)
    deleted_counts = {
        "access_logs": 0,
        "normal_reports": 0,
        "unauthorised_reports": 0,
        "flagged_reports": 0,
        "audit_logs": 0,
    }

    for obj in candidates["access_logs"]:
        db.delete(obj)
        deleted_counts["access_logs"] += 1
    for obj in candidates["normal_reports"]:
        db.delete(obj)
        deleted_counts["normal_reports"] += 1
    for obj in candidates["unauthorised_reports"]:
        db.delete(obj)
        deleted_counts["unauthorised_reports"] += 1
    for obj in candidates["flagged_reports"]:
        db.delete(obj)
        deleted_counts["flagged_reports"] += 1
    for obj in candidates["audit_logs"]:
        db.delete(obj)
        deleted_counts["audit_logs"] += 1

    total_deleted = sum(deleted_counts.values())
    now = datetime.now(timezone.utc)
    if total_deleted > 0 or force:
        policy["last_run_at"] = now.isoformat()
        policy["last_run_deleted"] = deleted_counts
        setting_row = (
            db.query(AdminPermissionSetting)
            .filter(AdminPermissionSetting.setting_key == KEY_DB_CLEARANCE_POLICY)
            .first()
        )
        if setting_row:
            setting_row.config_json = policy
        else:
            db.add(
                AdminPermissionSetting(
                    setting_key=KEY_DB_CLEARANCE_POLICY,
                    config_json=policy,
                    comments="Auto-clearance execution metadata",
                    updated_by=actor.full_name if actor else "System",
                    updated_at=now,
                )
            )
        if actor and total_deleted > 0:
            db.add(
                AuditLog(
                    actor_username=actor.username,
                    actor_role="Super admin",
                    action="DB Auto-Clearance Run",
                    target_type="Database",
                    target_id=KEY_DB_CLEARANCE_POLICY,
                    details={"deleted": deleted_counts},
                    timestamp=now,
                )
            )
        db.commit()
    return total_deleted


def execute_manual_clearance(
    db: Session,
    *,
    scope: str,
    actor: User,
    comments: Optional[str] = None,
) -> Dict[str, Any]:
    clean_scope = (scope or "entry_records").strip().lower()
    deleted: Dict[str, int] = {}

    if clean_scope == "entry_records":
        deleted["report_history"] = db.query(ReportHistory).delete(synchronize_session=False)
        deleted["reports"] = db.query(Report).delete(synchronize_session=False)
        deleted["access_logs"] = db.query(AccessLog).delete(synchronize_session=False)
        deleted["notifications"] = db.query(Notification).delete(synchronize_session=False)
    elif clean_scope == "non_severe_entries":
        unflagged_ids = [
            r[0] for r in db.query(Report.id).filter(Report.is_flagged.is_(False)).all()
        ]
        deleted["report_history"] = (
            db.query(ReportHistory)
            .filter(ReportHistory.report_pk.in_(unflagged_ids))
            .delete(synchronize_session=False)
            if unflagged_ids
            else 0
        )
        deleted["reports_unflagged"] = (
            db.query(Report).filter(Report.id.in_(unflagged_ids)).delete(synchronize_session=False)
            if unflagged_ids
            else 0
        )
        deleted["access_logs"] = db.query(AccessLog).delete(synchronize_session=False)
    elif clean_scope == "unauthorised_only":
        unauth_ids = [
            r[0] for r in db.query(Report.id).filter(Report.classification == "UNAUTHORISED").all()
        ]
        deleted["report_history"] = (
            db.query(ReportHistory)
            .filter(ReportHistory.report_pk.in_(unauth_ids))
            .delete(synchronize_session=False)
            if unauth_ids
            else 0
        )
        deleted["unauthorised_reports"] = (
            db.query(Report).filter(Report.id.in_(unauth_ids)).delete(synchronize_session=False)
            if unauth_ids
            else 0
        )
        deleted["unauthorised_access_logs"] = (
            db.query(AccessLog)
            .filter(
                (AccessLog.verification_status == "Unauthorized")
                | (AccessLog.review_status == "Unauthorised")
            )
            .delete(synchronize_session=False)
        )
    elif clean_scope == "flagged_only":
        flagged_ids = [
            r[0] for r in db.query(Report.id).filter(Report.is_flagged.is_(True)).all()
        ]
        deleted["report_history"] = (
            db.query(ReportHistory)
            .filter(ReportHistory.report_pk.in_(flagged_ids))
            .delete(synchronize_session=False)
            if flagged_ids
            else 0
        )
        deleted["flagged_reports"] = (
            db.query(Report).filter(Report.id.in_(flagged_ids)).delete(synchronize_session=False)
            if flagged_ids
            else 0
        )
    elif clean_scope == "audit_logs":
        deleted["audit_logs"] = db.query(AuditLog).delete(synchronize_session=False)
    elif clean_scope == "all_data":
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
    else:
        raise ValueError(f"Unsupported DB clearance scope: '{scope}'")

    now = datetime.now(timezone.utc)
    if clean_scope not in ("audit_logs", "all_data"):
        db.add(
            AuditLog(
                actor_username=actor.username,
                actor_role="Super admin",
                action=f"DB Clearance ({clean_scope})",
                target_type="Database",
                target_id=clean_scope,
                details={
                    "comments": (comments or "").strip() or f"Manual clearance for '{clean_scope}'.",
                    "deleted": deleted,
                },
                timestamp=now,
            )
        )

    db.commit()
    return {
        "status": "cleared",
        "scope": clean_scope,
        "deleted": deleted,
        "cleared_at": now.isoformat(),
    }
