"""
HROS In-App Notification Service.
Creates, reads, and marks notifications in the notifications table.
"""

from __future__ import annotations

import logging
from uuid import uuid4
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

NOTIFICATION_TYPES = {
    "interview_scheduled",
    "interview_reminder",
    "interview_cancelled",
    "application_update",
    "screening_invite",
    "offer_received",
    "hr_decision",
    "resume_parsed",
    "general",
}


def create_notification(
    db: Session,
    user_id: Any,
    notification_type: str,
    title: str,
    body: str | None = None,
    entity_type: str | None = None,
    entity_id: Any = None,
) -> str | None:
    """Insert a notification record. Returns notification id or None on failure."""
    if notification_type not in NOTIFICATION_TYPES:
        notification_type = "general"
    try:
        nid = uuid4()
        db.execute(
            text("""
                INSERT INTO notifications
                    (id, user_id, notification_type, title, body, entity_type, entity_id)
                VALUES
                    (:id, :uid, :type, :title, :body, :etype, :eid)
            """),
            {
                "id": nid,
                "uid": str(user_id),
                "type": notification_type,
                "title": title,
                "body": body,
                "etype": entity_type,
                "eid": str(entity_id) if entity_id else None,
            },
        )
        return str(nid)
    except Exception as exc:
        logger.warning("create_notification failed (non-fatal): %s", exc)
        return None


def get_unread_count(db: Session, user_id: Any) -> int:
    """Return count of unread notifications for user."""
    try:
        count = db.execute(
            text("SELECT count(*) FROM notifications WHERE user_id = :uid AND is_read = false"),
            {"uid": str(user_id)},
        ).scalar()
        return int(count or 0)
    except Exception:
        return 0


def notify_interview_scheduled(db: Session, candidate_user_id: Any, interview_id: Any, job_title: str) -> None:
    create_notification(
        db, candidate_user_id,
        "interview_scheduled",
        f"Interview scheduled for {job_title}",
        "Your interview has been scheduled. Check the interviews section for details.",
        entity_type="interview", entity_id=interview_id,
    )


def notify_application_update(db: Session, candidate_user_id: Any, application_id: Any, status: str) -> None:
    labels = {
        "shortlisted": "You have been shortlisted!",
        "selected": "Congratulations! You have been selected.",
        "rejected": "Application status updated",
        "interview_scheduled": "Interview scheduled",
    }
    create_notification(
        db, candidate_user_id,
        "application_update",
        labels.get(status, "Your application status has been updated"),
        f"Status: {status.replace('_', ' ').title()}",
        entity_type="application", entity_id=application_id,
    )


def notify_screening_invite(db: Session, candidate_user_id: Any, screening_id: Any, job_title: str) -> None:
    create_notification(
        db, candidate_user_id,
        "screening_invite",
        f"Screening questionnaire for {job_title}",
        "You have been invited to complete a screening questionnaire.",
        entity_type="screening", entity_id=screening_id,
    )


def notify_offer_received(db: Session, candidate_user_id: Any, offer_id: Any, job_title: str) -> None:
    create_notification(
        db, candidate_user_id,
        "offer_received",
        f"Job offer received for {job_title}",
        "You have received a job offer. Please review it in your applications.",
        entity_type="offer", entity_id=offer_id,
    )
