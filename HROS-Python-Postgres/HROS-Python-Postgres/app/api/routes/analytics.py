from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.orm import Session
from datetime import datetime, timezone

from app.core.db import get_db
from app.core.security import require_hr, Principal

router = APIRouter()


@router.get("/hr/dashboard-stats")
def dashboard_stats(
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    hid = principal.hospital_id

    openings = db.execute(text("""
        SELECT
            COUNT(*) AS total_openings,
            COUNT(*) FILTER (WHERE status = 'published') AS active_openings
        FROM jobs WHERE hospital_id = :hid
    """), {"hid": hid}).mappings().first()

    apps = db.execute(text("""
        SELECT
            COUNT(*) AS total_applications,
            COUNT(*) FILTER (WHERE a.applied_at >= date_trunc('month', now())) AS applications_this_month,
            COUNT(*) FILTER (WHERE a.status = 'under_review') AS under_review,
            COUNT(*) FILTER (WHERE a.status = 'shortlisted') AS shortlisted,
            COUNT(*) FILTER (WHERE a.status = 'interview_scheduled') AS interviews_scheduled,
            COUNT(*) FILTER (WHERE a.status = 'selected') AS selected,
            COUNT(*) FILTER (WHERE a.status = 'rejected') AS rejected
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        WHERE j.hospital_id = :hid
    """), {"hid": hid}).mappings().first()

    # Average time to hire (applied_at → selected)
    avg_hire = db.execute(text("""
        SELECT AVG(EXTRACT(EPOCH FROM (a.updated_at - a.applied_at)) / 86400)
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        WHERE j.hospital_id = :hid AND a.status = 'selected'
    """), {"hid": hid}).scalar()

    # Conversion rate: selected / total
    total = apps["total_applications"] or 0
    selected = apps["selected"] or 0
    conversion_rate = round((selected / total * 100), 2) if total > 0 else 0.0

    # Top 5 jobs by application count
    top_jobs = db.execute(text("""
        SELECT j.title,
               COUNT(a.id) AS applications,
               COUNT(a.id) FILTER (WHERE a.status = 'shortlisted') AS shortlisted
        FROM jobs j
        LEFT JOIN applications a ON a.job_id = j.id
        WHERE j.hospital_id = :hid
        GROUP BY j.id, j.title
        ORDER BY applications DESC
        LIMIT 5
    """), {"hid": hid}).mappings().all()

    return {
        "total_openings": openings["total_openings"],
        "active_openings": openings["active_openings"],
        "total_applications": apps["total_applications"],
        "applications_this_month": apps["applications_this_month"],
        "under_review": apps["under_review"],
        "shortlisted": apps["shortlisted"],
        "interviews_scheduled": apps["interviews_scheduled"],
        "selected": apps["selected"],
        "rejected": apps["rejected"],
        "avg_time_to_hire_days": round(float(avg_hire), 2) if avg_hire else None,
        "conversion_rate_pct": conversion_rate,
        "top_jobs": [dict(r) for r in top_jobs],
    }


@router.get("/hr/recruitment-funnel")
def recruitment_funnel(
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    rows = db.execute(text("""
        SELECT a.status, COUNT(*) AS count
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        WHERE j.hospital_id = :hid
        GROUP BY a.status
        ORDER BY count DESC
    """), {"hid": principal.hospital_id}).mappings().all()

    funnel = [dict(r) for r in rows]
    stages = [
        {
            "status": r["status"],
            "label": str(r["status"]).replace("_", " ").title(),
            "count": r["count"],
        }
        for r in funnel
    ]
    return {"funnel": funnel, "stages": stages}


@router.get("/hr/job-stats")
def job_stats(
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    rows = db.execute(text("""
        SELECT j.id, j.title, j.status,
               COUNT(a.id) AS total_applications,
               COUNT(a.id) FILTER (WHERE a.status = 'shortlisted') AS shortlisted,
               COUNT(a.id) FILTER (WHERE a.status = 'selected') AS selected,
               COUNT(a.id) FILTER (WHERE a.status = 'rejected') AS rejected
        FROM jobs j
        LEFT JOIN applications a ON a.job_id = j.id
        WHERE j.hospital_id = :hid
        GROUP BY j.id, j.title, j.status
        ORDER BY total_applications DESC
    """), {"hid": principal.hospital_id}).mappings().all()

    items = [{**dict(r), "applications": r["total_applications"]} for r in rows]
    return {"data": items, "jobs": items}


@router.get("/hr/activity-feed")
def activity_feed(
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    rows = db.execute(text("""
        SELECT id, actor_user_id, entity_type, entity_id, action,
               before_state, after_state, reason, created_at
        FROM recruitment_audit_logs
        WHERE hospital_id = :hid
        ORDER BY created_at DESC
        LIMIT :limit
    """), {"hid": principal.hospital_id, "limit": limit}).mappings().all()

    items = [dict(r) for r in rows]
    return {"data": items, "activities": items}
