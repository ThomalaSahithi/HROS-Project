"""Hospital-scoped support request APIs migrated from Supabase to PostgreSQL."""
from __future__ import annotations

from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import Principal, get_principal, require_hr
from app.services.notifications import create_notification, notify_hospital_hr
from app.services.support_escalation import classify_support

router = APIRouter()
STATUSES = {"open", "in_progress", "waiting_for_information", "resolved", "closed"}
CATEGORIES = {
    "technical_issue", "chatbot_issue", "job_management",
    "applicant_management", "access_permissions", "other",
}
PRIORITIES = {"low", "normal", "high", "urgent"}


def _request_or_404(db: Session, request_id: UUID, principal: Principal):
    row = db.execute(text("""
        SELECT id, hospital_id, requester_id, requester_role, category,
               subject, description, priority, status, assigned_to,
               resolution_note, created_at, updated_at, resolved_at
        FROM hros_support_requests
        WHERE id = :rid AND hospital_id = :hid
    """), {"rid": request_id, "hid": principal.hospital_id}).mappings().first()
    if not row:
        raise HTTPException(404, "Support request not found")
    return row


def _resolve_support_hospital_id(db: Session, principal: Principal):
    if principal.hospital_id:
        return principal.hospital_id
    applied_hid = db.execute(text("""
        SELECT j.hospital_id
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        JOIN jobs j ON j.id = a.job_id
        WHERE c.user_id = :uid
        ORDER BY a.applied_at DESC
        LIMIT 1
    """), {"uid": principal.user_id}).scalar()
    if applied_hid:
        return applied_hid
    return db.execute(text("SELECT id FROM hospitals ORDER BY created_at ASC LIMIT 1")).scalar()


@router.get("/support")
def list_support_requests(
    db: Session = Depends(get_db), principal: Principal = Depends(get_principal)
):
    if principal.is_hr:
        rows = db.execute(text("""
            SELECT id, category, subject, description, priority, status,
                   requester_role, requester_id, assigned_to, resolution_note,
                   created_at, updated_at, resolved_at
            FROM hros_support_requests
            WHERE hospital_id = :hid
            ORDER BY created_at DESC LIMIT 100
        """), {"hid": principal.hospital_id}).mappings().all()
    else:
        rows = db.execute(text("""
            SELECT id, category, subject, description, priority, status,
                   requester_role, requester_id, assigned_to, resolution_note,
                   created_at, updated_at, resolved_at
            FROM hros_support_requests
            WHERE requester_id = :uid
            ORDER BY created_at DESC LIMIT 100
        """), {"uid": principal.user_id}).mappings().all()
    data = [dict(r) for r in rows]
    return {"success": True, "total": len(data), "supportRequests": data}


