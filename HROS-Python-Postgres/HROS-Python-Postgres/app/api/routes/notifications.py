"""
HROS Notifications API — in-app notification centre.
"""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, Principal

router = APIRouter()


@router.get("/notifications")
def list_notifications(
    is_read: bool | None = None,
    limit: int = 50,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """List notifications for the current user."""
    base = "SELECT * FROM notifications WHERE user_id = :uid"
    params: dict = {"uid": str(principal.user_id), "limit": min(limit, 100)}
    if is_read is not None:
        base += " AND is_read = :is_read"
        params["is_read"] = is_read
    base += " ORDER BY created_at DESC LIMIT :limit"
    rows = db.execute(text(base), params).mappings().all()
    unread = db.execute(
        text("SELECT count(*) FROM notifications WHERE user_id = :uid AND is_read = false"),
        {"uid": str(principal.user_id)},
    ).scalar()
    return {
        "success": True,
        "notifications": [dict(r) for r in rows],
        "unreadCount": int(unread or 0),
    }


@router.get("/notifications/unread-count")
def unread_count(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    count = db.execute(
        text("SELECT count(*) FROM notifications WHERE user_id = :uid AND is_read = false"),
        {"uid": str(principal.user_id)},
    ).scalar()
    return {"count": int(count or 0)}


@router.patch("/notifications/{notification_id}/read")
def mark_read(
    notification_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    result = db.execute(
        text("""
            UPDATE notifications SET is_read = true, read_at = now()
            WHERE id = :id AND user_id = :uid AND is_read = false
        """),
        {"id": notification_id, "uid": str(principal.user_id)},
    )
    if result.rowcount == 0:
        raise HTTPException(404, "Notification not found or already read")
    db.commit()
    return {"marked_read": True}


@router.post("/notifications/read-all")
def mark_all_read(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    db.execute(
        text("UPDATE notifications SET is_read = true, read_at = now() WHERE user_id = :uid AND is_read = false"),
        {"uid": str(principal.user_id)},
    )
    db.commit()
    return {"marked_read": True}
