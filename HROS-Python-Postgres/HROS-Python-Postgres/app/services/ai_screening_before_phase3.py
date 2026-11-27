"""
AI screening assistance service for HROS.

Provides:
- generate_screening_questions(): AI-generated interview questions per job.
- generate_screening_summary():   AI summary of a completed screening session.
- generate_candidate_summary():   AI profile summary for a candidate.

All outputs include human_review_required: True and an ai_disclaimer.
AI assists HR professionals; it does NOT make final hiring decisions.
"""
from __future__ import annotations

import logging
import time
import uuid
from typing import Any

from app.services.ai_provider import AIProvider, ai_log_to_db

logger = logging.getLogger(__name__)

_AI_DISCLAIMER = (
    "This AI-generated content is provided to assist HR professionals in their "
    "evaluation process. It does NOT constitute a hiring decision or recommendation. "
    "All final decisions must be made by qualified HR personnel in accordance with "
    "applicable employment law and organisational policy."
)

# ---------------------------------------------------------------------------
# generate_screening_questions
# ---------------------------------------------------------------------------

_QUESTIONS_SYSTEM = (
    "You are an expert HR specialist helping to design fair, unbiased, legally compliant "
    "interview screening questions. "
    "Do not include questions about protected characteristics (age, gender, race, religion, "
    "national origin, disability, marital/family status, or any other protected class). "
    "Return valid JSON only."
)

_QUESTIONS_PROMPT = """\
Create {count} screening interview questions for the following role.

Job Title: {job_title}
Job Description: {job_description}
Key Requirements: {requirements}

Return a JSON array where each element has:
{{
  "id": "q<number>",
  "text": "<question text>",
  "answer_type": "<open_text | multiple_choice | yes_no | numeric>",
  "required": <true | false>,
  "options": [<list of strings if multiple_choice, else null>],
  "rubric": "<brief scoring guidance for HR>",
  "rationale": "<why this question is relevant to the role>",
  "category": "<technical | behavioral | situational | qualification_verification>"
}}

Include a balanced mix of categories. Generate between 5 and 10 questions.
Do NOT ask about protected characteristics or personal circumstances.
"""


def generate_screening_questions(
    job_title: str,
    job_description: str,
    requirements: list[str | dict],
    provider: AIProvider,
    *,
    db=None,
    vacancy_id: str | None = None,
    hospital_id: str | None = None,
) -> list[dict[str, Any]]:
    """
    Generate AI-assisted screening questions for a vacancy.

    Returns a list of question dicts with id, text, answer_type, required,
    options, rubric, rationale, category.
    Falls back to an empty list with a warning on AI failure.
    """
    req_text = ", ".join(
        r if isinstance(r, str) else r.get("value", str(r))
        for r in (requirements or [])
    )
    prompt = _QUESTIONS_PROMPT.format(
        count=7,
        job_title=job_title,
        job_description=(job_description or "")[:3000],
        requirements=req_text or "Not specified",
    )

    t0 = time.monotonic()
    success = False
    error_code: str | None = None
    questions: list[dict[str, Any]] = []

    try:
        result = provider.complete(prompt, system=_QUESTIONS_SYSTEM, response_format="json")
        # Result may be a list directly or wrapped in a key
        if isinstance(result, list):
            questions = result
        elif isinstance(result, dict):
            for key in ("questions", "items", "data", "results"):
                if isinstance(result.get(key), list):
                    questions = result[key]
                    break
            if not questions and "_raw" not in result:
                # Treat the whole dict as a single question (unusual but handle)
                questions = [result]
        success = True
    except Exception as exc:
        logger.warning("generate_screening_questions failed: %s", exc)
        error_code = type(exc).__name__

    latency_ms = int((time.monotonic() - t0) * 1000)
    if db is not None:
        ai_log_to_db(
            db,
            operation="question_gen",
            entity_type="vacancy",
            entity_id=vacancy_id,
            hospital_id=hospital_id,
            provider_name=provider.provider_name,
            model=provider.model_name,
            latency_ms=latency_ms,
            success=success,
            error_code=error_code,
        )

    # Normalise and add provenance
    out = []
    for i, q in enumerate(questions):
        if not isinstance(q, dict):
            continue
        out.append({
            "id": q.get("id") or f"q{i + 1}",
            "text": q.get("text") or q.get("question") or "",
            "answer_type": q.get("answer_type", "open_text"),
            "required": bool(q.get("required", True)),
            "options": q.get("options"),
            "rubric": q.get("rubric") or "",
            "rationale": q.get("rationale") or "",
            "category": q.get("category", "behavioral"),
            "source": "ai_generated",
            "human_review_required": True,
        })

    return out


# ---------------------------------------------------------------------------
# generate_screening_summary
# ---------------------------------------------------------------------------

_SUMMARY_SYSTEM = (
    "You are an HR data analyst summarising a candidate's screening responses. "
    "You MUST NOT make a final hiring decision. "
    "Do not reference or infer any protected characteristics. "
    "Be factual, evidence-based, and concise. "
    "Return valid JSON only."
)

_SUMMARY_PROMPT = """\
Summarise the following candidate screening session for HR review.

Candidate Name: {candidate_name}
Job Title: {job_title}

Questions and Answers:
{qa_text}

Return a JSON object with:
{{
  "summary": "<2-3 sentence neutral overview of the screening>",
  "strengths": ["<strength 1>", "<strength 2>", ...],
  "concerns": ["<concern 1>", ...],
  "recommendation": "<Advance to next stage | Requires further review | Does not meet stated requirements>",
  "questions_to_probe": ["<follow-up question 1>", ...],
  "ai_disclaimer": "<copy the disclaimer verbatim: AI assists HR but does not make final decisions>"
}}

Do NOT fabricate answers the candidate did not provide.
Do NOT reference age, gender, race, religion, disability, national origin, or any protected characteristic.
Your recommendation is advisory only.
"""


