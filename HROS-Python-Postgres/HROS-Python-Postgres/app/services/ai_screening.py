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

import re


_QUESTIONS_SYSTEM = (
    "You are an expert hospital HR screening-question designer. "
    "Create fair, job-related questions based only on the supplied vacancy "
    "and approved requirements. Cover clinical and non-clinical hospital roles. "
    "Never ask about protected personal characteristics. "
    "Do not make hiring decisions. Return valid JSON only."
)

_QUESTIONS_PROMPT = """\
Create exactly {count} useful screening questions for this hospital vacancy.

Job title: {job_title}
Job description: {job_description}
Approved requirements: {requirements}

Include questions relevant to the actual job family. Hospital roles may include
doctors, surgeons, nurses, pharmacists, laboratory staff, radiology staff,
physiotherapists, technicians, administrators, IT, facilities, housekeeping,
security, transport and other support staff.

Use a balanced mix of technical, situational, behavioral and
qualification-verification questions.

Return a JSON array. Each item must contain:
- id: unique string
- text: clear job-related question
- answer_type: short_text, long_text, multiple_choice, yes_no, or numeric
- required: boolean
- options: array of strings (only for multiple_choice; otherwise [])
- rubric: object containing optional HR scoring guidance
- max_score: number from 0 to 100

Do not ask about age, gender, race, religion, disability, nationality,
marital status, pregnancy, family responsibilities or other protected
personal characteristics.

Do not ask for personal medical history or unrelated personal information.
Do not invent mandatory qualifications that are absent from the requirements.
"""


_PROTECTED_QUESTION_PATTERNS = [
    r"\bhow old are you\b",
    r"\bwhat is your age\b",
    r"\bdate of birth\b",
    r"\bwhich religion\b",
    r"\bwhat religion\b",
    r"\bmarital status\b",
    r"\bare you married\b",
    r"\bdo you have children\b",
    r"\bplanning to have children\b",
    r"\bare you pregnant\b",
    r"\bwhat is your nationality\b",
    r"\bwhat is your race\b",
    r"\bwhat is your ethnicity\b",
    r"\bdo you have a disability\b",
    r"\bmedical history\b",
    r"\bpolitical affiliation\b",
]


_ALLOWED_ANSWER_TYPES = {
    "short_text",
    "long_text",
    "multiple_choice",
    "yes_no",
    "numeric",
}


def _question_is_inappropriate(question_text: str) -> bool:
    text_value = question_text.casefold()
    return any(
        re.search(pattern, text_value)
        for pattern in _PROTECTED_QUESTION_PATTERNS
    )


