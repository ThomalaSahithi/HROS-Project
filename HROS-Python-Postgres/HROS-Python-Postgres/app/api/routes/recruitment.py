from pathlib import Path
from uuid import uuid4, UUID
from datetime import datetime, timezone, timedelta
import hashlib, json, re
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.db import get_db
from app.core.security import get_principal, require_hr, Principal
from app.core.config import settings
from app.api.deps import assert_application_access, assert_vacancy_access
from app.schemas.recruitment import (
    Requirement,
    RequirementsDraft,
    ScreeningTemplateCreate,
    ScreeningAnswers,
    HumanDecision,
    InterviewCreate,
    CandidateProfileFieldPatch,
    ScreeningOverrideRequest,
)
from app.services.storage import storage
from app.services.queue import enqueue
from app.services.resume_parser import parse_resume
from app.services.matching import calculate_match
from app.services.screening import evaluate_answers
from app.services.embeddings import embed_text
from app.services.vector_matching import calculate_vector_similarity
from app.services.notifications import (
    create_notification,
    notify_application_update,
    notify_hospital_hr,
    notify_interview_scheduled,
    notify_screening_invite,
)

router=APIRouter()


def _safe_download_filename(filename: str) -> str:
    cleaned = Path(filename or "resume.pdf").name
    cleaned = re.sub(r'[\r\n"\\/:*?<>|]+', "_", cleaned).strip()
    return cleaned or "resume.pdf"


def _format_requirement_version(row: dict) -> dict:
    criteria = row.get("criteria") or []
    if isinstance(criteria, str):
        try:
            criteria = json.loads(criteria)
        except (TypeError, ValueError):
            criteria = []

    mandatory_skills: list[str] = []
    preferred_skills: list[str] = []
    qualifications: list[str] = []
    certifications: list[str] = []
    min_experience_years = 0.0
    weights = {
        "mandatory_skills": 45,
        "preferred_skills": 15,
        "experience": 20,
        "qualifications": 10,
        "certifications": 10,
    }

    for item in criteria:
        if not isinstance(item, dict):
            continue
        ctype = str(item.get("type") or "")
        val = str(item.get("value") or "").strip()
        mandatory = bool(item.get("mandatory", True))
        if ctype == "skill" and val:
            if mandatory:
                mandatory_skills.append(val)
            else:
                preferred_skills.append(val)
        elif ctype == "experience_years" and val:
            try:
                min_experience_years = max(min_experience_years, float(val))
            except ValueError:
                pass
        elif ctype == "qualification" and val:
            qualifications.append(val)
        elif ctype == "certification" and val:
            certifications.append(val)

    return {
        "id": str(row["id"]),
        "vacancy_id": str(row["vacancy_id"]),
        "version_no": row["version_no"],
        "version_number": row["version_no"],
        "status": row["status"],
        "criteria": criteria,
        "requirements": criteria,
        "mandatory_skills": mandatory_skills,
        "preferred_skills": preferred_skills,
        "min_experience_years": min_experience_years,
        "qualifications": qualifications,
        "certifications": certifications,
        "weights": weights,
        "approved_by": str(row["approved_by"]) if row.get("approved_by") else None,
        "approved_at": row.get("approved_at"),
        "created_at": row.get("created_at"),
    }


