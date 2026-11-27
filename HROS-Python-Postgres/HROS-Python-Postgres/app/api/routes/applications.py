from uuid import UUID
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, require_hr, Principal
from app.api.deps import assert_application_access
from app.schemas.recruitment import ApplicationStatusUpdate

router = APIRouter()


@router.get("/applications")
def list_applications(
    status: str | None = Query(None),
    job_id: UUID | None = Query(None),
    search: str | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    offset = (page - 1) * per_page
    filters = []
    params: dict = {"per_page": per_page, "offset": offset}

    if principal.is_hr:
        filters.append("j.hospital_id = :hid")
        params["hid"] = principal.hospital_id
    else:
        filters.append("c.user_id = :uid")
        params["uid"] = principal.user_id

    if status:
        filters.append("a.status = :status")
        params["status"] = status
    if job_id:
        filters.append("a.job_id = :job_id")
        params["job_id"] = job_id
    if search and principal.is_hr:
        filters.append("(c.full_name ILIKE :search OR j.title ILIKE :search)")
        params["search"] = f"%{search}%"

    where = " AND ".join(filters) if filters else "TRUE"

    rows = db.execute(text(f"""
        SELECT a.id, a.job_id, a.status, a.applied_at, a.updated_at,
               j.title AS job_title, j.department,
               c.id AS candidate_id, c.full_name AS candidate_name,
               c.email AS candidate_email, c.qualifications, c.experience_years,
               m.total_score AS match_score,
               s.id AS screening_id, s.status AS screening_status,
               s.invited_at AS screening_invited_at,
               s.submitted_at AS screening_submitted_at
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        LEFT JOIN LATERAL (
            SELECT total_score FROM candidate_job_matches
            WHERE application_id = a.id AND status = 'calculated'
            ORDER BY created_at DESC LIMIT 1
        ) m ON true
        LEFT JOIN LATERAL (
            SELECT id, status, invited_at, submitted_at
            FROM candidate_screenings
            WHERE application_id = a.id
            ORDER BY invited_at DESC
            LIMIT 1
        ) s ON true
        WHERE {where}
        ORDER BY a.applied_at DESC
        LIMIT :per_page OFFSET :offset
    """), params).mappings().all()

    total = db.execute(text(f"""
        SELECT COUNT(*)
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE {where}
    """), params).scalar_one()

    return {
        "data": [dict(r) for r in rows],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@router.get("/applications/{application_id}")
def get_application(
    application_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    assert_application_access(db, application_id, principal)

    row = db.execute(text("""
        SELECT a.id, a.job_id, a.status, a.applied_at, a.updated_at,
               j.title AS job_title, j.department, j.hospital_id,
               c.id AS candidate_id, c.full_name AS candidate_name, c.email AS candidate_email
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE a.id = :id
    """), {"id": application_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Application not found")

    # Latest resume status
    resume = db.execute(text("""
        SELECT id, filename, status, uploaded_at
        FROM candidate_resumes
        WHERE application_id = :aid
        ORDER BY uploaded_at DESC LIMIT 1
    """), {"aid": application_id}).mappings().first()

    # Match score
    match = db.execute(text("""
        SELECT total_score, component_scores, gaps, warnings
        FROM candidate_job_matches
        WHERE application_id = :aid AND status = 'calculated'
        ORDER BY created_at DESC LIMIT 1
    """), {"aid": application_id}).mappings().first()

    # Screening status
    screening = db.execute(text("""
        SELECT id, status, submitted_at, evaluation
        FROM candidate_screenings
        WHERE application_id = :aid
        ORDER BY submitted_at DESC NULLS LAST LIMIT 1
    """), {"aid": application_id}).mappings().first()

    # Upcoming interview
    interview = db.execute(text("""
        SELECT id, interview_round, scheduled_at, duration_minutes,
               interview_mode, meeting_link, location, interview_status
        FROM hros_interviews
        WHERE application_id = :aid
        ORDER BY scheduled_at DESC LIMIT 1
    """), {"aid": application_id}).mappings().first()

    return {
        **dict(row),
        "resume": dict(resume) if resume else None,
        "match_score": dict(match) if match else None,
        "screening": dict(screening) if screening else None,
        "interview": dict(interview) if interview else None,
    }


@router.patch("/applications/{application_id}")
def update_application_status(
    application_id: UUID,
    payload: ApplicationStatusUpdate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    app = assert_application_access(db, application_id, principal, allow_candidate=False)

    row = db.execute(text("""
        UPDATE applications SET status = :status, updated_at = now()
        WHERE id = :id
        RETURNING id, status, updated_at
    """), {"status": payload.status, "id": application_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Application not found")

    # Audit log
    db.execute(text("""
        INSERT INTO recruitment_audit_logs
            (id, hospital_id, actor_user_id, entity_type, entity_id, action, after_state, reason)
        VALUES (gen_random_uuid(), :hid, :uid, 'application', :aid, 'status_update',
                CAST(:state AS jsonb), :reason)
    """), {
        "hid": principal.hospital_id,
        "uid": principal.user_id,
        "aid": application_id,
        "state": f'{{"status": "{payload.status}"}}',
        "reason": payload.reason or "",
    })

    db.commit()
    return dict(row)


@router.get("/applications/{application_id}/timeline")
def application_timeline(
    application_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    assert_application_access(db, application_id, principal)

    rows = db.execute(text("""
        SELECT id, action, before_state, after_state, reason, created_at, actor_user_id
        FROM recruitment_audit_logs
        WHERE entity_type = 'application' AND entity_id = :aid
        ORDER BY created_at ASC
    """), {"aid": application_id}).mappings().all()

    return {"application_id": str(application_id), "timeline": [dict(r) for r in rows]}

@router.post("/applications", status_code=201)
def create_application(
    payload: dict,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    if principal.role != "candidate":
        raise HTTPException(status_code=403, detail="Only candidates can submit applications.")

    raw_job_id = payload.get("jobId") or payload.get("job_id")

    try:
        job_id = UUID(str(raw_job_id))
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="A valid job ID is required.")

    job = db.execute(
        text("""
            SELECT id
            FROM jobs
            WHERE id = :job_id AND status = 'published'
        """),
        {"job_id": job_id},
    ).mappings().first()

    if not job:
        raise HTTPException(status_code=404, detail="This vacancy is unavailable or no longer published.")

    email = db.execute(
        text("SELECT email FROM user_credentials WHERE user_id = :uid"),
        {"uid": principal.user_id},
    ).scalar()

    candidate = db.execute(
        text("""
            SELECT id, full_name, phone, qualifications
            FROM candidates
            WHERE user_id = :uid
        """),
        {"uid": principal.user_id},
    ).mappings().first()

    if not email or not str(email).strip() or "@" not in str(email):
        raise HTTPException(
            status_code=400,
            detail="A valid email address is required. Please check your account details.",
        )

    if not candidate:
        raise HTTPException(
            status_code=400,
            detail="Please complete and save your candidate profile before applying.",
        )

    if not candidate["full_name"] or not str(candidate["full_name"]).strip():
        raise HTTPException(
            status_code=400,
            detail="Full name is required. Please complete your profile before applying.",
        )

    if not candidate["phone"] or not str(candidate["phone"]).strip():
        raise HTTPException(
            status_code=400,
            detail="Phone number is required. Please complete your profile before applying.",
        )

    if not candidate["qualifications"] or not str(candidate["qualifications"]).strip():
        raise HTTPException(
            status_code=400,
            detail="Qualifications are required. Please complete your profile before applying.",
        )

    candidate_id = candidate["id"]

    application = db.execute(
        text("""
            INSERT INTO applications (job_id, candidate_id)
            VALUES (:job_id, :candidate_id)
            ON CONFLICT (job_id, candidate_id) DO NOTHING
            RETURNING id, job_id, candidate_id, status, applied_at
        """),
        {"job_id": job_id, "candidate_id": candidate_id},
    ).mappings().first()

    if not application:
        db.rollback()
        raise HTTPException(status_code=409, detail="You have already applied for this vacancy.")

    db.commit()

    return {
        "success": True,
        "message": "Your application was submitted successfully.",
        "application": dict(application),
    }
