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


def _resolve_user_labels(db: Session, user_ids: set[str]) -> dict[str, tuple[str, str]]:
    """Return {user_id_str: (display_name, role)} for a set of UUID strings."""
    valid_ids: list[UUID] = []
    for raw in user_ids:
        if not raw:
            continue
        try:
            valid_ids.append(UUID(str(raw)))
        except (ValueError, TypeError):
            continue
    if not valid_ids:
        return {}
    rows = db.execute(
        text("""
            SELECT up.user_id,
                   up.role,
                   COALESCE(
                       NULLIF(btrim(hp.full_name), ''),
                       NULLIF(btrim(c.full_name), ''),
                       uc.email,
                       CASE WHEN up.role IN ('hr_manager', 'recruiter', 'admin') THEN 'HR Manager' ELSE 'Candidate' END
                   ) AS display_name
            FROM user_profiles up
            LEFT JOIN hr_profiles hp ON hp.user_id = up.user_id
            LEFT JOIN candidates c ON c.user_id = up.user_id
            LEFT JOIN user_credentials uc ON uc.user_id = up.user_id
            WHERE up.user_id = ANY(:uids)
        """),
        {"uids": valid_ids},
    ).mappings().all()
    return {
        str(r["user_id"]): (r["display_name"] or "HR User", r["role"] or "hr")
        for r in rows
    }


