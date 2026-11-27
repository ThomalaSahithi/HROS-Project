
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, require_hr, Principal
from app.services.support_escalation import classify_support
from uuid import uuid4

router = APIRouter()


@router.get("/jobs/published")
def published_jobs(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    if principal.is_hr and principal.hospital_id:
        rows = db.execute(
            text("""
                SELECT id, title, department, description, qualifications,
                       experience_required, employment_type,
                       application_deadline, hospital_id
                FROM jobs
                WHERE status = 'published'
                  AND hospital_id = :hid
                ORDER BY created_at DESC
                LIMIT 50
            """),
            {"hid": principal.hospital_id},
        ).mappings().all()
    else:
        rows = db.execute(
            text("""
                SELECT id, title, department, description, qualifications,
                       experience_required, employment_type,
                       application_deadline, hospital_id
                FROM jobs
                WHERE status = 'published'
                ORDER BY created_at DESC
                LIMIT 50
            """)
        ).mappings().all()

    return {"jobs": [dict(row) for row in rows]}


# NOTE: Chat endpoints have been migrated to app/api/routes/chatbot.py
# The routes below are kept as lightweight shims for backward compatibility.


@router.get("/hr/summary")
def hr_summary(
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    totals = db.execute(
        text("""
            SELECT
                count(a.id) AS total_applications,
                count(a.id) FILTER (
                    WHERE a.status = 'submitted'
                ) AS submitted,
                count(a.id) FILTER (
                    WHERE a.status = 'under_review'
                ) AS under_review,
                count(a.id) FILTER (
                    WHERE a.status IN ('submitted', 'under_review')
                ) AS pending_review,
                count(a.id) FILTER (
                    WHERE a.status = 'shortlisted'
                ) AS shortlisted,
                count(a.id) FILTER (
                    WHERE a.status = 'interview_scheduled'
                ) AS interview_scheduled,
                count(a.id) FILTER (
                    WHERE a.status = 'selected'
                ) AS selected,
                count(a.id) FILTER (
                    WHERE a.status = 'rejected'
                ) AS rejected,
                count(a.id) FILTER (
                    WHERE a.status = 'withdrawn'
                ) AS withdrawn
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            WHERE j.hospital_id = :hid
        """),
        {"hid": principal.hospital_id},
    ).mappings().one()

    by_job = db.execute(
        text("""
            SELECT
                j.id AS job_id,
                j.title AS job_title,
                j.department,
                count(a.id) AS total_applications,
                count(a.id) FILTER (
                    WHERE a.status IN ('submitted', 'under_review')
                ) AS pending_review,
                count(a.id) FILTER (
                    WHERE a.status = 'shortlisted'
                ) AS shortlisted,
                count(a.id) FILTER (
                    WHERE a.status = 'selected'
                ) AS selected,
                count(a.id) FILTER (
                    WHERE a.status = 'rejected'
                ) AS rejected
            FROM jobs j
            LEFT JOIN applications a ON a.job_id = j.id
            WHERE j.hospital_id = :hid
            GROUP BY j.id
            ORDER BY j.title
        """),
        {"hid": principal.hospital_id},
    ).mappings().all()

    return {
        **dict(totals),
        "by_job": [dict(row) for row in by_job],
    }


@router.post("/support/escalate")
def support_escalate(
    payload: dict,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    category = str(payload.get("category", "other"))
    subject = str(payload.get("subject", "")).strip()
    description = str(payload.get("description", "")).strip()
    priority = str(payload.get("priority", "normal"))

    allowed_categories = {
        "technical_issue",
        "chatbot_issue",
        "job_management",
        "applicant_management",
        "access_permissions",
        "other",
    }

    if category not in allowed_categories:
        raise HTTPException(422, "Invalid support category")

    if len(subject) < 5 or len(subject) > 150:
        raise HTTPException(422, "Invalid support request subject")

    if len(description) < 10 or len(description) > 5000:
        raise HTTPException(422, "Invalid support request description")

    if priority not in {"low", "normal", "high", "urgent"}:
        raise HTTPException(422, "Invalid priority")

    escalation = classify_support(category, subject, description)
    request_id = uuid4()

    try:
        db.execute(
            text("""
                INSERT INTO hros_support_requests (
                    id,
                    hospital_id,
                    requester_id,
                    requester_role,
                    category,
                    subject,
                    description,
                    priority,
                    status
                )
                VALUES (
                    :id,
                    :hid,
                    :uid,
                    :role,
                    :cat,
                    :sub,
                    :description,
                    :priority,
                    'open'
                )
            """),
            {
                "id": request_id,
                "hid": principal.hospital_id,
                "uid": principal.user_id,
                "role": principal.role,
                "cat": category,
                "sub": subject,
                "description": description,
                "priority": priority,
            },
        )

        db.commit()

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to save support request",
        )

    return {
        "support_request_id": str(request_id),
        "event": "support_request.created",
        "status": "open",
        "escalation": escalation,
    }

@router.get("/faqs")
def list_faqs(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    rows = db.execute(
        text("""
            SELECT id, question, answer, category, hospital_id, created_at
            FROM recruitment_faqs
            WHERE is_active = true
              AND (
                  hospital_id IS NULL
                  OR hospital_id = :hid
              )
            ORDER BY category NULLS LAST, created_at DESC
        """),
        {"hid": principal.hospital_id},
    ).mappings().all()

    return {
        "success": True,
        "faqs": [dict(row) for row in rows],
        "total": len(rows),
    }
