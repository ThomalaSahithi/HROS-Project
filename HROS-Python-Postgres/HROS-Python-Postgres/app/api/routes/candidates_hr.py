from uuid import UUID
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import require_hr, Principal
from app.schemas.recruitment import CandidateProfileUpdate

router = APIRouter()


@router.get("/candidates")
def list_candidates(
    search: str | None = Query(None),
    status: str | None = Query(None),
    job_id: UUID | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    offset = (page - 1) * per_page
    filters = ["j.hospital_id = :hid"]
    params: dict = {"hid": principal.hospital_id, "per_page": per_page, "offset": offset}

    if search:
        filters.append("(c.full_name ILIKE :search OR c.email ILIKE :search)")
        params["search"] = f"%{search}%"
    if status:
        filters.append("a.status = :status")
        params["status"] = status
    if job_id:
        filters.append("a.job_id = :job_id")
        params["job_id"] = job_id

    where = " AND ".join(filters)

    rows = db.execute(text(f"""
        SELECT DISTINCT ON (c.id)
               c.id, c.full_name, c.email, c.phone,
               c.qualifications, c.experience_years,
               a.status AS latest_application_status,
               a.applied_at AS latest_applied_at,
               j.title AS latest_job_title,
               m.total_score AS latest_match_score,
               COALESCE((
                   SELECT json_agg(
                       json_build_object(
                           'id', a2.id,
                           'status', a2.status,
                           'applied_at', a2.applied_at,
                           'updated_at', a2.updated_at,
                           'job_id', j2.id,
                           'job_title', j2.title,
                           'department', j2.department
                       ) ORDER BY a2.applied_at DESC
                   )
                   FROM applications a2
                   JOIN jobs j2 ON j2.id = a2.job_id
                   WHERE a2.candidate_id = c.id
                     AND j2.hospital_id = :hid
               ), '[]'::json) AS applications
        FROM candidates c
        JOIN applications a ON a.candidate_id = c.id
        JOIN jobs j ON j.id = a.job_id
        LEFT JOIN LATERAL (
            SELECT total_score FROM candidate_job_matches
            WHERE application_id = a.id AND status = 'calculated'
            ORDER BY created_at DESC LIMIT 1
        ) m ON true
        WHERE {where}
        ORDER BY c.id, a.applied_at DESC
        LIMIT :per_page OFFSET :offset
    """), params).mappings().all()

    total = db.execute(text(f"""
        SELECT COUNT(DISTINCT c.id)
        FROM candidates c
        JOIN applications a ON a.candidate_id = c.id
        JOIN jobs j ON j.id = a.job_id
        WHERE {where}
    """), params).scalar_one()

    return {
        "data": [dict(r) for r in rows],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@router.get("/candidates/{candidate_id}")
def get_candidate(
    candidate_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    # Ensure candidate has applied to this hospital
    cand = db.execute(text("""
        SELECT DISTINCT c.id, c.full_name, c.email, c.phone, c.created_at
        FROM candidates c
        JOIN applications a ON a.candidate_id = c.id
        JOIN jobs j ON j.id = a.job_id
        WHERE c.id = :cid AND j.hospital_id = :hid
    """), {"cid": candidate_id, "hid": principal.hospital_id}).mappings().first()

    if not cand:
        raise HTTPException(404, "Candidate not found for this hospital")

    # All applications
    applications = db.execute(text("""
        SELECT a.id, a.job_id, a.status, a.applied_at,
               j.title AS job_title, m.total_score AS match_score
        FROM applications a
        JOIN jobs j ON j.id = a.job_id
        LEFT JOIN LATERAL (
            SELECT total_score FROM candidate_job_matches
            WHERE application_id = a.id AND status = 'calculated'
            ORDER BY created_at DESC LIMIT 1
        ) m ON true
        WHERE a.candidate_id = :cid AND j.hospital_id = :hid
        ORDER BY a.applied_at DESC
    """), {"cid": candidate_id, "hid": principal.hospital_id}).mappings().all()

    # Resume history scoped to the current hospital
    resume_history = db.execute(text("""
        SELECT cr.id, cr.application_id, cr.filename, cr.status,
               cr.size_bytes, cr.uploaded_at,
               rpr.extracted_json, rpr.warnings, rpr.processed_at
        FROM candidate_resumes cr
        JOIN applications a ON a.id = cr.application_id
        JOIN jobs j ON j.id = a.job_id
        LEFT JOIN LATERAL (
            SELECT extracted_json, warnings, processed_at
            FROM resume_parsing_results
            WHERE resume_id = cr.id
            ORDER BY processed_at DESC LIMIT 1
        ) rpr ON true
        WHERE cr.candidate_id = :cid
          AND cr.hospital_id = :hid
          AND j.hospital_id = :hid
        ORDER BY cr.uploaded_at DESC
    """), {
        "cid": candidate_id,
        "hid": principal.hospital_id
    }).mappings().all()

    # Preserve the existing latest-resume response for frontend compatibility
    resume_profile = resume_history[0] if resume_history else None

    # Interviews
    interviews = db.execute(text("""
        SELECT i.id, i.interview_round, i.scheduled_at, i.interview_mode,
               i.interview_status, i.duration_minutes, j.title AS job_title
        FROM hros_interviews i
        JOIN applications a ON a.id = i.application_id
        JOIN jobs j ON j.id = a.job_id
        WHERE a.candidate_id = :cid AND i.hospital_id = :hid
        ORDER BY i.scheduled_at DESC
    """), {"cid": candidate_id, "hid": principal.hospital_id}).mappings().all()

    # HR notes from audit log
    notes = db.execute(text("""
        SELECT id, action, after_state, reason, created_at
        FROM recruitment_audit_logs
        WHERE hospital_id = :hid
          AND entity_type = 'candidate'
          AND entity_id = :cid
        ORDER BY created_at DESC
    """), {"hid": principal.hospital_id, "cid": candidate_id}).mappings().all()

    # Consolidated candidate skills across all uploaded resumes
    skills = db.execute(text("""
        SELECT
            MIN(display_name) AS display_name,
            json_agg(evidence ORDER BY created_at) AS evidence,
            CASE
                WHEN bool_and(verification_status = 'verified')
                    THEN 'verified'
                WHEN bool_and(verification_status = 'rejected')
                    THEN 'rejected'
                ELSE 'unverified'
            END AS verification_status,
            (array_agg(verified_by ORDER BY verified_at DESC NULLS LAST))[1]
                AS verified_by,
            MAX(verified_at) AS verified_at,
            COUNT(*) AS source_count
        FROM candidate_skills
        WHERE candidate_id = :cid
        GROUP BY lower(trim(display_name))
        ORDER BY MIN(display_name)
    """), {"cid": candidate_id}).mappings().all()

    return {
        **dict(cand),
        "applications": [dict(r) for r in applications],
        "resume_profile": dict(resume_profile) if resume_profile else None,
        "resume_history": [dict(r) for r in resume_history],
        "interviews": [dict(r) for r in interviews],
        "hr_notes": [dict(r) for r in notes],
        "skills": [dict(r) for r in skills],
    }


@router.patch("/candidates/{candidate_id}")
def update_candidate(
    candidate_id: UUID,
    payload: CandidateProfileUpdate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    import json

    exists = db.execute(text("""
        SELECT 1 FROM candidates c
        JOIN applications a ON a.candidate_id = c.id
        JOIN jobs j ON j.id = a.job_id
        WHERE c.id = :cid AND j.hospital_id = :hid
        LIMIT 1
    """), {"cid": candidate_id, "hid": principal.hospital_id}).scalar()

    if not exists:
        raise HTTPException(404, "Candidate not found for this hospital")

    note = payload.notes.strip() if payload.notes else None

    decisions = [
        item.model_dump() for item in (payload.skill_decisions or [])
    ]

    for skill_name in (payload.verified_skills or []):
        decisions.append({
            "skill_name": skill_name,
            "status": "verified",
            "reason": "Verified by HR",
        })

    if not note and not payload.tags and not decisions:
        raise HTTPException(
            400, "Add a note, skill decision, or tag before saving."
        )

    matched_skills = []
    seen_skills = set()

    for decision in decisions:
        skill_name = decision["skill_name"].strip()
        skill_key = skill_name.casefold()

        if not skill_name:
            raise HTTPException(400, "Skill name cannot be empty.")

        if skill_key in seen_skills:
            raise HTTPException(400, f"Duplicate skill decision: {skill_name}")

        seen_skills.add(skill_key)

        skills = db.execute(text("""
            SELECT id, display_name
            FROM candidate_skills
            WHERE candidate_id = :cid
              AND lower(trim(display_name)) = lower(:skill_name)
            ORDER BY id
            FOR UPDATE
        """), {
            "cid": candidate_id,
            "skill_name": skill_name,
        }).mappings().all()

        if not skills:
            raise HTTPException(
                404,
                f"Extracted skill not found for this candidate: {skill_name}"
            )

        matched_skills.append((skills, decision))

    saved_decisions = []

    for skills, decision in matched_skills:
        status = decision["status"]
        reason = (decision.get("reason") or "").strip() or (
            "Verified by HR" if status == "verified" else "Rejected by HR"
        )

        updated = db.execute(text("""
            UPDATE candidate_skills
            SET verification_status = :status,
                verified_by = :uid,
                verified_at = now()
            WHERE candidate_id = :cid
              AND lower(trim(display_name)) = lower(:skill_name)
            RETURNING id, display_name, verification_status,
                      verified_by, verified_at
        """), {
            "status": status,
            "uid": principal.user_id,
            "cid": candidate_id,
            "skill_name": decision["skill_name"].strip(),
        }).mappings().all()

        if not updated:
            raise HTTPException(404, "Skill records could not be updated.")

        after_state = {
            "skill_name": updated[0]["display_name"],
            "verification_status": status,
            "skill_ids": [str(row["id"]) for row in updated],
            "affected_records": len(updated),
            "verified_by": str(principal.user_id),
            "verified_at": updated[0]["verified_at"].isoformat(),
            "reason": reason,
        }

        db.execute(text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type, entity_id,
                 action, after_state, reason)
            VALUES (
                gen_random_uuid(), :hid, :uid, 'candidate', :cid,
                :action, CAST(:state AS jsonb), :reason
            )
        """), {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "cid": candidate_id,
            "action": "skill_" + status,
            "state": json.dumps(after_state),
            "reason": reason,
        })

        saved_decisions.append(after_state)

    saved_note = None

    if note or payload.tags:
        after_state = {
            "notes": note,
            "tags": payload.tags,
        }

        saved = db.execute(text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type, entity_id,
                 action, after_state, reason)
            VALUES (
                gen_random_uuid(), :hid, :uid, 'candidate', :cid,
                'hr_update', CAST(:state AS jsonb), :reason
            )
            RETURNING id, action, after_state, reason, created_at
        """), {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "cid": candidate_id,
            "state": json.dumps(after_state),
            "reason": note or "HR profile update",
        }).mappings().one()

        saved_note = {
            "id": str(saved["id"]),
            "action": saved["action"],
            "after_state": saved["after_state"],
            "reason": saved["reason"],
            "created_at": saved["created_at"].isoformat(),
        }

    db.commit()

    return {
        "success": True,
        "candidate_id": str(candidate_id),
        "note": saved_note,
        "skill_decisions": saved_decisions,
    }