def generate_screening_summary(
    candidate_name: str,
    job_title: str,
    answers: dict[str, str],
    questions: list[dict[str, Any]],
    provider: AIProvider,
    *,
    db=None,
    screening_id: str | None = None,
    hospital_id: str | None = None,
) -> dict[str, Any]:
    """
    Generate an AI-assisted summary of a completed screening.

    Returns a dict with summary, strengths, concerns, recommendation,
    questions_to_probe, ai_disclaimer.
    """
    qa_lines = []
    for q in questions:
        qid = q.get("id", "")
        qtext = q.get("text", "")
        answer = answers.get(qid) or answers.get(qtext) or "(no answer provided)"
        qa_lines.append(f"Q: {qtext}\nA: {answer}")
    qa_text = "\n\n".join(qa_lines) or "No answers recorded."

    prompt = _SUMMARY_PROMPT.format(
        candidate_name=candidate_name,
        job_title=job_title,
        qa_text=qa_text[:8000],
    )

    t0 = time.monotonic()
    success = False
    error_code: str | None = None
    result: dict[str, Any] = {}

    try:
        result = provider.complete(prompt, system=_SUMMARY_SYSTEM, response_format="json")
        success = "_parse_error" not in result
    except Exception as exc:
        logger.warning("generate_screening_summary failed: %s", exc)
        error_code = type(exc).__name__

    latency_ms = int((time.monotonic() - t0) * 1000)
    if db is not None:
        ai_log_to_db(
            db,
            operation="screening_summary",
            entity_type="screening",
            entity_id=screening_id,
            hospital_id=hospital_id,
            provider_name=provider.provider_name,
            model=provider.model_name,
            latency_ms=latency_ms,
            success=success,
            error_code=error_code,
        )

    fallback: dict[str, Any] = {
        "summary": "AI summary unavailable. Please review screening answers manually.",
        "strengths": [],
        "concerns": ["AI processing failed; manual review required"],
        "recommendation": "Requires further review",
        "questions_to_probe": [],
    }

    merged = {**fallback, **result}
    merged["ai_disclaimer"] = _AI_DISCLAIMER
    merged["human_review_required"] = True
    merged["ai_generation_succeeded"] = success
    return merged


# ---------------------------------------------------------------------------
# generate_candidate_summary
# ---------------------------------------------------------------------------

_CAND_SUMMARY_SYSTEM = (
    "You are an HR analyst creating a neutral, factual candidate profile summary. "
    "Only reference information explicitly present in the candidate profile. "
    "Do not infer, guess, or fabricate qualifications, experience, or attributes. "
    "Do not reference protected characteristics. "
    "Return valid JSON only."
)

_CAND_SUMMARY_PROMPT = """\
Create a neutral, factual professional summary for the following candidate profile.

Target Job Title: {job_title}

Candidate Profile:
{profile_json}

Return a JSON object with:
{{
  "overall_summary": "<2-3 sentence overview based only on evidenced profile data>",
  "key_strengths": ["<strength 1>", ...],
  "experience_highlights": ["<highlight 1>", ...],
  "qualification_summary": "<brief summary of verified qualifications>",
  "areas_for_verification": ["<item that HR should verify before proceeding>", ...]
}}

Base everything on the profile data only.
Do not infer skills, years, or qualifications not explicitly stated.
"""


def generate_candidate_summary(
    profile: dict[str, Any],
    job_title: str,
    provider: AIProvider,
    *,
    db=None,
    candidate_id: str | None = None,
    hospital_id: str | None = None,
) -> dict[str, Any]:
    """
    Generate an AI profile summary for a candidate.

    Returns overall_summary, key_strengths, experience_highlights,
    qualification_summary, areas_for_verification.
    """
    import json as _json

    # Redact raw text blobs to avoid prompt bloat
    safe_profile = {
        k: v for k, v in profile.items()
        if k not in ("raw_text", "source_text", "_raw")
    }
    prompt = _CAND_SUMMARY_PROMPT.format(
        job_title=job_title,
        profile_json=_json.dumps(safe_profile, default=str)[:6000],
    )

    t0 = time.monotonic()
    success = False
    error_code: str | None = None
    result: dict[str, Any] = {}

    try:
        result = provider.complete(prompt, system=_CAND_SUMMARY_SYSTEM, response_format="json")
        success = "_parse_error" not in result
    except Exception as exc:
        logger.warning("generate_candidate_summary failed: %s", exc)
        error_code = type(exc).__name__

    latency_ms = int((time.monotonic() - t0) * 1000)
    if db is not None:
        ai_log_to_db(
            db,
            operation="candidate_summary",
            entity_type="candidate",
            entity_id=candidate_id,
            hospital_id=hospital_id,
            provider_name=provider.provider_name,
            model=provider.model_name,
            latency_ms=latency_ms,
            success=success,
            error_code=error_code,
        )

    fallback: dict[str, Any] = {
        "overall_summary": "AI summary unavailable. Please review the candidate profile manually.",
        "key_strengths": [],
        "experience_highlights": [],
        "qualification_summary": "Unable to generate — manual review required.",
        "areas_for_verification": ["All profile fields require HR verification"],
    }

    merged = {**fallback, **result}
    merged["ai_disclaimer"] = _AI_DISCLAIMER
    merged["human_review_required"] = True
    merged["ai_generation_succeeded"] = success
    return merged
