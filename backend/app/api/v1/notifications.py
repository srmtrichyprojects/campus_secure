from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.notification import Notification
from app.services.notification_service import list_notifications, mark_notification_read
from app.api.deps import get_current_user
from app.models.user import User
from app.services.institution_scope import effective_cso_institution_id

router = APIRouter(prefix="/notifications", tags=["Notifications"])


@router.get("/")
def get_user_notifications(
    unread_only: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "security":
        raise HTTPException(
            status_code=403,
            detail="Security role does not have permission to receive or view notifications.",
        )
    notifs = list_notifications(
        db,
        role=current_user.role,
        username=current_user.username,
        unread_only=unread_only,
    )
    cso_inst_id = effective_cso_institution_id(current_user)
    if cso_inst_id is not None:
        notifs = [
            n
            for n in notifs
            if not isinstance(n.metadata_json, dict)
            or n.metadata_json.get("institution_id") is None
            or int(n.metadata_json.get("institution_id")) == int(cso_inst_id)
        ]
    return [
        {
            "id": n.id,
            "title": n.title,
            "message": n.message,
            "notification_type": n.notification_type,
            "reference_id": n.reference_id,
            "is_read": n.is_read,
            "metadata": n.metadata_json,
            "created_at": n.created_at.isoformat() if n.created_at else None,
        }
        for n in notifs
    ]


@router.post("/{notification_id}/read")
def mark_read_endpoint(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "security":
        raise HTTPException(
            status_code=403,
            detail="Security role does not have permission to access notifications.",
        )
    notif = db.query(Notification).filter(Notification.id == notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if current_user.role != "admin":
        if notif.recipient_role and notif.recipient_role != current_user.role:
            raise HTTPException(status_code=403, detail="Access denied for this notification.")
        if notif.recipient_username and notif.recipient_username != current_user.username:
            raise HTTPException(status_code=403, detail="Access denied for this notification.")
    notif = mark_notification_read(db, notification_id)
    return {"success": True, "id": notif.id, "is_read": notif.is_read}