def _normalize_skill_list(raw_skills) -> list[str]:
    if not raw_skills:
        return []
    if isinstance(raw_skills, str):
        return [s.strip() for s in raw_skills.split(",") if s.strip()]
    if isinstance(raw_skills, list):
        out: list[str] = []
        for item in raw_skills:
            if isinstance(item, str) and item.strip():
                out.append(item.strip())
            elif isinstance(item, dict):
                label = item.get("display_name") or item.get("name") or item.get("skill")
                if label and str(label).strip():
                    out.append(str(label).strip())
        return out
    return []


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
               p.parser_version, p.extraction_method, p.warnings, p.extracted_json, p.processed_at
        FROM candidate_resumes r
        LEFT JOIN LATERAL (
            SELECT parser_version, extraction_method, warnings, extracted_json, processed_at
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
    if isinstance(extracted_json, str):
        try:
            import json as _json
            extracted_json = _json.loads(extracted_json)
        except (TypeError, ValueError):
            extracted_json = None
    if resume_dict:
        # If parsing result exists, surface parsed status instead of stale queued/processing status
        if (resume_dict.get("processed_at") or (isinstance(extracted_json, dict) and extracted_json)) and (
            resume_dict.get("status") in {"queued", "processing", "uploaded", None, ""}
        ):
            resume_dict["status"] = "parsed"
        if not resume_dict.get("extraction_method") and isinstance(extracted_json, dict):
            resume_dict["extraction_method"] = extracted_json.get("extraction_method")

    skill_rows = db.execute(text("""
        SELECT display_name, verification_status
        FROM candidate_skills
        WHERE candidate_id = :cid AND verification_status <> 'rejected'
        ORDER BY created_at ASC
    """), {"cid": row["candidate_id"]}).mappings().all()

    profile_obj = {}
    saved_prov = {}
    if isinstance(extracted_json, dict):
        if isinstance(extracted_json.get("profile"), dict):
            profile_obj = extracted_json["profile"]
        else:
            profile_obj = extracted_json
        if isinstance(extracted_json.get("field_provenance"), dict):
            saved_prov = extracted_json["field_provenance"]

    # Collect any UUIDs referenced across provenance, approved_by, audit logs, screening override
    ids_to_resolve: set[str] = set()
    for pval in saved_prov.values():
        if isinstance(pval, dict) and pval.get("verified_by"):
            ids_to_resolve.add(str(pval["verified_by"]))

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
        SELECT rv.id, rv.version_no, rv.approved_by, rv.approved_at,
               COALESCE(
                   NULLIF(btrim(hp.full_name), ''),
                   NULLIF(btrim(ac.full_name), ''),
                   uc.email,
                   'HR Manager'
               ) AS approved_by_name
        FROM job_requirement_versions rv
        LEFT JOIN hr_profiles hp ON hp.user_id = rv.approved_by
        LEFT JOIN candidates ac ON ac.user_id = rv.approved_by
        LEFT JOIN user_credentials uc ON uc.user_id = rv.approved_by
        WHERE rv.vacancy_id = :vid AND rv.status = 'approved'
        ORDER BY rv.version_no DESC LIMIT 1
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
    if screening_dict:
        if not principal.is_hr:
            screening_dict["evaluation"] = None
            screening_dict["evaluated_at"] = None
            screening_dict["hr_override"] = None
        else:
            eval_obj = screening_dict.get("evaluation")
            if isinstance(eval_obj, dict) and isinstance(eval_obj.get("hr_override"), dict):
                ov = dict(eval_obj["hr_override"])
                if ov.get("overridden_by"):
                    ids_to_resolve.add(str(ov["overridden_by"]))
                screening_dict["hr_override"] = ov
            else:
                screening_dict["hr_override"] = None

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
            SELECT id, reminder_type, scheduled_at, scheduled_at AS scheduled_for, status, sent_at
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

    interview_slots = []
    try:
        slot_rows = db.execute(text("""
            SELECT id, interview_round, scheduled_at, duration_minutes,
                   timezone, interview_mode, status
            FROM interview_proposed_slots
            WHERE application_id = :aid
            ORDER BY scheduled_at ASC
        """), {"aid": application_id}).mappings().all()
        interview_slots = [dict(r) for r in slot_rows]
    except Exception:
        interview_slots = []

    audit_logs = []
    human_decision = None
    if principal.is_hr:
        log_rows = db.execute(text("""
            SELECT l.id, l.entity_type, l.action, l.before_state, l.after_state,
                   l.reason, l.created_at, l.actor_user_id,
                   COALESCE(
                       NULLIF(btrim(hp.full_name), ''),
                       NULLIF(btrim(ac.full_name), ''),
                       uc.email,
                       CASE WHEN up.role IN ('hr_manager', 'recruiter', 'admin') THEN 'HR Manager' ELSE 'Candidate' END
                   ) AS actor_name,
                   COALESCE(up.role, 'hr') AS actor_role
            FROM recruitment_audit_logs l
            LEFT JOIN user_profiles up ON up.user_id = l.actor_user_id
            LEFT JOIN hr_profiles hp ON hp.user_id = l.actor_user_id
            LEFT JOIN candidates ac ON ac.user_id = l.actor_user_id
            LEFT JOIN user_credentials uc ON uc.user_id = l.actor_user_id
            WHERE l.hospital_id = :hid
              AND (
                  (l.entity_type = 'application' AND l.entity_id = :aid)
                  OR (l.entity_type = 'interview' AND l.entity_id = :iid)
                  OR (l.entity_type = 'screening' AND l.entity_id = :sid)
              )
            ORDER BY l.created_at DESC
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
            decided_by_label = decision_log.get("actor_name") or "HR Manager"
            human_decision = {
                "decision": after_s.get("decision") if isinstance(after_s, dict) else None,
                "reason": decision_log.get("reason") or "",
                "decided_by": decided_by_label,
                "decided_at": decision_log.get("created_at"),
                "recorded_by": decided_by_label,
                "recorded_at": decision_log.get("created_at"),
            }

    # Resolve any remaining UUID labels for provenance / screening override
    user_label_map = _resolve_user_labels(db, ids_to_resolve) if principal.is_hr else {}

    if screening_dict and isinstance(screening_dict.get("hr_override"), dict):
        ov_by = str(screening_dict["hr_override"].get("overridden_by") or "")
        if ov_by in user_label_map:
            screening_dict["hr_override"]["overridden_by"] = user_label_map[ov_by][0]
            if isinstance(screening_dict.get("evaluation"), dict) and isinstance(
                screening_dict["evaluation"].get("hr_override"), dict
            ):
                screening_dict["evaluation"] = {
                    **screening_dict["evaluation"],
                    "hr_override": {
                        **screening_dict["evaluation"]["hr_override"],
                        "overridden_by": user_label_map[ov_by][0],
                    },
                }

    # Build complete field_provenance combining extracted resume profile, candidate table, and HR verification records
    field_provenance: dict[str, dict] = {}
    if principal.is_hr:
        extracted_qual = profile_obj.get("qualifications") or profile_obj.get("education")
        extracted_exp = profile_obj.get("experience_years")
        if extracted_exp is None:
            extracted_exp = profile_obj.get("total_experience_years")
        extracted_skills = _normalize_skill_list(profile_obj.get("skills"))
        if not extracted_skills and skill_rows:
            extracted_skills = [s["display_name"] for s in skill_rows if s.get("display_name")]
        extracted_certs = _normalize_skill_list(profile_obj.get("certifications"))
        if not extracted_certs and profile_obj.get("certifications_text"):
            extracted_certs = [str(profile_obj["certifications_text"]).strip()]

        defaults = {
            "qualifications": {
                "value": extracted_qual if extracted_qual else row["qualifications"],
                "source": "ai_extracted" if extracted_qual else "candidate_declared",
                "original_extracted": extracted_qual if extracted_qual else None,
            },
            "experience_years": {
                "value": extracted_exp if extracted_exp is not None else (
                    float(row["experience_years"]) if row["experience_years"] is not None else None
                ),
                "source": "ai_extracted" if extracted_exp is not None else "candidate_declared",
                "original_extracted": extracted_exp if extracted_exp is not None else None,
            },
            "skills": {
                "value": extracted_skills if extracted_skills else None,
                "source": "ai_extracted" if extracted_skills else "candidate_declared",
                "original_extracted": extracted_skills if extracted_skills else None,
            },
            "certifications": {
                "value": extracted_certs if extracted_certs else None,
                "source": "ai_extracted" if extracted_certs else "candidate_declared",
                "original_extracted": extracted_certs if extracted_certs else None,
            },
        }

        for fkey, base_item in defaults.items():
            saved = saved_prov.get(fkey)
            if isinstance(saved, dict):
                raw_val = saved["value"] if "value" in saved else saved.get("current_value", base_item["value"])
                orig_val = saved.get("original_extracted", saved.get("original_value", base_item["original_extracted"]))
                v_by = saved.get("verified_by")
                if v_by and str(v_by) in user_label_map:
                    v_by = user_label_map[str(v_by)][0]
                field_provenance[fkey] = {
                    "value": raw_val,
                    "source": saved.get("source") or base_item["source"],
                    "original_extracted": orig_val,
                    "verified_by": v_by,
                    "verified_at": saved.get("verified_at"),
                    "notes": saved.get("notes") or saved.get("reason"),
                }
            else:
                field_provenance[fkey] = base_item

    # Compute requirement_status in the exact shape expected by MatchActionBar + legacy keys
    approved_version_obj = (
        {
            "id": str(approved_req["id"]),
            "version_number": approved_req["version_no"],
            "approved_by": approved_req["approved_by_name"],
            "approved_at": approved_req["approved_at"],
        }
        if approved_req
        else None
    )
    matched_version_id = (
        str(match_dict["requirement_version_id"])
        if (match_dict and match_dict.get("requirement_version_id"))
        else None
    )
    match_stale = bool(
        match_dict
        and (
            match_dict.get("stale")
            or (approved_req and matched_version_id != str(approved_req["id"]))
        )
    )
    if match_dict:
        match_dict["stale"] = match_stale

    # Build provisional advisory recommendation from current match & screening evidence
    recommendation = None
    if principal.is_hr and match_dict:
        score_val = float(match_dict.get("total_score") or 0)
        gaps_obj = match_dict.get("gaps") if isinstance(match_dict.get("gaps"), dict) else {}
        missing_mandatory = gaps_obj.get("missing_mandatory") if isinstance(gaps_obj.get("missing_mandatory"), list) else []
        if score_val >= 80 and not missing_mandatory:
            adv_label = "Strong Evidence Alignment"
            adv_summary = f"Candidate demonstrates {score_val:.1f}% alignment against approved vacancy criteria with no missing mandatory requirements."
            next_act = "Verify extracted credentials below and consider shortlisting or scheduling an interview."
        elif score_val >= 60:
            adv_label = "Moderate Evidence Alignment — Review Gaps"
            gap_note = f" ({len(missing_mandatory)} missing mandatory requirement{'s' if len(missing_mandatory) != 1 else ''})" if missing_mandatory else ""
            adv_summary = f"Candidate matches {score_val:.1f}% of approved vacancy criteria{gap_note}. Review unverified skills and screening responses."
            next_act = "Verify resume provenance and screening answers before recording a final HR decision."
        else:
            adv_label = "Partial Evidence Alignment — HR Review Required"
            adv_summary = f"Candidate matches {score_val:.1f}% of approved vacancy criteria with {len(missing_mandatory)} mandatory gap(s)."
            next_act = "Confirm whether missing criteria are absent or unextracted before deciding next steps."
        recommendation = {
            "advisory_label": adv_label,
            "summary": adv_summary,
            "suggested_next_action": next_act,
            "provisional": True,
        }

    return {
        **dict(row),
        "resume": resume_dict,
        "field_provenance": field_provenance if principal.is_hr else {},
        "requirement_status": {
            "has_approved_version": bool(approved_req),
            "approved_version_number": approved_req["version_no"] if approved_req else None,
            "approved_version": approved_version_obj,
            "match_stale": match_stale,
            "matched_version_id": matched_version_id,
        },
        "match_score": match_dict if principal.is_hr else None,
        "recommendation": recommendation,
        "screening": screening_dict,
        "interview": dict(interview) if interview else None,
        "interview_reminders": interview_reminders,
        "interview_feedback": interview_feedback,
        "interview_slots": interview_slots,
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