def _normalize_requirements_payload(payload: dict) -> list[dict]:
    if isinstance(payload.get("requirements"), list) and len(payload["requirements"]) > 0:
        validated = RequirementsDraft(requirements=payload["requirements"])
        return [item.model_dump() for item in validated.requirements]

    weights_in = payload.get("weights") if isinstance(payload.get("weights"), dict) else {}
    w_mand = max(float(weights_in.get("mandatory_skills", 45) or 45), 1.0)
    w_pref = max(float(weights_in.get("preferred_skills", 15) or 15), 1.0)
    w_exp = max(float(weights_in.get("experience", 20) or 20), 1.0)
    w_qual = max(float(weights_in.get("qualifications", 10) or 10), 1.0)
    w_cert = max(float(weights_in.get("certifications", 10) or 10), 1.0)

    def _clean_list(raw) -> list[str]:
        if isinstance(raw, list):
            return [str(x).strip() for x in raw if str(x).strip()]
        if isinstance(raw, str):
            return [part.strip() for part in raw.split(",") if part.strip()]
        return []

    mand_skills = _clean_list(payload.get("mandatory_skills"))
    pref_skills = _clean_list(payload.get("preferred_skills"))
    quals = _clean_list(payload.get("qualifications"))
    certs = _clean_list(payload.get("certifications"))
    min_exp = payload.get("min_experience_years")

    criteria: list[dict] = []
    if mand_skills:
        per = round(w_mand / len(mand_skills), 2)
        for s in mand_skills:
            criteria.append(Requirement(type="skill", value=s, mandatory=True, weight=max(per, 0.5)).model_dump())
    if pref_skills:
        per = round(w_pref / len(pref_skills), 2)
        for s in pref_skills:
            criteria.append(Requirement(type="skill", value=s, mandatory=False, weight=max(per, 0.5)).model_dump())
    if min_exp is not None and str(min_exp).strip() != "":
        try:
            exp_val = float(min_exp)
            if exp_val > 0:
                criteria.append(Requirement(type="experience_years", value=str(exp_val), mandatory=True, weight=min(w_exp, 100.0)).model_dump())
        except (TypeError, ValueError):
            raise HTTPException(422, "min_experience_years must be a number")
    if quals:
        per = round(w_qual / len(quals), 2)
        for q in quals:
            criteria.append(Requirement(type="qualification", value=q, mandatory=True, weight=max(per, 0.5)).model_dump())
    if certs:
        per = round(w_cert / len(certs), 2)
        for c in certs:
            criteria.append(Requirement(type="certification", value=c, mandatory=False, weight=max(per, 0.5)).model_dump())

    if not criteria:
        raise HTTPException(422, "At least one requirement criterion is required")
    return criteria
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
@router.get("/resumes/{resume_id}/download")
def download_resume(
    resume_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    row = db.execute(
        text("""
            SELECT id, application_id, storage_path, filename, mime_type
            FROM candidate_resumes
            WHERE id = :id
        """),
        {"id": resume_id},
    ).mappings().first()

    if not row:
        raise HTTPException(404, "Resume not found")

    assert_application_access(db, row["application_id"], principal)

    try:
        file_path = storage.open(row["storage_path"])
    except FileNotFoundError as exc:
        raise HTTPException(404, "Resume file is unavailable in private storage") from exc

    safe_name = _safe_download_filename(row["filename"])
    media_type = row["mime_type"] or "application/octet-stream"
    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        filename=safe_name,
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}"',
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/applications/{application_id}/candidate-profile")
def candidate_profile(application_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(get_principal)):
    assert_application_access(db,application_id,principal)
    row=db.execute(text("SELECT p.extracted_json,p.warnings,p.processed_at,r.status FROM candidate_resumes r LEFT JOIN LATERAL (SELECT * FROM resume_parsing_results WHERE resume_id=r.id ORDER BY processed_at DESC LIMIT 1) p ON true WHERE r.application_id=:aid ORDER BY r.uploaded_at DESC LIMIT 1"), {"aid":application_id}).mappings().first()
    if not row: raise HTTPException(404,"No resume profile found")
    return {"status":row["status"],"profile":row["extracted_json"],"warnings":row["warnings"] or [],"processed_at":row["processed_at"]}


