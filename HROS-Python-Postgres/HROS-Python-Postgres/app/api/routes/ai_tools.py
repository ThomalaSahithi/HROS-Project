
import json
import logging
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import require_hr, Principal
from app.core.config import settings
from app.api.deps import assert_application_access, assert_vacancy_access
from app.services.queue import enqueue
from app.services.resume_parser import parse_resume
from app.services.queue import enqueue
from app.services.ai_provider import get_ai_provider
from app.services.ai_screening import (
    generate_screening_questions as build_screening_questions,
    validate_screening_questions,
    generate_screening_summary,
    generate_candidate_summary,
)
router = APIRouter()
logger = logging.getLogger(__name__)


def _has_ai_key() -> bool:
    return bool(settings.gemini_api_key or settings.openai_api_key)


def _gemini_generate_text(prompt: str) -> str:
    """Generate text using the current Google Gen AI SDK."""
    from google import genai

    if not settings.gemini_api_key:
        raise ValueError("GEMINI_API_KEY is not configured")

    client = genai.Client(api_key=settings.gemini_api_key)

    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
    )

    result = (response.text or "").strip()

    if not result:
        raise ValueError("Gemini returned an empty response")

    return result


# ---------------------------------------------------------------------------
# AI Resume Parsing
# ---------------------------------------------------------------------------