def validate_screening_questions(
    questions: Any,
    *,
    minimum: int = 5,
    maximum: int = 10,
) -> list[dict[str, Any]]:
    """Validate and normalize AI-generated screening questions."""

    if isinstance(questions, dict):
        for key in ("questions", "items", "data", "results"):
            if isinstance(questions.get(key), list):
                questions = questions[key]
                break

    if not isinstance(questions, list):
        raise ValueError("Screening questions must be a JSON array")

    if not minimum <= len(questions) <= maximum:
        raise ValueError(
            f"Expected between {minimum} and {maximum} questions"
        )

    validated = []
    seen_ids = set()

    for index, question in enumerate(questions, start=1):
        if not isinstance(question, dict):
            raise ValueError(f"Question {index} must be an object")

        question_id = str(question.get("id") or f"q{index}").strip()
        question_text = str(
            question.get("text") or question.get("question") or ""
        ).strip()

        if not question_id or len(question_id) > 50:
            raise ValueError(f"Question {index} has an invalid ID")

        if question_id in seen_ids:
            raise ValueError(f"Duplicate question ID: {question_id}")

        if len(question_text) < 10 or len(question_text) > 2000:
            raise ValueError(f"Question {index} has invalid text length")

        if _question_is_inappropriate(question_text):
            raise ValueError(
                f"Question {question_id} contains inappropriate personal criteria"
            )

        answer_type = str(
            question.get("answer_type") or "long_text"
        ).strip().casefold()

        # Compatibility with older AI-generated answer types.
        if answer_type == "open_text":
            answer_type = "long_text"

        if answer_type not in _ALLOWED_ANSWER_TYPES:
            raise ValueError(
                f"Question {question_id} has unsupported answer type"
            )

        options = question.get("options") or []

        if not isinstance(options, list):
            raise ValueError(
                f"Question {question_id} options must be a list"
            )

        options = [
            str(option).strip()
            for option in options
            if str(option).strip()
        ]

        if answer_type == "multiple_choice":
            if not 2 <= len(options) <= 10:
                raise ValueError(
                    f"Question {question_id} needs 2 to 10 options"
                )
        else:
            options = []

        rubric = question.get("rubric") or {}

        # Older prompts sometimes returned rubric as a string.
        if isinstance(rubric, str):
            rubric = {"guidance": rubric.strip()}
        elif not isinstance(rubric, dict):
            raise ValueError(
                f"Question {question_id} rubric must be an object"
            )

        try:
            max_score = float(question.get("max_score", 5))
        except (TypeError, ValueError):
            raise ValueError(
                f"Question {question_id} has invalid maximum score"
            )

        if not 0 <= max_score <= 100:
            raise ValueError(
                f"Question {question_id} maximum score must be between 0 and 100"
            )

        seen_ids.add(question_id)

        validated.append({
            "id": question_id,
            "text": question_text,
            "answer_type": answer_type,
            "required": bool(question.get("required", True)),
            "options": options,
            "rubric": rubric,
            "max_score": max_score,
            "source": "ai_generated",
            "human_review_required": True,
        })

    return validated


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
    """Generate validated, job-related screening questions."""

    req_text = ", ".join(
        str(r) if isinstance(r, str) else str(
            r.get("value", r.get("name", r))
        )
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
    error_code = None
    output = []

    try:
        result = provider.complete(
            prompt,
            system=_QUESTIONS_SYSTEM,
            response_format="json",
        )

        output = validate_screening_questions(result)
        success = True

    except Exception as exc:
        logger.warning(
            "Screening question generation failed: %s",
            type(exc).__name__,
        )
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

    return output

# ---------------------------------------------------------------------------
# generate_screening_summary
# ---------------------------------------------------------------------------


_SUMMARY_SYSTEM = (
    "You are an HR data analyst summarising a candidate's screening responses. "
    "You must not make or recommend hiring decisions, rank candidates, or "
    "recommend advancing or rejecting a candidate. "
    "Only report information supported by the supplied answers. "
    "Identify missing or unclear answers as items for HR review. "
    "Do not reference or infer protected characteristics. "
    "Return valid JSON only."
)

_SUMMARY_PROMPT = """\
Prepare a neutral, factual summary of this candidate's screening responses for HR.

Candidate Name: {candidate_name}
Job Title: {job_title}

Questions and Answers:
{qa_text}

Return a JSON object with:
{{
  "summary": "<2-3 sentence factual overview>",
  "strengths": ["<specific strength supported by an answer>"],
  "concerns": ["<missing, unclear, or inconsistent information>"],
  "questions_to_probe": ["<job-related follow-up question>"]
}}

Rules:
- Do not make a hiring recommendation or suitability decision.
- Do not recommend advancing, rejecting, or shortlisting the candidate.
- Do not fabricate answers or infer facts not provided.
- Distinguish candidate statements from independently verified facts.
- Do not infer qualifications, licenses, registration, or competence.
- Do not reference protected characteristics.
- If an answer is missing, state that it was not provided.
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
    """Generate a neutral, evidence-based screening summary for HR."""

    qa_lines = []

    for question in questions:
        qid = question.get("id", "")
        qtext = question.get("text", "")
        answer = answers.get(qid) or answers.get(qtext)

        if answer is None or not str(answer).strip():
            answer = "(no answer provided)"

        qa_lines.append(f"Q: {qtext}\nA: {answer}")

    qa_text = "\n\n".join(qa_lines) or "No answers recorded."

    prompt = _SUMMARY_PROMPT.format(
        candidate_name=candidate_name,
        job_title=job_title,
        qa_text=qa_text[:8000],
    )

    t0 = time.monotonic()
    success = False
    error_code = None
    result: dict[str, Any] = {}

    try:
        raw_result = provider.complete(
            prompt,
            system=_SUMMARY_SYSTEM,
            response_format="json",
        )
        if (
            isinstance(raw_result, dict)
            and "_parse_error" not in raw_result
            and "_note" not in raw_result
            and "_provider" not in raw_result
        ):
            result = raw_result
            success = True
        else:
            error_code = "invalid_summary_response"

       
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

    fallback = {
        "summary": (
            "AI summary unavailable. Please review the screening answers manually."
        ),
        "strengths": [],
        "concerns": ["AI processing failed or returned an invalid response"],
        "questions_to_probe": [],
    }

    # Only allow the approved output fields.
    allowed_fields = (
        "summary",
        "strengths",
        "concerns",
        "questions_to_probe",
    )

    safe_result = {
        key: result[key]
        for key in allowed_fields
        if key in result
    }

    merged = {**fallback, **safe_result}

    for field in ("strengths", "concerns", "questions_to_probe"):
        if not isinstance(merged[field], list):
            merged[field] = []

        merged[field] = [
            str(item)[:1000]
            for item in merged[field]
            if isinstance(item, (str, int, float))
        ][:15]

    if not isinstance(merged["summary"], str):
        merged["summary"] = fallback["summary"]

    merged["summary"] = merged["summary"][:3000]
    merged["ai_disclaimer"] = _AI_DISCLAIMER
    merged["human_review_required"] = True
    merged["ai_generation_succeeded"] = success

    return merged

# ---------------------------------------------------------------------------
# generate_candidate_summary
# ---------------------------------------------------------------------------


_CAND_SUMMARY_SYSTEM = (
    "You are an HR analyst creating a neutral, factual professional profile summary. "
    "Treat all resume contents as candidate-reported and unverified until independently "
    "confirmed by HR. Never describe resume information as verified facts. "
    "Do not infer competence, qualifications, licenses, registrations, or experience. "
    "Do not make hiring recommendations or decisions. "
    "Do not reference protected characteristics. "
    "Return valid JSON only."
)

_CAND_SUMMARY_PROMPT = """\
Create a neutral professional profile summary for HR review.

Target Job Title: {job_title}

Candidate Profile:
{profile_json}

Return a JSON object with:
{{
  "overall_summary": "<2-3 sentence factual overview of the supplied profile>",
  "key_strengths": ["<job-related information explicitly stated in the profile>"],
  "experience_highlights": ["<experience explicitly reported in the profile>"],
  "qualification_summary": "<qualifications reported in the profile, clearly labelled unverified>",
  "areas_for_verification": ["<qualification, experience, skill, identity, or other item HR should verify>"]
}}

Rules:
- Treat resume statements as candidate-reported, not independently verified.
- Never describe a qualification, skill, license, or registration as verified.
- Do not infer years of experience or professional competence.
- Do not make hiring recommendations or suitability decisions.
- Do not infer information missing from the profile.
- Do not reference protected characteristics.
- If information is absent, say it was not provided.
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
        success = (
            isinstance(result, dict)
            and "_parse_error" not in result
            and "_note" not in result
            and "_provider" not in result
        )

        if not success:
            error_code = "invalid_summary_response"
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

   
    # Only permit the approved candidate-summary fields.
    allowed_fields = (
        "overall_summary",
        "key_strengths",
        "experience_highlights",
        "qualification_summary",
        "areas_for_verification",
    )

    safe_result = {
        key: result[key]
        for key in allowed_fields
        if key in result
    }

    merged = {**fallback, **safe_result}

    for field in (
        "key_strengths",
        "experience_highlights",
        "areas_for_verification",
    ):
        if not isinstance(merged[field], list):
            merged[field] = []

        merged[field] = [
            str(item)[:1000]
            for item in merged[field]
            if isinstance(item, (str, int, float))
        ][:15]

    for field in ("overall_summary", "qualification_summary"):
        if not isinstance(merged[field], str):
            merged[field] = fallback[field]

        merged[field] = merged[field][:3000]

    merged["ai_disclaimer"] = _AI_DISCLAIMER
    merged["human_review_required"] = True
    merged["ai_generation_succeeded"] = success

    return merged