@router.post("/support", status_code=201)
def create_support_request(
    payload: dict, db: Session = Depends(get_db), principal: Principal = Depends(get_principal)
):
    category = str(payload.get("category", "other")).strip()
    subject = str(payload.get("subject", "")).strip()
    description = str(payload.get("description", "")).strip()
    priority = str(payload.get("priority", "normal")).strip()
    if category not in CATEGORIES:
        raise HTTPException(422, "Invalid support category")
    if not 5 <= len(subject) <= 150:
        raise HTTPException(422, "Subject must contain 5 to 150 characters")
    if not 10 <= len(description) <= 5000:
        raise HTTPException(422, "Description must contain 10 to 5,000 characters")
    if priority not in PRIORITIES:
        raise HTTPException(422, "Invalid support priority")

    hospital_id = _resolve_support_hospital_id(db, principal)
    if not hospital_id:
        raise HTTPException(400, "No hospital found to route this support request")

    request_id = uuid4()
    try:
        db.execute(text("""
            INSERT INTO hros_support_requests
                (id, hospital_id, requester_id, requester_role, category,
                 subject, description, priority, status)
            VALUES (:id, :hid, :uid, :role, :category, :subject,
                    :description, :priority, 'open')
        """), {
            "id": request_id, "hid": hospital_id,
            "uid": principal.user_id, "role": principal.role,
            "category": category, "subject": subject,
            "description": description, "priority": priority,
        })
        db.execute(text("""
            INSERT INTO hros_support_notifications
                (id, recipient_id, hospital_id, support_request_id,
                 notification_type, title, message)
            SELECT gen_random_uuid(), up.user_id, :hid, :rid,
                   'support_request_created', :title, :message
            FROM user_profiles up
            WHERE up.hospital_id = :hid
              AND up.role IN ('recruiter', 'hr_manager', 'admin')
              AND up.is_active = true
            ON CONFLICT (recipient_id, support_request_id, notification_type) DO NOTHING
        """), {
            "hid": hospital_id, "rid": request_id,
            "uid": principal.user_id,
            "title": f"New support request: {subject[:100]}",
            "message": description[:500],
        })
        notify_hospital_hr(
            db,
            hospital_id,
            "support_request",
            f"New support request: {subject[:100]}",
            description[:280],
            entity_type="support",
            entity_id=request_id,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    escalation = classify_support(category, subject, description)
    return {
        "success": True, "support_request_id": str(request_id),
        "status": "open", "escalation": escalation,
    }


@router.patch("/support")
def update_support_request(
    payload: dict, db: Session = Depends(get_db), principal: Principal = Depends(require_hr)
):
    try:
        request_id = UUID(str(payload.get("requestId", "")))
    except (ValueError, TypeError):
        raise HTTPException(422, "Invalid support request ID")
    row = _request_or_404(db, request_id, principal)
    status = payload.get("status", row["status"])
    assignee = payload.get("assignedTo", row["assigned_to"])
    note = payload.get("resolutionNote", row["resolution_note"])
    if status not in STATUSES:
        raise HTTPException(422, "Invalid support request status")
    if note is not None and (not isinstance(note, str) or len(note) > 2000):
        raise HTTPException(422, "Resolution note cannot exceed 2,000 characters")
    if status == "resolved" and (not note or len(note.strip()) < 10):
        raise HTTPException(422, "A resolution note of at least 10 characters is required")
    if assignee is not None:
        try:
            assignee = UUID(str(assignee))
        except (ValueError, TypeError):
            raise HTTPException(422, "Invalid assignee")
        valid_assignee = db.execute(text("""
            SELECT 1 FROM user_profiles
            WHERE user_id = :uid AND hospital_id = :hid
              AND role IN ('recruiter', 'hr_manager', 'admin') AND is_active = true
        """), {"uid": assignee, "hid": principal.hospital_id}).scalar()
        if not valid_assignee:
            raise HTTPException(422, "Assignee must be an active HR user in this hospital")

    old_status, old_assignee = row["status"], row["assigned_to"]
    status_changed = status != old_status
    assignment_changed = assignee != old_assignee
    note_changed = note != row["resolution_note"]
    if not (status_changed or assignment_changed or note_changed):
        return {"success": True, "message": "No changes were necessary"}

    if status_changed and assignment_changed:
        action = "status_and_assignment_updated"
    elif status_changed:
        action = "status_updated"
    elif assignment_changed:
        action = "assignment_updated"
    else:
        action = "resolution_note_updated"

    try:
        db.execute(text("""
            UPDATE hros_support_requests
            SET status = :status, assigned_to = :assignee,
                resolution_note = :note, updated_at = now(),
                resolved_at = CASE
                    WHEN :status = 'resolved' THEN COALESCE(resolved_at, now())
                    WHEN :status IN ('open','in_progress','waiting_for_information') THEN NULL
                    ELSE resolved_at END
            WHERE id = :rid AND hospital_id = :hid
        """), {
            "status": status, "assignee": assignee, "note": note,
            "rid": request_id, "hid": principal.hospital_id,
        })
        db.execute(text("""
            INSERT INTO hros_support_request_audit_logs
                (id, support_request_id, hospital_id, changed_by, action,
                 old_status, new_status, old_assigned_to, new_assigned_to,
                 resolution_note_changed)
            VALUES (gen_random_uuid(), :rid, :hid, :uid, :action,
                    :old_status, :new_status, :old_assignee, :new_assignee, :note_changed)
        """), {
            "rid": request_id, "hid": principal.hospital_id,
            "uid": principal.user_id, "action": action,
            "old_status": old_status, "new_status": status,
            "old_assignee": old_assignee, "new_assignee": assignee,
            "note_changed": note_changed,
        })
        if row["requester_id"] and str(row["requester_id"]) != str(principal.user_id):
            create_notification(
                db,
                row["requester_id"],
                "support_update",
                f"HR updated your support request: {row['subject'][:80]}",
                f"Status: {status.replace('_', ' ').title()}"
                + (f" — {note[:180]}" if note else ""),
                entity_type="support",
                entity_id=request_id,
            )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"success": True, "message": "Support request updated"}