@router.post("/ai/parse-resume/{resume_id}")
def ai_parse_resume(
    resume_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    resume = db.execute(
        text("""
            SELECT cr.id, cr.application_id, cr.hospital_id,
                   cr.storage_path, cr.filename, cr.status
            FROM candidate_resumes cr
            WHERE cr.id = :id
              AND cr.hospital_id = :hid
        """),
        {
            "id": resume_id,
            "hid": principal.hospital_id,
        },
    ).mappings().first()

    if not resume:
        raise HTTPException(404, "Resume not found")

    if not settings.enable_ai_resume_parse or not _has_ai_key():
        raise HTTPException(
            503,
            "AI resume parsing is not enabled or no AI key is configured",
        )

    job = enqueue(
        db,
        "ai_resume_parse",
        {
            "resume_id": str(resume_id),
            "enhanced": True,
        },
        f"ai-resume-parse-reprocess:{resume_id}:parser-fix-2",
        settings.worker_max_attempts,
    )

    db.execute(
        text("""
            UPDATE candidate_resumes
            SET status = 'queued'
            WHERE id = :id
        """),
        {"id": resume_id},
    )

    db.commit()

    return {
        "resume_id": str(resume_id),
        "job_id": str(job),
        "mode": "ai_enhanced",
        "status": "queued",
    }


@router.post("/ai/generate-questions/{vacancy_id}")
def generate_screening_questions(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    vac = assert_vacancy_access(db, vacancy_id, principal)

    req = db.execute(
        text("""
            SELECT criteria
            FROM job_requirement_versions
            WHERE vacancy_id = :vid AND status = 'approved'
            ORDER BY version_no DESC
            LIMIT 1
        """),
        {"vid": vacancy_id},
    ).scalar()

    # Normalize approved requirements for the AI service.
    if isinstance(req, list):
        requirements = req
    elif isinstance(req, dict):
        items = (
            req.get("requirements")
            or req.get("criteria")
            or req.get("items")
        )
        if isinstance(items, list):
            requirements = items
        else:
            requirements = [
                {"name": str(key), "value": str(value)}
                for key, value in req.items()
            ]
    else:
        requirements = []

    provider = get_ai_provider()

    questions = []
    if provider.provider_name != "deterministic":
        questions = build_screening_questions(
            job_title=str(vac["title"]),
            job_description=str(vac.get("description") or ""),
            requirements=requirements,
            provider=provider,
            db=db,
            vacancy_id=str(vacancy_id),
            hospital_id=str(principal.hospital_id),
        )

    source = provider.provider_name

    # Safe fallback when AI is unavailable or its output fails validation.
    if not questions:
        req_labels = []
        for item in requirements[:3]:
            if isinstance(item, dict):
                val = str(item.get("value") or item.get("name") or "").strip()
                if val:
                    req_labels.append(val)
            elif str(item).strip():
                req_labels.append(str(item).strip())
        primary_req = req_labels[0] if req_labels else "the core clinical and operational requirements of this role"
        secondary_req = req_labels[1] if len(req_labels) > 1 else "patient safety, quality standards, and hospital protocols"
        role_title = str(vac["title"])

        questions = [
            {
                "id": "q1",
                "text": f"What draws you to this {role_title} position, and how does your background prepare you for our hospital team?",
                "answer_type": "long_text",
                "required": True,
                "options": [],
                "rubric": {"guidance": "Look for clear motivation, alignment with hospital care standards, and relevant background."},
                "max_score": 5,
            },
            {
                "id": "q2",
                "text": f"How many years of hands-on experience do you have directly relevant to {role_title} responsibilities?",
                "answer_type": "numeric",
                "required": True,
                "options": [],
                "rubric": {"guidance": "Verify years reported match vacancy experience criteria and resume timeline."},
                "max_score": 5,
            },
            {
                "id": "q3",
                "text": f"Describe your practical experience and credentials related to {primary_req}.",
                "answer_type": "long_text",
                "required": True,
                "options": [],
                "rubric": {"guidance": f"Check for specific examples demonstrating competence in {primary_req}."},
                "max_score": 5,
            },
            {
                "id": "q4",
                "text": f"Share an example of how you upheld {secondary_req} during a high-pressure or complex situation.",
                "answer_type": "long_text",
                "required": True,
                "options": [],
                "rubric": {"guidance": "Assess structured problem-solving, communication, and adherence to safety/quality procedures."},
                "max_score": 5,
            },
            {
                "id": "q5",
                "text": "Which employment arrangement are you applying for?",
                "answer_type": "multiple_choice",
                "required": True,
                "options": ["Full-time", "Part-time", "Contract / Locum"],
                "rubric": {"guidance": "Confirm availability matches the vacancy's employment type."},
                "max_score": 5,
            },
            {
                "id": "q6",
                "text": "Are you available to work the required shift pattern (including rotations, weekends, or on-call duties if applicable)?",
                "answer_type": "yes_no",
                "required": True,
                "options": [],
                "rubric": {"guidance": "Confirm schedule compatibility with department staffing needs."},
                "max_score": 5,
            },
            {
                "id": "q7",
                "text": "Which key technical, clinical, or operational skills would you bring to this team on day one?",
                "answer_type": "long_text",
                "required": True,
                "options": [],
                "rubric": {"guidance": "Look for job-relevant skills that can be verified during credential checks and interview."},
                "max_score": 5,
            },
        ]

        # Validate fallback questions through the same schema rules.
        questions = validate_screening_questions(questions)
        for question in questions:
            question["source"] = "static"
            question["human_review_required"] = True

        source = "static"

    return {
        "vacancy_id": str(vacancy_id),
        "questions": questions,
        "source": source,
        "human_review_required": True,
    }




# ---------------------------------------------------------------------------
# Screening Summary
# ---------------------------------------------------------------------------


@router.post("/ai/screening-summary/{screening_id}")
def screening_summary(
    screening_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    row = db.execute(
        text("""
            SELECT s.id, s.answers, s.evaluation, s.status,
                   t.questions, a.job_id,
                   j.hospital_id, j.title AS job_title,
                   c.full_name AS candidate_name
            FROM candidate_screenings s
            JOIN screening_templates t ON t.id = s.template_id
            JOIN applications a ON a.id = s.application_id
            JOIN jobs j ON j.id = a.job_id
            JOIN candidates c ON c.id = a.candidate_id
            WHERE s.id = :id AND j.hospital_id = :hid
        """),
        {"id": screening_id, "hid": principal.hospital_id},
    ).mappings().first()

    if not row:
        raise HTTPException(404, "Screening not found")

    provider = get_ai_provider()

    answers = row["answers"] if isinstance(row["answers"], dict) else {}
    questions = row["questions"] if isinstance(row["questions"], list) else []

    summary_result = generate_screening_summary(
        candidate_name=row["candidate_name"],
        job_title=row["job_title"],
        answers=answers,
        questions=questions,
        provider=provider,
        db=db,
        screening_id=str(screening_id),
        hospital_id=str(principal.hospital_id),
    )

    source = provider.provider_name
    summary_text = summary_result["summary"]

    # Preserve the existing recruitment audit log.
    db.execute(
        text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type,
                 entity_id, action, after_state)
            VALUES (
                gen_random_uuid(), :hid, :uid,
                'screening', :sid, 'ai_summary',
                CAST(:state AS jsonb)
            )
        """),
        {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "sid": screening_id,
            "state": json.dumps({
                "summary": summary_text,
                "details": summary_result,
                "source": source,
            }),
        },
    )

    db.commit()

    return {
        "screening_id": str(screening_id),
        "summary": summary_text,
        "details": summary_result,
        "source": source,
        "human_review_required": True,
    }


# ---------------------------------------------------------------------------
# Candidate Summary
# ---------------------------------------------------------------------------

@router.post("/ai/candidate-summary/{application_id}")
def candidate_summary(
    application_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    app = assert_application_access(
        db,
        application_id,
        principal,
        allow_candidate=False,
    )

    # Gather resume data
    resume_profile = db.execute(
        text("""
            SELECT rpr.extracted_json
            FROM candidate_resumes cr
            LEFT JOIN LATERAL (
                SELECT extracted_json
                FROM resume_parsing_results
                WHERE resume_id = cr.id
                ORDER BY processed_at DESC
                LIMIT 1
            ) rpr ON true
            WHERE cr.application_id = :aid
            ORDER BY cr.uploaded_at DESC
            LIMIT 1
        """),
        {"aid": application_id},
    ).scalar()

    # Gather candidate match data
    match = db.execute(
        text("""
            SELECT total_score, component_scores, gaps
            FROM candidate_job_matches
            WHERE application_id = :aid
              AND status = 'calculated'
            ORDER BY created_at DESC
            LIMIT 1
        """),
        {"aid": application_id},
    ).mappings().first()

    # Gather candidate and job details
    cand = db.execute(
        text("""
            SELECT c.id AS candidate_id,
       c.full_name,
       j.title AS job_title
            FROM applications a
            JOIN candidates c ON c.id = a.candidate_id
            JOIN jobs j ON j.id = a.job_id
            WHERE a.id = :aid
        """),
        {"aid": application_id},
    ).mappings().first()

    if not cand:
        raise HTTPException(404, "Candidate application not found")

    
    # Extract the parsed resume profile.
    extracted = resume_profile if isinstance(resume_profile, dict) else {}

    if isinstance(extracted.get("profile"), dict):
        profile = extracted["profile"]
    else:
        profile = extracted

    provider = get_ai_provider()

    summary_result = generate_candidate_summary(
        profile=profile,
        job_title=cand["job_title"],
        provider=provider,
        db=db,
        candidate_id=str(cand["candidate_id"]),
        hospital_id=str(principal.hospital_id),
    )

    summary_text = summary_result["overall_summary"]
    source = provider.provider_name

    # Keep matching information separate from resume claims.
    match_context = None

    if match:
        match_context = {
            "total_score": (
                float(match["total_score"])
                if match["total_score"] is not None
                else None
            ),
            "component_scores": match["component_scores"],
            "gaps": match["gaps"],
        }

    # Preserve the existing recruitment audit log.
    db.execute(
        text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type,
                 entity_id, action, after_state)
            VALUES (
                gen_random_uuid(), :hid, :uid,
                'application', :aid, 'ai_candidate_summary',
                CAST(:state AS jsonb)
            )
        """),
        {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "aid": application_id,
            "state": json.dumps({
                "summary": summary_text,
                "details": summary_result,
                "match_context": match_context,
                "source": source,
            }),
        },
    )

    db.commit()

    return {
        "application_id": str(application_id),
        "summary": summary_text,
        "details": summary_result,
        "match_context": match_context,
        "source": source,
        "human_review_required": True,
    }

# ---------------------------------------------------------------------------
# AI Logs
# ---------------------------------------------------------------------------

@router.get("/ai/logs")
def ai_logs(
    limit: int = 50,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    rows = db.execute(
        text("""
            SELECT id, entity_type, entity_id, action,
                   after_state, created_at
            FROM recruitment_audit_logs
            WHERE hospital_id = :hid
              AND action IN (
                  'ai_summary',
                  'ai_candidate_summary',
                  'ai_parse'
              )
            ORDER BY created_at DESC
            LIMIT :limit
        """),
        {
            "hid": principal.hospital_id,
            "limit": limit,
        },
    ).mappings().all()

    return {"data": [dict(r) for r in rows]}


# ---------------------------------------------------------------------------
# Convenience body-based endpoints
# Called from application_detail.html JavaScript
# ---------------------------------------------------------------------------

from pydantic import BaseModel as _BaseModel
from typing import Optional as _Optional


class _AppIdBody(_BaseModel):
    application_id: UUID


class _VacIdBody(_BaseModel):
    vacancy_id: _Optional[UUID] = None
    application_id: _Optional[UUID] = None


@router.post("/ai/screening-summary")
def screening_summary_by_application(
    payload: _AppIdBody,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    """Resolve the latest screening from application_id, then summarise."""

    screening = db.execute(
        text("""
            SELECT s.id
            FROM candidate_screenings s
            JOIN applications a ON a.id = s.application_id
            JOIN jobs j ON j.id = a.job_id
            WHERE s.application_id = :aid
              AND j.hospital_id = :hid
            ORDER BY s.submitted_at DESC NULLS LAST
            LIMIT 1
        """),
        {
            "aid": payload.application_id,
            "hid": principal.hospital_id,
        },
    ).mappings().first()

    if not screening:
        return {
            "application_id": str(payload.application_id),
            "summary": (
                "No screening found for this application yet. "
                "Send a screening questionnaire first."
            ),
            "source": "none",
        }

    return screening_summary(screening["id"], db, principal)


@router.post("/ai/generate-questions")
def generate_questions_by_application(
    payload: _AppIdBody,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    """Resolve vacancy from application_id, then generate questions."""

    app = db.execute(
        text("""
            SELECT a.job_id
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            WHERE a.id = :aid
              AND j.hospital_id = :hid
        """),
        {
            "aid": payload.application_id,
            "hid": principal.hospital_id,
        },
    ).mappings().first()

    if not app:
        raise HTTPException(
            404,
            "Application not found or access denied",
        )

    return generate_screening_questions(
        app["job_id"],
        db,
        principal,
    )