def _get_actor_display_name(db: Session, user_id: UUID) -> str:
    row = db.execute(
        text("""
            SELECT COALESCE(
                NULLIF(btrim(hp.full_name), ''),
                NULLIF(btrim(c.full_name), ''),
                uc.email,
                'HR Manager'
            ) AS display_name
            FROM user_profiles up
            LEFT JOIN hr_profiles hp ON hp.user_id = up.user_id
            LEFT JOIN candidates c ON c.user_id = up.user_id
            LEFT JOIN user_credentials uc ON uc.user_id = up.user_id
            WHERE up.user_id = :uid
        """),
        {"uid": user_id},
    ).mappings().first()
    return (row["display_name"] if row and row.get("display_name") else "HR Manager")


@router.patch("/applications/{application_id}/candidate-profile")
def patch_candidate_profile_provenance(
    application_id: UUID,
    payload: CandidateProfileFieldPatch,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    app_row = assert_application_access(db, application_id, principal, allow_candidate=False)
    actor_name = _get_actor_display_name(db, principal.user_id)

    effective_action = payload.action
    if effective_action == "verify":
        effective_action = "correct" if payload.value is not None else "confirm"

    latest = db.execute(
        text("""
            SELECT p.id AS parse_id, p.extracted_json
            FROM candidate_resumes r
            JOIN resume_parsing_results p ON p.resume_id = r.id
            WHERE r.application_id = :aid
            ORDER BY p.processed_at DESC
            LIMIT 1
        """),
        {"aid": application_id},
    ).mappings().first()

    before_val = None
    now_iso = datetime.now(timezone.utc).isoformat()

    normalized_value = payload.value
    if effective_action == "correct" and payload.field in {"skills", "certifications"} and isinstance(payload.value, str):
        normalized_value = [s.strip() for s in payload.value.split(",") if s.strip()]

    if latest:
        extracted = latest["extracted_json"]
        if isinstance(extracted, str):
            try:
                extracted = json.loads(extracted)
            except (TypeError, ValueError):
                extracted = {}
        extracted = dict(extracted) if isinstance(extracted, dict) else {}
        profile_obj = dict(extracted.get("profile") or {})
        provenance = dict(extracted.get("field_provenance") or {})
        originals = dict(extracted.get("original_extracted_values") or {})

        before_val = profile_obj.get(payload.field)
        if before_val is None and payload.field == "qualifications":
            before_val = profile_obj.get("education")
        if payload.field not in originals:
            originals[payload.field] = before_val

        new_val = before_val
        if effective_action == "correct":
            new_val = normalized_value
            profile_obj[payload.field] = new_val
        elif effective_action == "reject":
            new_val = [] if payload.field in {"skills", "certifications"} else None
            profile_obj[payload.field] = new_val

        provenance[payload.field] = {
            "source": "hr_verified" if effective_action in {"confirm", "correct"} else "hr_rejected",
            "action": effective_action,
            "verified_by": actor_name,
            "verified_by_user_id": str(principal.user_id),
            "verified_at": now_iso,
            "notes": payload.reason,
            "reason": payload.reason,
            "original_extracted": originals[payload.field],
            "original_value": originals[payload.field],
            "value": new_val,
            "current_value": new_val,
        }
        extracted["profile"] = profile_obj
        extracted["field_provenance"] = provenance
        extracted["original_extracted_values"] = originals

        db.execute(
            text("UPDATE resume_parsing_results SET extracted_json = CAST(:data AS jsonb) WHERE id = :pid"),
            {"data": json.dumps(extracted, default=str), "pid": latest["parse_id"]},
        )

    if payload.field == "qualifications" and effective_action == "correct" and isinstance(normalized_value, str):
        db.execute(
            text("UPDATE candidates SET qualifications = :val WHERE id = :cid"),
            {"val": normalized_value.strip(), "cid": app_row["candidate_id"]},
        )
    elif payload.field == "experience_years" and effective_action == "correct":
        try:
            exp_num = float(normalized_value)
            db.execute(
                text("UPDATE candidates SET experience_years = :val WHERE id = :cid"),
                {"val": exp_num, "cid": app_row["candidate_id"]},
            )
        except (TypeError, ValueError):
            raise HTTPException(422, "experience_years must be numeric")

    # Mark prior matches stale so HR recomputes against verified facts
    db.execute(
        text("UPDATE candidate_job_matches SET status = 'stale' WHERE application_id = :aid"),
        {"aid": application_id},
    )

    db.execute(
        text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type, entity_id, action, before_state, after_state, reason)
            VALUES
                (gen_random_uuid(), :hid, :uid, 'application', :aid, 'profile_verification',
                 CAST(:before AS jsonb), CAST(:after AS jsonb), :reason)
        """),
        {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "aid": application_id,
            "before": json.dumps({payload.field: before_val}, default=str),
            "after": json.dumps({"field": payload.field, "action": effective_action, "value": normalized_value}, default=str),
            "reason": payload.reason,
        },
    )
    db.commit()
    return {
        "success": True,
        "application_id": str(application_id),
        "field": payload.field,
        "action": effective_action,
        "matches_marked_stale": True,
    }


@router.get("/vacancies/{vacancy_id}/requirements")
def get_vacancy_requirements(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    assert_vacancy_access(db, vacancy_id, principal)
    rows = db.execute(
        text("""
            SELECT id, vacancy_id, version_no, status, criteria, approved_by, approved_at, created_at
            FROM job_requirement_versions
            WHERE vacancy_id = :vid AND hospital_id = :hid
            ORDER BY version_no DESC
        """),
        {"vid": vacancy_id, "hid": principal.hospital_id},
    ).mappings().all()

    versions = [_format_requirement_version(dict(r)) for r in rows]
    approved = next((v for v in versions if v["status"] == "approved"), None)
    draft = next((v for v in versions if v["status"] == "draft"), None)

    return {
        "vacancy_id": str(vacancy_id),
        "approved": approved,
        "draft": draft,
        "versions": versions,
    }


@router.post("/vacancies/{vacancy_id}/requirements/suggest")
def suggest_vacancy_requirements(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    vacancy = assert_vacancy_access(db, vacancy_id, principal)
    full_row = db.execute(
        text("""
            SELECT title, description, qualifications, experience_required, department
            FROM jobs
            WHERE id = :vid AND hospital_id = :hid
        """),
        {"vid": vacancy_id, "hid": principal.hospital_id},
    ).mappings().first()

    combined = " ".join(
        str(full_row.get(k) or "")
        for k in ("title", "description", "qualifications", "experience_required", "department")
    ) if full_row else str(vacancy.get("title") or "")
    lower = combined.lower()

    known_skills = [
        "Python", "SQL", "PostgreSQL", "FHIR", "HL7", "ETL", "Docker", "FastAPI",
        "ICU Care", "Ventilator Management", "Medication Administration", "Patient Triage",
        "Emergency Care", "EMR Documentation", "MRI Operations", "CT Scanning",
        "Radiology Safety", "Clinical Pharmacy", "Dispensing", "Infection Control",
        "Data Quality", "Healthcare Analytics", "Power BI", "Spark",
    ]
    found_skills = [s for s in known_skills if re.search(rf"\b{re.escape(s.lower())}\b", lower)]
    mandatory_skills = found_skills[:4] if found_skills else [str(vacancy.get("title") or "Clinical Competency")]
    preferred_skills = found_skills[4:8]

    exp_match = re.search(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)", lower)
    min_exp = float(exp_match.group(1)) if exp_match else 2.0

    quals_raw = str((full_row or {}).get("qualifications") or "").strip()
    qualifications = [q.strip() for q in re.split(r"[,;/\n]+", quals_raw) if q.strip()][:4]

    cert_patterns = ["BLS", "ACLS", "RN", "MBBS", "MD", "B.Pharm", "PharmD", "HIPAA", "NABH", "PALS"]
    certifications = [c for c in cert_patterns if re.search(rf"\b{re.escape(c.lower())}\b", lower)]

    return {
        "vacancy_id": str(vacancy_id),
        "suggestion": {
            "mandatory_skills": mandatory_skills,
            "preferred_skills": preferred_skills,
            "min_experience_years": min_exp,
            "qualifications": qualifications,
            "certifications": certifications,
            "weights": {
                "mandatory_skills": 45,
                "preferred_skills": 15,
                "experience": 20,
                "qualifications": 10,
                "certifications": 10,
            },
        },
        "notice": "Suggested criteria are advisory and must be reviewed and explicitly approved by HR before matching.",
    }


@router.put("/vacancies/{vacancy_id}/requirements/draft", status_code=201)
def save_requirements(vacancy_id: UUID, payload: dict, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    assert_vacancy_access(db,vacancy_id,principal)
    criteria = _normalize_requirements_payload(payload)
    version=(db.execute(text("SELECT COALESCE(MAX(version_no),0)+1 FROM job_requirement_versions WHERE vacancy_id=:id"), {"id":vacancy_id}).scalar_one())
    vid=uuid4()
    row = db.execute(
        text("""
            INSERT INTO job_requirement_versions(id,vacancy_id,hospital_id,version_no,status,criteria)
            VALUES(:id,:vid,:hid,:v,'draft',CAST(:criteria AS jsonb))
            RETURNING id, vacancy_id, version_no, status, criteria, approved_by, approved_at, created_at
        """),
        {"id":vid,"vid":vacancy_id,"hid":principal.hospital_id,"v":version,"criteria":json.dumps(criteria)},
    ).mappings().first()
    db.execute(text("UPDATE candidate_job_matches SET status='stale' WHERE vacancy_id=:id"), {"id":vacancy_id})
    # Every requirement draft invalidates any previously generated vacancy ranking.
    db.execute(text("DELETE FROM candidate_rankings WHERE vacancy_id=:id"), {"id":vacancy_id}); db.commit()
    formatted = _format_requirement_version(dict(row))
    return {
        "requirement_version_id": str(vid),
        "version_no": version,
        "status": "draft",
        "requirements": criteria,
        "draft": formatted,
    }


@router.post("/vacancies/{vacancy_id}/requirements/{version_id}/approve")
def approve_requirements(vacancy_id: UUID, version_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    assert_vacancy_access(db,vacancy_id,principal)
    result=db.execute(text("UPDATE job_requirement_versions SET status='approved',approved_by=:uid,approved_at=now() WHERE id=:id AND vacancy_id=:vid AND hospital_id=:hid AND status='draft' RETURNING id,vacancy_id,version_no,status,criteria,approved_by,approved_at,created_at"), {"uid":principal.user_id,"id":version_id,"vid":vacancy_id,"hid":principal.hospital_id}).mappings().first()
    if not result: raise HTTPException(404,"Draft requirement version not found")
    db.execute(text("UPDATE candidate_job_matches SET status='stale' WHERE vacancy_id=:id AND requirement_version_id<>:rid"), {"id":vacancy_id,"rid":version_id})
    db.commit()
    return {
        "requirement_version_id": str(result["id"]),
        "version_no": result["version_no"],
        "status": "approved",
        "approved": _format_requirement_version(dict(result)),
    }


@router.post("/applications/{application_id}/match")
def match_application(
    application_id: UUID,
    requirement_version_id: UUID | None = Query(default=None),
    db: Session=Depends(get_db),
    principal: Principal=Depends(require_hr),
):
    app=assert_application_access(db,application_id,principal,allow_candidate=False)
    if requirement_version_id is not None:
        req=db.execute(text("SELECT * FROM job_requirement_versions WHERE id=:id AND vacancy_id=:vid AND hospital_id=:hid AND status='approved'"), {"id":requirement_version_id,"vid":app["job_id"],"hid":principal.hospital_id}).mappings().first()
    else:
        req=db.execute(text("SELECT * FROM job_requirement_versions WHERE vacancy_id=:vid AND hospital_id=:hid AND status='approved' ORDER BY version_no DESC LIMIT 1"), {"vid":app["job_id"],"hid":principal.hospital_id}).mappings().first()
    if not req: raise HTTPException(409,"Approved requirement version is required")
    resolved_version_id = req["id"]
    profile=db.execute(text("SELECT extracted_json FROM resume_parsing_results p JOIN candidate_resumes r ON r.id=p.resume_id WHERE r.application_id=:aid ORDER BY p.processed_at DESC LIMIT 1"), {"aid":application_id}).scalar()
    if not profile: raise HTTPException(409,"Resume profile is not available")
    if isinstance(profile, str):
        profile = json.loads(profile)
    profile=profile.get("profile",profile)
    score=calculate_match(profile,req["criteria"])
    vector_similarity=calculate_vector_similarity(db,application_id,req["criteria"])
    component_scores={
        **score["component_scores"],
        "vector_similarity": vector_similarity,
    }
    mid=uuid4()
    db.execute(text("INSERT INTO candidate_job_matches(id,application_id,vacancy_id,requirement_version_id,algorithm_version,total_score,component_scores,gaps,warnings,status) VALUES(:id,:aid,:vid,:rid,:alg,:score,CAST(:components AS jsonb),CAST(:gaps AS jsonb),CAST(:warnings AS jsonb),'calculated')"), {"id":mid,"aid":application_id,"vid":app["job_id"],"rid":resolved_version_id,"alg":score["algorithm_version"],"score":score["score"],"components":json.dumps(component_scores),"gaps":json.dumps({"missing_mandatory":score["missing_mandatory"],"partial_or_unknown":score["partial_or_unknown"],"matched":score["matched_requirements"]}),"warnings":json.dumps(score["warnings"])})
    db.commit(); return {"match_id":str(mid),"requirement_version_id":str(resolved_version_id),**score,"vector_similarity":vector_similarity}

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
    sid=uuid4(); db.execute(text("INSERT INTO candidate_screenings(id,application_id,template_id,status,answers) VALUES(:id,:aid,:tid,'invited','{}'::jsonb)"), {"id":sid,"aid":application_id,"tid":template_id})
    sc_meta = db.execute(text("""
        SELECT c.user_id AS candidate_user_id, j.title AS job_title
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        JOIN jobs j ON j.id = a.job_id
        WHERE a.id = :aid
    """), {"aid": application_id}).mappings().first()
    if sc_meta and sc_meta["candidate_user_id"]:
        notify_screening_invite(db, sc_meta["candidate_user_id"], sid, sc_meta["job_title"] or "your application")
    db.commit()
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
    previous_answers=row["answers"] or {}
    merged={**previous_answers,**payload.answers}
    status="submitted" if payload.submit else "in_progress"
    eval_result=evaluate_answers(row["questions"],merged) if payload.submit else None
    if payload.submit and eval_result and eval_result.get("status")=="incomplete": status="incomplete"
    db.execute(text("""
        UPDATE candidate_screenings
        SET answers=CAST(:answers AS jsonb),
            status=:status,
            submitted_at=CASE WHEN :submit AND :status <> 'incomplete' THEN now() ELSE submitted_at END,
            evaluated_at=CASE WHEN :submit AND :has_eval THEN now() ELSE evaluated_at END,
            evaluation=CAST(:evaluation AS jsonb)
        WHERE id=:id
    """), {
        "answers":json.dumps(merged),
        "status":status,
        "submit":payload.submit,
        "has_eval":eval_result is not None,
        "evaluation":json.dumps(eval_result) if eval_result else None,
        "id":screening_id,
    })
    db.execute(text("""
        INSERT INTO recruitment_audit_logs
            (id, hospital_id, actor_user_id, entity_type, entity_id, action, before_state, after_state, reason)
        VALUES
            (gen_random_uuid(), :hid, :uid, 'screening', :sid, :action,
             CAST(:before AS jsonb), CAST(:after AS jsonb), :reason)
    """), {
        "hid": app["hospital_id"],
        "uid": principal.user_id,
        "sid": screening_id,
        "action": "responses_submitted" if payload.submit else "responses_saved",
        "before": json.dumps({"status": row["status"], "answers": previous_answers}),
        "after": json.dumps({"status": status, "answers": merged}),
        "reason": "Candidate submitted screening responses" if payload.submit else "Candidate saved screening progress",
    })
    if payload.submit:
        sub_meta = db.execute(text("""
            SELECT c.full_name AS candidate_name, j.title AS job_title
            FROM applications a
            JOIN candidates c ON c.id = a.candidate_id
            JOIN jobs j ON j.id = a.job_id
            WHERE a.id = :aid
        """), {"aid": row["application_id"]}).mappings().first()
        notify_hospital_hr(
            db,
            app["hospital_id"],
            "screening_submitted",
            f"Screening submitted: {(sub_meta['candidate_name'] if sub_meta else 'Candidate')}",
            f"Screening responses submitted for {(sub_meta['job_title'] if sub_meta else 'vacancy')} ({status}).",
            entity_type="screening",
            entity_id=screening_id,
        )
    db.commit()
    return {"screening_id":str(screening_id),"status":status,"evaluation":eval_result if principal.is_hr else None}

@router.post("/screenings/{screening_id}/evaluate")
def evaluate_screening(screening_id: UUID, db: Session=Depends(get_db), principal: Principal=Depends(require_hr)):
    row=db.execute(text("SELECT s.*,t.questions FROM candidate_screenings s JOIN screening_templates t ON t.id=s.template_id JOIN applications a ON a.id=s.application_id JOIN jobs j ON j.id=a.job_id WHERE s.id=:id AND j.hospital_id=:hid"), {"id":screening_id,"hid":principal.hospital_id}).mappings().first()
    if not row: raise HTTPException(404,"Screening not found")
    result=evaluate_answers(row["questions"],row["answers"] or {})
    db.execute(text("UPDATE candidate_screenings SET evaluation=CAST(:e AS jsonb),status=:s,evaluated_at=now() WHERE id=:id"), {"e":json.dumps(result),"s":result["status"],"id":screening_id}); db.commit()
    return result


@router.post("/screenings/{screening_id}/override")
def override_screening_evaluation(
    screening_id: UUID,
    payload: ScreeningOverrideRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    row = db.execute(
        text("""
            SELECT s.id, s.application_id, s.status, s.evaluation
            FROM candidate_screenings s
            JOIN applications a ON a.id = s.application_id
            JOIN jobs j ON j.id = a.job_id
            WHERE s.id = :id AND j.hospital_id = :hid
        """),
        {"id": screening_id, "hid": principal.hospital_id},
    ).mappings().first()

    if not row:
        raise HTTPException(404, "Screening not found")

    prev_eval = row["evaluation"]
    if isinstance(prev_eval, str):
        try:
            prev_eval = json.loads(prev_eval)
        except (TypeError, ValueError):
            prev_eval = {}
    prev_eval = dict(prev_eval) if isinstance(prev_eval, dict) else {}

    original_snapshot = prev_eval.get("original_evaluation") or {
        k: v for k, v in prev_eval.items() if k != "hr_override"
    }

    actor_name = _get_actor_display_name(db, principal.user_id)
    hr_override = {
        "overridden_score": payload.overridden_score,
        "overridden_outcome": payload.overridden_outcome,
        "reason": payload.reason,
        "overridden_by": actor_name,
        "overridden_by_user_id": str(principal.user_id),
        "overridden_at": datetime.now(timezone.utc).isoformat(),
    }

    updated_eval = {
        **prev_eval,
        "status": "completed",
        "decision": payload.overridden_outcome,
        "human_review_required": False,
        "original_evaluation": original_snapshot,
        "hr_override": hr_override,
    }
    if payload.overridden_score is not None:
        updated_eval["score"] = payload.overridden_score

    db.execute(
        text("""
            UPDATE candidate_screenings
            SET evaluation = CAST(:e AS jsonb),
                status = 'completed',
                evaluated_at = COALESCE(evaluated_at, now())
            WHERE id = :id
        """),
        {"e": json.dumps(updated_eval, default=str), "id": screening_id},
    )

    db.execute(
        text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type, entity_id, action, before_state, after_state, reason)
            VALUES
                (gen_random_uuid(), :hid, :uid, 'screening', :sid, 'hr_override',
                 CAST(:before AS jsonb), CAST(:after AS jsonb), :reason)
        """),
        {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "sid": screening_id,
            "before": json.dumps(original_snapshot, default=str),
            "after": json.dumps(hr_override, default=str),
            "reason": payload.reason,
        },
    )
    db.commit()
    return {
        "success": True,
        "screening_id": str(screening_id),
        "status": "completed",
        "hr_override": hr_override,
        "evaluation": updated_eval,
    }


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
    db.execute(text("UPDATE applications SET status=CASE WHEN :d='advance' THEN 'shortlisted' WHEN :d='select' THEN 'selected' WHEN :d='not_advanced' THEN 'rejected' WHEN :d IN ('hold','request_info') THEN 'under_review' ELSE status END,updated_at=now() WHERE id=:aid"), {"d":payload.decision,"aid":application_id})
    dec_meta = db.execute(text("""
        SELECT c.user_id AS candidate_user_id, a.status
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        WHERE a.id = :aid
    """), {"aid": application_id}).mappings().first()
    if dec_meta and dec_meta["candidate_user_id"]:
        notify_application_update(db, dec_meta["candidate_user_id"], application_id, dec_meta["status"])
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

        iv_meta = db.execute(text("""
            SELECT c.user_id AS candidate_user_id, c.full_name AS candidate_name, j.title AS job_title
            FROM applications a
            JOIN candidates c ON c.id = a.candidate_id
            JOIN jobs j ON j.id = a.job_id
            WHERE a.id = :aid
        """), {"aid": payload.application_id}).mappings().first()
        when_label = scheduled_at.strftime("%d %b %Y %H:%M UTC")
        if iv_meta and iv_meta["candidate_user_id"]:
            notify_interview_scheduled(
                db,
                iv_meta["candidate_user_id"],
                interview_id,
                iv_meta["job_title"] or "your application",
                when_text=when_label,
                mode=payload.interview_mode,
            )
        notify_hospital_hr(
            db,
            principal.hospital_id,
            "interview_scheduled",
            f"Interview scheduled: {(iv_meta['candidate_name'] if iv_meta else 'Candidate')} ({(iv_meta['job_title'] if iv_meta else 'Vacancy')})",
            f"{payload.interview_round} on {when_label} ({payload.interview_mode}).",
            entity_type="interview",
            entity_id=interview_id,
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
    rs_meta = db.execute(text("""
        SELECT c.user_id AS candidate_user_id, j.title AS job_title
        FROM hros_interviews i
        JOIN applications a ON a.id = i.application_id
        JOIN candidates c ON c.id = a.candidate_id
        JOIN jobs j ON j.id = a.job_id
        WHERE i.id = :id
    """), {"id": interview_id}).mappings().first()
    if rs_meta and rs_meta["candidate_user_id"]:
        create_notification(
            db,
            rs_meta["candidate_user_id"],
            "interview_rescheduled",
            f"Interview rescheduled for {rs_meta['job_title']}",
            f"New time: {scheduled_at.strftime('%d %b %Y %H:%M UTC')}. Reason: {reason}",
            entity_type="interview",
            entity_id=interview_id,
        )
    db.commit(); return {"interview_id":str(interview_id),"status":"rescheduled","scheduled_at":scheduled_at}
