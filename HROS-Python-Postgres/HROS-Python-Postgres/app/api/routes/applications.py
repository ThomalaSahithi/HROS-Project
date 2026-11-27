from uuid import UUID
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, require_hr, Principal
from app.api.deps import assert_application_access
from app.schemas.recruitment import ApplicationStatusUpdate
from app.services.notifications import notify_application_update, notify_hospital_hr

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
               c.id AS candidate_id, c.full_name AS candidate_name,
               c.email AS candidate_email, c.phone AS candidate_phone,
               c.qualifications, c.experience_years
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE a.id = :id
    """), {"id": application_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Application not found")

    resume = db.execute(text("""
        SELECT r.id, r.filename, r.status, r.uploaded_at, r.size_bytes,
               r.mime_type, r.sha256 AS sha256_hash,
               p.parser_version, p.warnings, p.extracted_json, p.processed_at
        FROM candidate_resumes r
        LEFT JOIN LATERAL (
            SELECT parser_version, warnings, extracted_json, processed_at
            FROM resume_parsing_results
            WHERE resume_id = r.id
            ORDER BY processed_at DESC
            LIMIT 1
        ) p ON true
        WHERE r.application_id = :aid
        ORDER BY r.uploaded_at DESC LIMIT 1
    """), {"aid": application_id}).mappings().first()

    resume_dict = dict(resume) if resume else None
    extracted_json = resume_dict.get("extracted_json") if resume_dict else None
    field_provenance = (
        extracted_json.get("field_provenance", {})
        if isinstance(extracted_json, dict)
        else {}
    )

    match = db.execute(text("""
        SELECT m.id, m.requirement_version_id, m.algorithm_version,
               m.total_score, m.component_scores, m.gaps, m.warnings,
               m.status, m.created_at AS calculated_at,
               rv.version_no AS requirement_version_number
        FROM candidate_job_matches m
        LEFT JOIN job_requirement_versions rv ON rv.id = m.requirement_version_id
        WHERE m.application_id = :aid
        ORDER BY m.created_at DESC LIMIT 1
    """), {"aid": application_id}).mappings().first()

    match_dict = None
    if match:
        match_dict = dict(match)
        match_dict["stale"] = match_dict.get("status") == "stale"

    approved_req = db.execute(text("""
        SELECT id, version_no, approved_by, approved_at
        FROM job_requirement_versions
        WHERE vacancy_id = :vid AND status = 'approved'
        ORDER BY version_no DESC LIMIT 1
    """), {"vid": row["job_id"]}).mappings().first()

    screening = db.execute(text("""
        SELECT s.id, s.status, s.invited_at, s.submitted_at, s.evaluated_at,
               s.answers, s.evaluation, t.questions
        FROM candidate_screenings s
        LEFT JOIN screening_templates t ON t.id = s.template_id
        WHERE s.application_id = :aid
        ORDER BY s.invited_at DESC NULLS LAST LIMIT 1
    """), {"aid": application_id}).mappings().first()

    screening_dict = dict(screening) if screening else None
    if screening_dict and not principal.is_hr:
        screening_dict["evaluation"] = None
        screening_dict["evaluated_at"] = None

    interview = db.execute(text("""
        SELECT id, interview_round, scheduled_at, duration_minutes,
               interview_mode, meeting_link, location, candidate_message,
               interview_status, updated_at
        FROM hros_interviews
        WHERE application_id = :aid
        ORDER BY scheduled_at DESC LIMIT 1
    """), {"aid": application_id}).mappings().first()

    interview_reminders = []
    interview_feedback = None
    if interview:
        rem_rows = db.execute(text("""
            SELECT id, reminder_type, scheduled_at, status, sent_at
            FROM interview_reminders
            WHERE interview_id = :iid
            ORDER BY scheduled_at ASC
        """), {"iid": interview["id"]}).mappings().all()
        interview_reminders = [dict(r) for r in rem_rows]

        if principal.is_hr:
            fb_row = db.execute(text("""
                SELECT id, overall_rating, technical_score, communication_score,
                       culture_fit_score, strengths, concerns, recommendation,
                       detailed_notes, submitted_at
                FROM interview_feedback
                WHERE interview_id = :iid
                ORDER BY submitted_at DESC NULLS LAST LIMIT 1
            """), {"iid": interview["id"]}).mappings().first()
            interview_feedback = dict(fb_row) if fb_row else None

    audit_logs = []
    human_decision = None
    if principal.is_hr:
        log_rows = db.execute(text("""
            SELECT id, entity_type, action, before_state, after_state, reason, created_at, actor_user_id
            FROM recruitment_audit_logs
            WHERE hospital_id = :hid
              AND (
                  (entity_type = 'application' AND entity_id = :aid)
                  OR (entity_type = 'interview' AND entity_id = :iid)
                  OR (entity_type = 'screening' AND entity_id = :sid)
              )
            ORDER BY created_at DESC
            LIMIT 30
        """), {
            "hid": row["hospital_id"],
            "aid": application_id,
            "iid": interview["id"] if interview else application_id,
            "sid": screening["id"] if screening else application_id,
        }).mappings().all()
        audit_logs = [dict(r) for r in log_rows]
        decision_log = next((l for l in audit_logs if l["action"] == "hr_decision"), None)
        if decision_log:
            after_s = decision_log.get("after_state") or {}
            human_decision = {
                "decision": after_s.get("decision") if isinstance(after_s, dict) else None,
                "reason": decision_log.get("reason"),
                "recorded_by": str(decision_log.get("actor_user_id")) if decision_log.get("actor_user_id") else None,
                "recorded_at": decision_log.get("created_at"),
            }

    return {
        **dict(row),
        "resume": resume_dict,
        "field_provenance": field_provenance if principal.is_hr else {},
        "requirement_status": {
            "has_approved_version": bool(approved_req),
            "approved_version_number": approved_req["version_no"] if approved_req else None,
        },
        "match_score": match_dict if principal.is_hr else None,
        "screening": screening_dict,
        "interview": dict(interview) if interview else None,
        "interview_reminders": interview_reminders,
        "interview_feedback": interview_feedback,
        "human_decision": human_decision,
        "audit_logs": audit_logs,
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

    cand_user_id = db.execute(text("""
        SELECT c.user_id
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        WHERE a.id = :aid
    """), {"aid": application_id}).scalar()
    if cand_user_id:
        notify_application_update(db, cand_user_id, application_id, payload.status)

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
            SELECT id, title, hospital_id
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

    notify_hospital_hr(
        db,
        job["hospital_id"],
        "new_application",
        f"New application: {candidate['full_name']} for {job['title']}",
        f"{candidate['full_name']} applied for {job['title']}. Review their profile and resume in Applications.",
        entity_type="application",
        entity_id=application["id"],
    )

    db.commit()

    return {
        "success": True,
        "message": "Your application was submitted successfully.",
        "application": dict(application),
    }
