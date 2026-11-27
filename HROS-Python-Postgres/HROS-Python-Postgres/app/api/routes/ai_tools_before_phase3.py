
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
            WHERE cr.id = :id AND cr.hospital_id = :hid
        """),
        {"id": resume_id, "hid": principal.hospital_id},
    ).mappings().first()

    if not resume:
        raise HTTPException(404, "Resume not found")

    if _has_ai_key():
        job = enqueue(
            db,
            "ai_resume_parse",
            {"resume_id": str(resume_id), "enhanced": True},
            f"ai-resume-parse:{resume_id}",
            settings.worker_max_attempts,
        )

        db.execute(
            text("UPDATE candidate_resumes SET status='queued' WHERE id=:id"),
            {"id": resume_id},
        )
        db.commit()

        return {
            "resume_id": str(resume_id),
            "job_id": str(job),
            "mode": "ai_enhanced",
            "status": "queued",
        }

    job = enqueue(
        db,
        "resume_parse",
        {"resume_id": str(resume_id)},
        f"resume-parse:{resume_id}",
        settings.worker_max_attempts,
    )

    db.execute(
        text("UPDATE candidate_resumes SET status='queued' WHERE id=:id"),
        {"id": resume_id},
    )
    db.commit()

    return {
        "resume_id": str(resume_id),
        "job_id": str(job),
        "mode": "basic",
        "status": "queued",
    }


# ---------------------------------------------------------------------------
# Generate Screening Questions
# ---------------------------------------------------------------------------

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

    if settings.gemini_api_key:
        try:
            prompt = (
                f"Generate 8 structured screening questions for a "
                f"'{vac['title']}' role.\n"
                f"Requirements context: "
                f"{json.dumps(req) if req else 'general healthcare role'}\n"
                "Return JSON array: "
                "[{id, text, answer_type "
                "(short_text|yes_no|numeric|long_text), "
                "required, options (if MCQ), max_score}]"
            )

            raw = _gemini_generate_text(prompt)

            if raw.startswith("```"):
                raw = raw.split("```", 2)[1]
                if raw.lstrip().startswith("json"):
                    raw = raw.lstrip()[4:]

            questions = json.loads(raw.strip())

            if not isinstance(questions, list):
                raise ValueError("Gemini screening questions must be a JSON array")

            return {
                "vacancy_id": str(vacancy_id),
                "questions": questions,
                "source": "gemini",
            }

        except Exception:
            logger.exception(
                "Gemini screening question generation failed for vacancy %s",
                vacancy_id,
            )

    # Static fallback questions
    questions = [
        {
            "id": "q1",
            "text": f"Why are you interested in this {vac['title']} role?",
            "answer_type": "long_text",
            "required": True,
            "options": [],
            "max_score": 5,
        },
        {
            "id": "q2",
            "text": "How many years of relevant experience do you have?",
            "answer_type": "numeric",
            "required": True,
            "options": [],
            "max_score": 5,
        },
        {
            "id": "q3",
            "text": "Do you hold all the required qualifications for this position?",
            "answer_type": "yes_no",
            "required": True,
            "options": [],
            "max_score": 5,
        },
        {
            "id": "q4",
            "text": "Describe a challenging situation in your previous role and how you resolved it.",
            "answer_type": "long_text",
            "required": True,
            "options": [],
            "max_score": 5,
        },
        {
            "id": "q5",
            "text": "What is your preferred employment type?",
            "answer_type": "multiple_choice",
            "required": True,
            "options": ["Full-time", "Part-time", "Contract"],
            "max_score": 5,
        },
        {
            "id": "q6",
            "text": "Are you available to start within 4 weeks?",
            "answer_type": "yes_no",
            "required": True,
            "options": [],
            "max_score": 5,
        },
        {
            "id": "q7",
            "text": "Describe your key technical skills relevant to this role.",
            "answer_type": "long_text",
            "required": True,
            "options": [],
            "max_score": 5,
        },
        {
            "id": "q8",
            "text": "Do you have experience working in a hospital or healthcare environment?",
            "answer_type": "yes_no",
            "required": False,
            "options": [],
            "max_score": 5,
        },
    ]

    return {
        "vacancy_id": str(vacancy_id),
        "questions": questions,
        "source": "static",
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

    summary_text = None
    source = "static"

    if settings.gemini_api_key:
        try:
            prompt = (
                f"Summarise this screening for '{row['candidate_name']}' "
                f"applying for '{row['job_title']}'.\n"
                f"Questions: {json.dumps(row['questions'])}\n"
                f"Answers: {json.dumps(row['answers'])}\n"
                "Write a 3-sentence HR-ready summary covering: "
                "strengths, concerns, and overall suitability."
            )

            summary_text = _gemini_generate_text(prompt)
            source = "gemini"

        except Exception:
            logger.exception(
                "Gemini screening summary failed for screening %s",
                screening_id,
            )

    if not summary_text:
        eval_data = row["evaluation"] or {}

        summary_text = (
            f"Screening for {row['candidate_name']} "
            f"(Job: {row['job_title']}). "
            f"Status: {row['status']}. "
            f"Evaluation score: {eval_data.get('score', 'N/A')}. "
            "Please review the full answers for a detailed assessment."
        )

    # Store summary in audit log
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
                "source": source,
            }),
        },
    )

    db.commit()

    return {
        "screening_id": str(screening_id),
        "summary": summary_text,
        "source": source,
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
            SELECT c.full_name, j.title AS job_title
            FROM applications a
            JOIN candidates c ON c.id = a.candidate_id
            JOIN jobs j ON j.id = a.job_id
            WHERE a.id = :aid
        """),
        {"aid": application_id},
    ).mappings().first()

    if not cand:
        raise HTTPException(404, "Candidate application not found")

    summary_text = None
    source = "static"

    if settings.gemini_api_key:
        try:
            prompt = (
                f"Generate a 4-sentence HR assessment for "
                f"'{cand['full_name']}' applying for '{cand['job_title']}'.\n"
                f"Resume profile: "
                f"{json.dumps(resume_profile) if resume_profile else 'Not available'}\n"
                f"Match score: "
                f"{dict(match) if match else 'Not calculated'}\n"
                "Cover: overall fit, strengths, gaps, and hiring recommendation."
            )

            summary_text = _gemini_generate_text(prompt)
            source = "gemini"

        except Exception:
            logger.exception(
                "Gemini candidate summary failed for application %s",
                application_id,
            )

    if not summary_text:
        score = (
            float(match["total_score"])
            if match and match["total_score"] is not None
            else None
        )

        summary_text = (
            f"Candidate: {cand['full_name']} | "
            f"Role: {cand['job_title']}. "
            f"Match score: "
            f"{f'{score:.1f}%' if score is not None else 'Not calculated'}. "
            "Resume parsed. Human review recommended before making a final decision."
        )

    # Store summary in audit log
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
                "source": source,
            }),
        },
    )

    db.commit()

    return {
        "application_id": str(application_id),
        "summary": summary_text,
        "source": source,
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
