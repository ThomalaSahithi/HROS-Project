from pathlib import Path
from uuid import uuid4, UUID
from datetime import datetime, timezone, timedelta
import hashlib, json, re
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.db import get_db
from app.core.security import get_principal, require_hr, Principal
from app.core.config import settings
from app.api.deps import assert_application_access, assert_vacancy_access
from app.schemas.recruitment import RequirementsDraft, ScreeningTemplateCreate, ScreeningAnswers, HumanDecision, InterviewCreate
from app.services.storage import storage
from app.services.queue import enqueue
from app.services.resume_parser import parse_resume
from app.services.matching import calculate_match
from app.services.screening import evaluate_answers
from app.services.embeddings import embed_text
from app.services.vector_matching import calculate_vector_similarity

router=APIRouter()
# ---------------------------------------------------------
# Hospital vacancy management
# ---------------------------------------------------------

@router.get("/vacancies")
def list_vacancies(
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    rows = db.execute(
        text("""
            SELECT id, title, department, description, qualifications,
                   experience_required, employment_type, salary_range,
                   status, application_deadline, created_at
            FROM jobs
            WHERE hospital_id = :hid
            ORDER BY created_at DESC
            LIMIT 200
        """),
        {"hid": principal.hospital_id},
    ).mappings().all()

    return {
        "success": True,
        "jobs": [dict(row) for row in rows],
    }


@router.post("/vacancies", status_code=201)
def create_vacancy(
    payload: dict,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    title = payload.get("title")

    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 150:
        raise HTTPException(422, "Enter a job title between 1 and 150 characters.")

    status = payload.get("status", "draft")
    if status not in {"draft", "published"}:
        raise HTTPException(422, "A new vacancy can only be saved as Draft or Published.")

    fields = {
        "title": title.strip(),
        "department": payload.get("department"),
        "description": payload.get("description"),
        "qualifications": payload.get("qualifications"),
        "experience_required": payload.get("experience_required"),
        "employment_type": payload.get("employment_type"),
        "salary_range": payload.get("salary_range"),
        "application_deadline": payload.get("application_deadline") or None,
    }

    for key, value in fields.items():
        if value is not None and not isinstance(value, str):
            raise HTTPException(422, f"Invalid value for {key}.")

    row = db.execute(
        text("""
            INSERT INTO jobs (
                hospital_id, title, department, description, qualifications,
                experience_required, employment_type, salary_range,
                application_deadline, status
            )
            VALUES (
                :hid, :title, :department, :description, :qualifications,
                :experience_required, :employment_type, :salary_range,
                :application_deadline, :status
            )
            RETURNING id, title, department, description, qualifications,
                      experience_required, employment_type, salary_range,
                      status, application_deadline, created_at
        """),
        {**fields, "hid": principal.hospital_id, "status": status},
    ).mappings().first()

    db.commit()

    return {
        "success": True,
        "message": "Vacancy published successfully." if status == "published" else "Vacancy saved as draft.",
        "job": dict(row),
    }


@router.patch("/vacancies/{vacancy_id}")
def update_vacancy(
    vacancy_id: UUID,
    payload: dict,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    assert_vacancy_access(db, vacancy_id, principal)

    allowed_fields = {
        "title", "department", "description", "qualifications",
        "experience_required", "employment_type", "salary_range",
        "application_deadline", "status",
    }

    updates = {key: value for key, value in payload.items() if key in allowed_fields}

    if not updates:
        raise HTTPException(400, "No valid vacancy changes were provided.")

    if "status" in updates and updates["status"] not in {"draft", "published", "closed"}:
        raise HTTPException(422, "Invalid vacancy status.")

    if "title" in updates:
        if not isinstance(updates["title"], str) or not updates["title"].strip():
            raise HTTPException(422, "Job title is required.")
        updates["title"] = updates["title"].strip()

    for key, value in updates.items():
        if key != "application_deadline" and value is not None and not isinstance(value, str):
            raise HTTPException(422, f"Invalid value for {key}.")

    assignments = ", ".join(f"{key} = :{key}" for key in updates)

    row = db.execute(
        text(f"""
            UPDATE jobs
            SET {assignments}, updated_at = now()
            WHERE id = :id AND hospital_id = :hid
            RETURNING id, title, department, description, qualifications,
                      experience_required, employment_type, salary_range,
                      status, application_deadline, created_at
        """),
        {
            **updates,
            "id": vacancy_id,
            "hid": principal.hospital_id,
        },
    ).mappings().first()

    if not row:
        db.rollback()
        raise HTTPException(404, "Vacancy not found.")

    db.commit()

    return {
        "success": True,
        "message": "Vacancy updated successfully.",
        "job": dict(row),
    }

@router.post("/applications/{application_id}/resumes", status_code=201)
async def upload_resume(application_id: UUID, file: UploadFile=File(...), db: Session=Depends(get_db), principal: Principal=Depends(get_principal)):
    app=assert_application_access(db,application_id,principal)
    if principal.role=="candidate" and principal.user_id is None: raise HTTPException(403,"Candidate access denied")
    filename=Path(file.filename or "resume").name
    suffix=Path(filename).suffix.lower()
    if suffix not in {".pdf",".docx"}: raise HTTPException(415,"Only PDF and DOCX files are accepted")
    content=await file.read(settings.max_upload_bytes+1)
    if not content or len(content)>settings.max_upload_bytes: raise HTTPException(413,"Resume is empty or exceeds the upload limit")
    if suffix==".pdf" and not content.startswith(b"%PDF-"): raise HTTPException(415,"File signature does not match PDF")
    if suffix==".docx" and not content.startswith(b"PK"): raise HTTPException(415,"File signature does not match DOCX")
    if file.content_type not in {None, "", "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"}:
        raise HTTPException(415,"Unsupported resume MIME type")
    if suffix==".pdf":
        import fitz
        try:
            with fitz.open(stream=content, filetype="pdf") as pdf:
                if len(pdf) < 1 or len(pdf) > settings.max_pdf_pages: raise HTTPException(422,"PDF page count is outside the permitted range")
        except HTTPException: raise
        except Exception as exc: raise HTTPException(422,"Invalid or corrupt PDF file") from exc
    if suffix==".docx":
        import zipfile, io
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                if "[Content_Types].xml" not in archive.namelist() or "word/document.xml" not in archive.namelist(): raise ValueError("Not a DOCX package")
        except Exception as exc: raise HTTPException(422,"Invalid or corrupt DOCX file") from exc
    rid=uuid4(); digest=hashlib.sha256(content).hexdigest()
    dup=db.execute(text("SELECT id FROM candidate_resumes WHERE hospital_id=:hid AND application_id=:aid AND sha256=:hash"), {"hid":app["hospital_id"],"aid":application_id,"hash":digest}).scalar()
    if dup: return {"resume_id":str(dup),"status":"duplicate_existing","message":"An identical resume is already stored for this application"}
    key,digest=storage.save(app["hospital_id"],rid,filename,content)
    db.execute(text("INSERT INTO candidate_resumes(id,application_id,candidate_id,hospital_id,storage_path,filename,mime_type,size_bytes,sha256,status) VALUES(:id,:aid,:cid,:hid,:path,:name,:mime,:size,:hash,'uploaded')"), {"id":rid,"aid":application_id,"cid":app["candidate_id"],"hid":app["hospital_id"],"path":key,"name":filename,"mime":file.content_type or "application/octet-stream","size":len(content),"hash":digest})
    db.commit()
    return {"resume_id":str(rid),"status":"uploaded","size_bytes":len(content)}

@router.post("/resumes/{resume_id}/complete-upload", status_code=202)
def complete_upload(resume_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(get_principal)):
    row=db.execute(text("SELECT * FROM candidate_resumes WHERE id=:id"), {"id":resume_id}).mappings().first()
    if not row: raise HTTPException(404,"Resume not found")
    assert_application_access(db,row["application_id"],principal)
    job_type = "ai_resume_parse" if getattr(settings, "enable_ai_resume_parse", False) else "resume_parse"
    job=enqueue(db,job_type,{"resume_id":str(resume_id)},f"resume-parse:{resume_id}",settings.worker_max_attempts)
    db.execute(text("UPDATE candidate_resumes SET status='queued' WHERE id=:id"), {"id":resume_id}); db.commit()
    return {"resume_id":str(resume_id),"job_id":str(job),"status":"queued"}

@router.get("/resumes/{resume_id}/status")
def resume_status(
    resume_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    row = db.execute(
        text("""
            SELECT id, application_id, status, uploaded_at
            FROM candidate_resumes
            WHERE id = :id
        """),
        {"id": resume_id},
    ).mappings().first()

    if not row:
        raise HTTPException(404, "Resume not found")

    assert_application_access(db, row["application_id"], principal)

    parsed = db.execute(
        text("""
            SELECT extracted_json, warnings, processed_at
            FROM resume_parsing_results
            WHERE resume_id = :id
            ORDER BY processed_at DESC
            LIMIT 1
        """),
        {"id": resume_id},
    ).mappings().first()

    extracted = parsed["extracted_json"] if parsed else None

    if isinstance(extracted, str):
        extracted = json.loads(extracted)

    profile = extracted.get("profile", {}) if isinstance(extracted, dict) else {}

    parsed_data = {
        "email": profile.get("email"),
        "phone": profile.get("phone"),
        "skills": profile.get("skills", []),
        "experience_years": profile.get("experience_years"),
        "qualifications": profile.get("qualifications"),
        "education": profile.get("education"),
        "experience": profile.get("experience"),
        "certifications_text": profile.get("certifications_text"),
        "projects": profile.get("projects"),
    }

    return {
        **dict(row),
        "parsed_data": parsed_data if parsed else None,
        "profile": extracted,
        "warnings": parsed["warnings"] if parsed else [],
        "processed_at": parsed["processed_at"] if parsed else None,
    }
@router.get("/applications/{application_id}/candidate-profile")
def candidate_profile(application_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(get_principal)):
    assert_application_access(db,application_id,principal)
    row=db.execute(text("SELECT p.extracted_json,p.warnings,p.processed_at,r.status FROM candidate_resumes r LEFT JOIN LATERAL (SELECT * FROM resume_parsing_results WHERE resume_id=r.id ORDER BY processed_at DESC LIMIT 1) p ON true WHERE r.application_id=:aid ORDER BY r.uploaded_at DESC LIMIT 1"), {"aid":application_id}).mappings().first()
    if not row: raise HTTPException(404,"No resume profile found")
    return {"status":row["status"],"profile":row["extracted_json"],"warnings":row["warnings"] or [],"processed_at":row["processed_at"]}

@router.put("/vacancies/{vacancy_id}/requirements/draft", status_code=201)
def save_requirements(vacancy_id: UUID, payload: RequirementsDraft, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    assert_vacancy_access(db,vacancy_id,principal)
    version=(db.execute(text("SELECT COALESCE(MAX(version_no),0)+1 FROM job_requirement_versions WHERE vacancy_id=:id"), {"id":vacancy_id}).scalar_one())
    vid=uuid4(); criteria=[x.model_dump() for x in payload.requirements]
    db.execute(text("INSERT INTO job_requirement_versions(id,vacancy_id,hospital_id,version_no,status,criteria) VALUES(:id,:vid,:hid,:v,'draft',CAST(:criteria AS jsonb))"), {"id":vid,"vid":vacancy_id,"hid":principal.hospital_id,"v":version,"criteria":json.dumps(criteria)})
    db.execute(text("UPDATE candidate_job_matches SET status='stale' WHERE vacancy_id=:id"), {"id":vacancy_id})
    # Every requirement draft invalidates any previously generated vacancy ranking.
    db.execute(text("DELETE FROM candidate_rankings WHERE vacancy_id=:id"), {"id":vacancy_id}); db.commit()
    return {"requirement_version_id":str(vid),"version_no":version,"status":"draft","requirements":criteria}

@router.post("/vacancies/{vacancy_id}/requirements/{version_id}/approve")
def approve_requirements(vacancy_id: UUID, version_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    assert_vacancy_access(db,vacancy_id,principal)
    result=db.execute(text("UPDATE job_requirement_versions SET status='approved',approved_by=:uid,approved_at=now() WHERE id=:id AND vacancy_id=:vid AND hospital_id=:hid AND status='draft' RETURNING id,version_no"), {"uid":principal.user_id,"id":version_id,"vid":vacancy_id,"hid":principal.hospital_id}).mappings().first()
    if not result: raise HTTPException(404,"Draft requirement version not found")
    db.commit(); return {"requirement_version_id":str(result["id"]),"version_no":result["version_no"],"status":"approved"}

@router.post("/applications/{application_id}/match")
def match_application(application_id: UUID, requirement_version_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    app=assert_application_access(db,application_id,principal,allow_candidate=False)
    req=db.execute(text("SELECT * FROM job_requirement_versions WHERE id=:id AND vacancy_id=:vid AND hospital_id=:hid AND status='approved'"), {"id":requirement_version_id,"vid":app["job_id"],"hid":principal.hospital_id}).mappings().first()
    if not req: raise HTTPException(409,"Approved requirement version is required")
    profile=db.execute(text("SELECT extracted_json FROM resume_parsing_results p JOIN candidate_resumes r ON r.id=p.resume_id WHERE r.application_id=:aid ORDER BY p.processed_at DESC LIMIT 1"), {"aid":application_id}).scalar()
    if not profile: raise HTTPException(409,"Resume profile is not available")
    profile=profile.get("profile",profile)
    score=calculate_match(profile,req["criteria"])
    vector_similarity=calculate_vector_similarity(db,application_id,req["criteria"])
    component_scores={
        **score["component_scores"],
        "vector_similarity": vector_similarity,
    }
    mid=uuid4()
    db.execute(text("INSERT INTO candidate_job_matches(id,application_id,vacancy_id,requirement_version_id,algorithm_version,total_score,component_scores,gaps,warnings,status) VALUES(:id,:aid,:vid,:rid,:alg,:score,CAST(:components AS jsonb),CAST(:gaps AS jsonb),CAST(:warnings AS jsonb),'calculated')"), {"id":mid,"aid":application_id,"vid":app["job_id"],"rid":requirement_version_id,"alg":score["algorithm_version"],"score":score["score"],"components":json.dumps(component_scores),"gaps":json.dumps({"missing_mandatory":score["missing_mandatory"],"partial_or_unknown":score["partial_or_unknown"],"matched":score["matched_requirements"]}),"warnings":json.dumps(score["warnings"])})
    db.commit(); return {"match_id":str(mid),**score,"vector_similarity":vector_similarity}

@router.post("/screening-templates", status_code=201)
def create_screening_template(payload: ScreeningTemplateCreate, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    assert_vacancy_access(db,payload.vacancy_id,principal)
    version=db.execute(text("SELECT COALESCE(MAX(version_no),0)+1 FROM screening_templates WHERE vacancy_id=:id"), {"id":payload.vacancy_id}).scalar_one()
    tid=uuid4(); questions=[x.model_dump() for x in payload.questions]
    db.execute(text("INSERT INTO screening_templates(id,vacancy_id,version_no,status,created_by,questions,rubric) VALUES(:id,:vid,:v,'draft',:uid,CAST(:q AS jsonb),CAST(:r AS jsonb))"), {"id":tid,"vid":payload.vacancy_id,"v":version,"uid":principal.user_id,"q":json.dumps(questions),"r":json.dumps(payload.rubric)})
    db.commit(); return {"template_id":str(tid),"version_no":version,"status":"draft"}

@router.post("/screening-templates/{template_id}/publish")
def publish_template(template_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    r=db.execute(text("UPDATE screening_templates SET status='published' WHERE id=:id AND status='draft' AND vacancy_id IN (SELECT id FROM jobs WHERE hospital_id=:hid) RETURNING id"), {"id":template_id,"hid":principal.hospital_id}).scalar()
    if not r: raise HTTPException(404,"Draft template not found")
    db.commit(); return {"template_id":str(r),"status":"published"}

@router.post("/applications/{application_id}/screenings", status_code=201)
def invite_screening(application_id: UUID, template_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    app=assert_application_access(db,application_id,principal)
    t=db.execute(text("SELECT id FROM screening_templates WHERE id=:id AND vacancy_id=:vid AND status='published'"), {"id":template_id,"vid":app["job_id"]}).scalar()
    if not t: raise HTTPException(404,"Published screening template not found")
    sid=uuid4(); db.execute(text("INSERT INTO candidate_screenings(id,application_id,template_id,status,answers) VALUES(:id,:aid,:tid,'invited','{}'::jsonb)"), {"id":sid,"aid":application_id,"tid":template_id}); db.commit()
    return {"screening_id":str(sid),"status":"invited"}

@router.get("/screenings/{screening_id}")
def get_screening(screening_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(get_principal)):
    row=db.execute(text("""
        SELECT s.id, s.application_id, s.status, s.answers, s.evaluation,
               s.invited_at, s.submitted_at, s.evaluated_at, t.questions, t.vacancy_id
        FROM candidate_screenings s
        JOIN screening_templates t ON t.id=s.template_id
        WHERE s.id=:id
    """), {"id":screening_id}).mappings().first()

    if not row:
        raise HTTPException(404,"Screening not found")

    assert_application_access(db,row["application_id"],principal)

    questions=row["questions"] or []
    if not principal.is_hr:
        questions=[
            {key:value for key,value in question.items() if key not in {"rubric","max_score"}}
            for question in questions
        ]

    return {
        "screening_id":str(row["id"]),
        "application_id":str(row["application_id"]),
        "status":row["status"],
        "questions":questions,
        "answers":row["answers"] or {},
        "evaluation":row["evaluation"] if principal.is_hr else None,
        "invited_at":row["invited_at"],
        "submitted_at":row["submitted_at"],
        "evaluated_at":row["evaluated_at"] if principal.is_hr else None,
    }

@router.put("/screenings/{screening_id}/responses")
def update_screening(screening_id: UUID, payload: ScreeningAnswers, db: Session=Depends(get_db), principal: Principal=Depends(get_principal)):
    row=db.execute(text("SELECT s.*,t.questions FROM candidate_screenings s JOIN screening_templates t ON t.id=s.template_id WHERE s.id=:id"), {"id":screening_id}).mappings().first()
    if not row: raise HTTPException(404,"Screening not found")
    app=assert_application_access(db,row["application_id"],principal)
    if row["status"] in {"submitted","completed","needs_hr_review"}: raise HTTPException(409,"Submitted answers are immutable; create a correction/audit request")
    merged={**(row["answers"] or {}),**payload.answers}
    status="submitted" if payload.submit else "in_progress"
    eval_result=evaluate_answers(row["questions"],merged) if payload.submit else None
    if payload.submit and eval_result["status"]=="incomplete": status="incomplete"
    db.execute(text("UPDATE candidate_screenings SET answers=CAST(:answers AS jsonb),status=:status,submitted_at=CASE WHEN :submit THEN now() ELSE submitted_at END,evaluation=CAST(:evaluation AS jsonb) WHERE id=:id"), {"answers":json.dumps(merged),"status":status,"submit":payload.submit,"evaluation":json.dumps(eval_result) if eval_result else None,"id":screening_id}); db.commit()
    return {"screening_id":str(screening_id),"status":status,"evaluation":eval_result}

@router.post("/screenings/{screening_id}/evaluate")
def evaluate_screening(screening_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    row=db.execute(text("SELECT s.*,t.questions FROM candidate_screenings s JOIN screening_templates t ON t.id=s.template_id JOIN applications a ON a.id=s.application_id JOIN jobs j ON j.id=a.job_id WHERE s.id=:id AND j.hospital_id=:hid"), {"id":screening_id,"hid":principal.hospital_id}).mappings().first()
    if not row: raise HTTPException(404,"Screening not found")
    result=evaluate_answers(row["questions"],row["answers"] or {})
    db.execute(text("UPDATE candidate_screenings SET evaluation=CAST(:e AS jsonb),status=:s,evaluated_at=now() WHERE id=:id"), {"e":json.dumps(result),"s":result["status"],"id":screening_id}); db.commit()
    return result


@router.post("/vacancies/{vacancy_id}/rankings/generate", status_code=202)
def generate_vacancy_rankings(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    """Queue an advisory ranking run for a vacancy."""

    assert_vacancy_access(db, vacancy_id, principal)

    state = db.execute(
        text("""
            SELECT
                COUNT(m.id) AS match_count,
                MAX(m.created_at) AS latest_match_at,
                (
                 SELECT MAX(GREATEST(s.submitted_at, s.evaluated_at))
                 FROM candidate_screenings s
                 JOIN applications a2 ON a2.id = s.application_id
                 WHERE a2.job_id = :vid
                ) AS latest_screening_at
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            LEFT JOIN LATERAL (
                SELECT id, created_at
                FROM candidate_job_matches
                WHERE application_id = a.id
                  AND vacancy_id = :vid
                  AND status IN ('calculated', 'needs_review')
                ORDER BY created_at DESC
                LIMIT 1
            ) m ON true
            WHERE j.id = :vid
              AND j.hospital_id = :hid
        """),
        {
            "vid": vacancy_id,
            "hid": principal.hospital_id,
        },
    ).mappings().one()

    if not state["match_count"]:
        raise HTTPException(
            status_code=409,
            detail="Calculate at least one candidate match before generating rankings.",
        )

    match_stamp = (
        state["latest_match_at"].isoformat()
        if state["latest_match_at"] else "none"
    )
    screening_stamp = (
        state["latest_screening_at"].isoformat()
        if state["latest_screening_at"] else "none"
    )

    idempotency_key = (
        f"candidate-ranking:{vacancy_id}:"
        f"{match_stamp}:{screening_stamp}"
    )

    job_id = enqueue(
        db,
        "compute_candidate_ranking",
        {"vacancy_id": str(vacancy_id)},
        idempotency_key=idempotency_key,
    )

    db.commit()

    return {
        "vacancy_id": str(vacancy_id),
        "job_id": str(job_id),
        "status": "queued",
        "message": "Candidate ranking has been queued. Results remain advisory and require HR review.",
    }


@router.get("/vacancies/{vacancy_id}/rankings")
def vacancy_rankings(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    """Return saved advisory rankings and all unranked applicants."""

    assert_vacancy_access(db, vacancy_id, principal)

    rows = db.execute(
        text("""
            SELECT
                a.id AS application_id,
                a.candidate_id,
                c.full_name AS candidate_name,

                m.id AS match_id,
                m.total_score AS match_score,
                m.component_scores,
                m.gaps,
                m.warnings,

                s.id AS screening_id,
                s.status AS screening_status,
                s.evaluation AS screening_evaluation,

                r.position,
                r.score AS ranking_score,
                r.model_version,
                r.explanation,
                r.generated_at

            FROM applications a
            JOIN candidates c
                ON c.id = a.candidate_id
            JOIN jobs j
                ON j.id = a.job_id

            LEFT JOIN LATERAL (
                SELECT *
                FROM candidate_job_matches
                WHERE application_id = a.id
                  AND vacancy_id = :vid
                  AND status IN ('calculated', 'needs_review')
                ORDER BY created_at DESC
                LIMIT 1
            ) m ON true

            LEFT JOIN LATERAL (
                SELECT *
                FROM candidate_screenings
                WHERE application_id = a.id
                ORDER BY submitted_at DESC NULLS LAST
                LIMIT 1
            ) s ON true

            LEFT JOIN candidate_rankings r
                ON r.application_id = a.id
               AND r.vacancy_id = :vid

            WHERE j.id = :vid
              AND j.hospital_id = :hid

            ORDER BY
                r.position ASC NULLS LAST,
                m.total_score DESC NULLS LAST,
                a.applied_at ASC
        """),
        {
            "vid": vacancy_id,
            "hid": principal.hospital_id,
        },
    ).mappings().all()

    result = []

    for row in rows:
        explanation = row["explanation"] or {}
        warnings = row["warnings"] or []

        if isinstance(explanation, str):
            try:
                explanation = json.loads(explanation)
            except (TypeError, ValueError):
                explanation = {}

        has_saved_ranking = row["position"] is not None

        provisional = (
            bool(explanation.get("provisional", True))
            if has_saved_ranking
            else True
       )

        result.append({
            "application_id": str(row["application_id"]),
            "candidate_id": str(row["candidate_id"]),
            "candidate_name": row["candidate_name"],

            "position": row["position"],
            "ranking_score": (
                float(row["ranking_score"])
                if row["ranking_score"] is not None
                else None
            ),
            "match_score": (
                float(row["match_score"])
                if row["match_score"] is not None
                else None
            ),

            "match_id": (
                str(row["match_id"]) if row["match_id"] else None
            ),
            "screening_id": (
                str(row["screening_id"]) if row["screening_id"] else None
            ),
            "screening_status": row["screening_status"] or "not_started",
            "screening_evaluation": row["screening_evaluation"],

            "component_scores": row["component_scores"] or {},
            "gaps": row["gaps"] or {},
            "warnings": warnings,

            "explanation": explanation,
            "model_version": row["model_version"],
            "generated_at": row["generated_at"],

            "ranking_status": (
                "ranked" if has_saved_ranking
                else "not_ranked"
            ),
            "provisional": bool(provisional),
            "human_review_required": True,
        })

    return {
        "vacancy_id": str(vacancy_id),
        "rankings": result,
        "notice": (
            "Rankings are advisory decision-support information only. "
            "All candidates require qualified HR review. "
            "Unranked candidates have no generated numerical ranking."
        ),
    }


@router.post("/applications/{application_id}/human-decision")
def record_human_decision(application_id: UUID,payload: HumanDecision,db: Session=Depends(get_db),principal: Principal=Depends(require_hr)):
    assert_application_access(db,application_id,principal,allow_candidate=False)
    db.execute(text("INSERT INTO recruitment_audit_logs(id,hospital_id,actor_user_id,entity_type,entity_id,action,after_state,reason) VALUES(gen_random_uuid(),:hid,:uid,'application',:aid,'hr_decision',CAST(:state AS jsonb),:reason)"), {"hid":principal.hospital_id,"uid":principal.user_id,"aid":application_id,"state":json.dumps({"decision":payload.decision}),"reason":payload.reason})
    db.execute(text("UPDATE applications SET status=CASE WHEN :d='advance' THEN 'shortlisted' WHEN :d='select' THEN 'selected' WHEN :d='not_advanced' THEN 'rejected' ELSE status END,updated_at=now() WHERE id=:aid"), {"d":payload.decision,"aid":application_id})
    db.commit(); return {"application_id":str(application_id),"decision":payload.decision,"recorded_by":str(principal.user_id)}


@router.patch("/skills/{skill_id}/verify")
def verify_skill(skill_id: UUID, payload: dict, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    """HR verification of an extracted candidate skill."""
    status = payload.get("status")
    if status not in ("verified", "rejected"):
        raise HTTPException(422, "Status must be 'verified' or 'rejected'")
    row = db.execute(
        text("""
            SELECT cs.id, cs.candidate_id, cs.display_name, cs.verification_status
            FROM candidate_skills cs
            JOIN candidates c ON c.id = cs.candidate_id
            JOIN applications a ON a.candidate_id = c.id
            JOIN jobs j ON j.id = a.job_id
            WHERE cs.id = :sid AND j.hospital_id = :hid
            LIMIT 1
        """),
        {"sid": skill_id, "hid": principal.hospital_id},
    ).mappings().first()
    if not row:
        raise HTTPException(404, "Skill not found")
    db.execute(
        text("UPDATE candidate_skills SET verification_status = :status WHERE id = :sid"),
        {"status": status, "sid": skill_id},
    )
    db.execute(
        text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type, entity_id, action, after_state, reason)
            VALUES
                (gen_random_uuid(), :hid, :uid, 'skill', :sid, 'skill_verification',
                 CAST(:state AS jsonb), :reason)
        """),
        {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "sid": skill_id,
            "state": json.dumps({"skill": row["display_name"], "status": status}),
            "reason": payload.get("reason", f"Skill {status} by HR"),
        },
    )
    db.commit()
    return {"skill_id": str(skill_id), "status": status, "display_name": row["display_name"]}


@router.post("/interviews", status_code=201)
def book_interview(
    payload: InterviewCreate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    assert_application_access(
        db,
        payload.application_id,
        principal,
        allow_candidate=False,
    )

    if payload.interview_mode == "online" and not payload.meeting_link:
        raise HTTPException(
            422,
            "Online interview requires a meeting link",
        )

    if payload.interview_mode == "onsite" and not payload.location:
        raise HTTPException(
            422,
            "Onsite interview requires a location",
        )

    scheduled_at = payload.scheduled_at

    if scheduled_at.tzinfo is None or scheduled_at.utcoffset() is None:
        raise HTTPException(
            422,
            "Interview date and time must include a timezone",
        )

    if scheduled_at <= datetime.now(timezone.utc):
        raise HTTPException(
            422,
            "Interview must be scheduled in the future",
        )

    end = scheduled_at + timedelta(
        minutes=payload.duration_minutes
    )

    try:
        db.execute(
            text(
                """
                SELECT id
                FROM hospitals
                WHERE id = :hid
                FOR UPDATE
                """
            ),
            {"hid": principal.hospital_id},
        )

        conflict = db.execute(
            text(
                """
                SELECT id
                FROM hros_interviews
                WHERE hospital_id = :hid
                  AND interview_status = 'scheduled'
                  AND scheduled_at < :end
                  AND scheduled_at
                      + duration_minutes * interval '1 minute' > :start
                FOR UPDATE
                """
            ),
            {
                "hid": principal.hospital_id,
                "start": scheduled_at,
                "end": end,
            },
        ).scalar()

        if conflict:
            raise HTTPException(
                409,
                "Interview slot conflicts with an existing booking",
            )

        interview_id = uuid4()

        db.execute(
            text(
                """
                INSERT INTO hros_interviews (
                    id,
                    application_id,
                    hospital_id,
                    scheduled_by,
                    interview_round,
                    scheduled_at,
                    duration_minutes,
                    interview_mode,
                    meeting_link,
                    location,
                    candidate_message,
                    interview_status
                )
                VALUES (
                    :id,
                    :aid,
                    :hid,
                    :uid,
                    :round,
                    :at,
                    :duration,
                    :mode,
                    :link,
                    :location,
                    :message,
                    'scheduled'
                )
                """
            ),
            {
                "id": interview_id,
                "aid": payload.application_id,
                "hid": principal.hospital_id,
                "uid": principal.user_id,
                "round": payload.interview_round,
                "at": scheduled_at,
                "duration": payload.duration_minutes,
                "mode": payload.interview_mode,
                "link": payload.meeting_link,
                "location": payload.location,
                "message": payload.candidate_message,
            },
        )

        enqueue(
            db,
            "send_interview_notification",
            {
                "interview_id": str(interview_id),
                "notification_type": "invitation",
            },
            f"interview-invitation:{interview_id}",
        )

        for hours in (24, 1):
            reminder_at = scheduled_at - timedelta(hours=hours)

            if reminder_at > datetime.now(timezone.utc):
                reminder_id = uuid4()
                idempotency_key = (
                    f"interview:{interview_id}:{hours}h"
                )

                db.execute(
                    text(
                        """
                        INSERT INTO interview_reminders (
                            id,
                            interview_id,
                            reminder_type,
                            scheduled_at,
                            status,
                            idempotency_key
                        )
                        VALUES (
                            :rid,
                            :iid,
                            :type,
                            :scheduled_at,
                            'pending',
                            :key
                        )
                        ON CONFLICT (idempotency_key) DO NOTHING
                        """
                    ),
                    {
                        "rid": reminder_id,
                        "iid": interview_id,
                        "type": f"{hours}h",
                        "scheduled_at": reminder_at,
                        "key": idempotency_key,
                    },
                )

                enqueue(
                    db,
                    "reminder_send",
                    {"reminder_id": str(reminder_id)},
                    f"reminder-send:{interview_id}:{hours}h",
                )

        db.execute(
            text(
                """
                UPDATE applications
                SET status = 'interview_scheduled',
                    updated_at = now()
                WHERE id = :aid
                """
            ),
            {"aid": payload.application_id},
        )

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "interview_id": str(interview_id),
        "status": "scheduled",
        "scheduled_at": scheduled_at,
    }

@router.post("/interviews/{interview_id}/reschedule")
def reschedule_interview(interview_id: UUID, scheduled_at: datetime, reason: str, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    row=db.execute(text("SELECT * FROM hros_interviews WHERE id=:id AND hospital_id=:hid FOR UPDATE"), {"id":interview_id,"hid":principal.hospital_id}).mappings().first()
    if not row: raise HTTPException(404,"Interview not found")
    if row["interview_status"]!="scheduled": raise HTTPException(409,"Only scheduled interviews can be rescheduled")
    end=scheduled_at+timedelta(minutes=row["duration_minutes"])
    conflict=db.execute(text("SELECT id FROM hros_interviews WHERE hospital_id=:hid AND id<>:id AND interview_status='scheduled' AND scheduled_at < :end AND scheduled_at + duration_minutes * interval '1 minute' > :start"), {"hid":principal.hospital_id,"id":interview_id,"start":scheduled_at,"end":end}).scalar()
    if conflict: raise HTTPException(409,"Interview slot conflicts with an existing booking")
    old=row["scheduled_at"]
    db.execute(text("UPDATE hros_interviews SET scheduled_at=:at,updated_at=now() WHERE id=:id"), {"at":scheduled_at,"id":interview_id})
    db.execute(text("UPDATE interview_reminders SET status='cancelled' WHERE interview_id=:id AND status='pending'"), {"id":interview_id})
    for hours in (24,1):
        when=scheduled_at-timedelta(hours=hours)
        if when>datetime.now(timezone.utc):
            reminder_id=uuid4()
            key=f"interview:{interview_id}:{hours}h:{scheduled_at.isoformat()}"
            db.execute(text("INSERT INTO interview_reminders(id,interview_id,reminder_type,scheduled_at,status,idempotency_key) VALUES(:rid,:iid,:type,:when,'pending',:key)"), {"rid":reminder_id,"iid":interview_id,"type":f"{hours}h","when":when,"key":key})
            enqueue(db,"reminder_send",{"reminder_id":str(reminder_id)},f"reminder-send:{key}")
    db.execute(text("INSERT INTO recruitment_audit_logs(id,hospital_id,actor_user_id,entity_type,entity_id,action,before_state,after_state,reason) VALUES(gen_random_uuid(),:hid,:uid,'interview',:id,'rescheduled',CAST(:before AS jsonb),CAST(:after AS jsonb),:reason)"), {"hid":principal.hospital_id,"uid":principal.user_id,"id":interview_id,"before":json.dumps({"scheduled_at":old.isoformat()}),"after":json.dumps({"scheduled_at":scheduled_at.isoformat()}),"reason":reason})
    db.commit(); return {"interview_id":str(interview_id),"status":"rescheduled","scheduled_at":scheduled_at}