@router.get("/support/team")
def list_hospital_hr_team(
    db: Session = Depends(get_db), principal: Principal = Depends(require_hr)
):
    rows = db.execute(text("""
        SELECT up.user_id,
               COALESCE(NULLIF(btrim(c.full_name), ''), uc.email, up.role) AS full_name,
               up.role
        FROM user_profiles up
        LEFT JOIN candidates c ON c.user_id = up.user_id
        LEFT JOIN user_credentials uc ON uc.user_id = up.user_id
        WHERE up.hospital_id = :hid AND up.is_active = true
          AND up.role IN ('recruiter', 'hr_manager', 'admin')
        ORDER BY full_name
    """), {"hid": principal.hospital_id}).mappings().all()
    team = [dict(r) for r in rows]
    return {"success": True, "total": len(team), "team": team}


@router.get("/support/{request_id}/history")
def support_request_history(
    request_id: UUID, db: Session = Depends(get_db), principal: Principal = Depends(require_hr)
):
    _request_or_404(db, request_id, principal)
    rows = db.execute(text("""
        SELECT a.action, a.old_status, a.new_status,
               old_user.user_id AS old_assignee_id,
               COALESCE(NULLIF(btrim(old_candidate.full_name), ''), old_cred.email) AS old_assignee_name,
               new_user.user_id AS new_assignee_id,
               COALESCE(NULLIF(btrim(new_candidate.full_name), ''), new_cred.email) AS new_assignee_name,
               COALESCE(NULLIF(btrim(actor_candidate.full_name), ''), actor_cred.email, 'HR user') AS changed_by_name,
               actor.role AS changed_by_role,
               a.resolution_note_changed, a.changed_at
        FROM hros_support_request_audit_logs a
        LEFT JOIN user_profiles actor ON actor.user_id = a.changed_by
        LEFT JOIN candidates actor_candidate ON actor_candidate.user_id = actor.user_id
        LEFT JOIN user_credentials actor_cred ON actor_cred.user_id = actor.user_id
        LEFT JOIN user_profiles old_user ON old_user.user_id = a.old_assigned_to
        LEFT JOIN candidates old_candidate ON old_candidate.user_id = old_user.user_id
        LEFT JOIN user_credentials old_cred ON old_cred.user_id = old_user.user_id
        LEFT JOIN user_profiles new_user ON new_user.user_id = a.new_assigned_to
        LEFT JOIN candidates new_candidate ON new_candidate.user_id = new_user.user_id
        LEFT JOIN user_credentials new_cred ON new_cred.user_id = new_user.user_id
        WHERE a.support_request_id = :rid AND a.hospital_id = :hid
        ORDER BY a.changed_at DESC
    """), {"rid": request_id, "hid": principal.hospital_id}).mappings().all()
    return {"success": True, "history": [dict(r) for r in rows]}


@router.get("/support/notifications")
def list_support_notifications(
    db: Session = Depends(get_db), principal: Principal = Depends(require_hr)
):
    rows = db.execute(text("""
        SELECT id, support_request_id, notification_type, title, message,
               is_read, created_at
        FROM hros_support_notifications
        WHERE recipient_id = :uid AND hospital_id = :hid
        ORDER BY created_at DESC LIMIT 50
    """), {"uid": principal.user_id, "hid": principal.hospital_id}).mappings().all()
    unread = db.execute(text("""
        SELECT count(*) FROM hros_support_notifications
        WHERE recipient_id = :uid AND hospital_id = :hid AND is_read = false
    """), {"uid": principal.user_id, "hid": principal.hospital_id}).scalar_one()
    return {"success": True, "notifications": [dict(r) for r in rows], "unreadCount": int(unread or 0)}


@router.patch("/support/notifications")
def update_support_notifications(
    payload: dict, db: Session = Depends(get_db), principal: Principal = Depends(require_hr)
):
    if payload.get("markAllRead") is True:
        result = db.execute(text("""
            UPDATE hros_support_notifications SET is_read = true
            WHERE recipient_id = :uid AND hospital_id = :hid AND is_read = false
        """), {"uid": principal.user_id, "hid": principal.hospital_id})
        db.commit()
        return {"success": True, "updatedCount": result.rowcount or 0}
    try:
        notification_id = UUID(str(payload.get("notificationId", "")))
    except (ValueError, TypeError):
        raise HTTPException(422, "Invalid notification ID")
    result = db.execute(text("""
        UPDATE hros_support_notifications SET is_read = true
        WHERE id = :id AND recipient_id = :uid AND hospital_id = :hid
    """), {"id": notification_id, "uid": principal.user_id, "hid": principal.hospital_id})
    if result.rowcount == 0:
        raise HTTPException(404, "Notification not found")
    db.commit()
    return {"success": True, "updatedCount": result.rowcount}
