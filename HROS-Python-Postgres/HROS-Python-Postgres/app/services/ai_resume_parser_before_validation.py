"""
AI-enhanced resume parser for HROS.

Extends (does not replace) app/services/resume_parser.py with LLM extraction.
AI fields are marked source="ai_extracted" and verification_status="unverified".
The final result merges AI output with the basic parser's fallback values.
"""
from __future__ import annotations

import json
import logging
import time
from typing import Any

from app.services.ai_provider import AIProvider, ai_log_to_db

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Prompt
# ---------------------------------------------------------------------------

_SYSTEM_PROMPT = (
    "You are a structured resume information extractor for an HR system. "
    "Your only job is to identify and return information that is EXPLICITLY present "
    "in the provided resume text. "
    "Do not infer, fabricate, or guess any information not present in the text. "
    "Return null for fields not found. "
    "Never invent dates, job titles, employers, degrees, or skills. "
    "Return valid JSON only."
)

_EXTRACT_PROMPT_TEMPLATE = """\
Extract structured information from the following resume text.

RESUME TEXT:
---
{resume_text}
---

Return a JSON object with EXACTLY these fields (use null when not found):
{{
  "full_name": string | null,
  "email": string | null,
  "phone": string | null,
  "location": string | null,
  "summary": string | null,
  "education": [
    {{
      "institution": string | null,
      "degree": string | null,
      "field": string | null,
      "year": string | null
    }}
  ],
  "experience": [
    {{
      "company": string | null,
      "title": string | null,
      "start_date": string | null,
      "end_date": string | null,
      "description": string | null
    }}
  ],
  "skills": [
    {{
      "name": string,
      "category": string | null,
      "level": string | null
    }}
  ],
  "certifications": [ string ],
  "total_experience_years": number | null,
  "languages": [ string ]
}}

Do not infer, fabricate, or guess any information not present in the text.
Return null for fields not found.
"""


# ---------------------------------------------------------------------------
# Main function
# ---------------------------------------------------------------------------

def ai_parse_resume(
    text: str,
    provider: AIProvider,
    existing_basic_parse: dict[str, Any],
    *,
    db=None,
    entity_id: str | None = None,
    hospital_id: str | None = None,
) -> dict[str, Any]:
    """
    Use an AI provider to extract structured fields from raw resume text,
    then merge the result with the basic parser output.

    Args:
        text:               Raw resume text (from extract_text()).
        provider:           An AIProvider instance.
        existing_basic_parse: Output of parse_resume() from resume_parser.py.
        db:                 Optional SQLAlchemy session for audit logging.
        entity_id:          Optional resume / candidate ID for audit log.
        hospital_id:        Optional hospital ID for audit log.

    Returns:
        Merged dict with AI-extracted fields plus basic-parse fallbacks.
    """
    t0 = time.monotonic()
    ai_result: dict[str, Any] = {}
    success = False
    error_code: str | None = None

    try:
        prompt = _EXTRACT_PROMPT_TEMPLATE.format(resume_text=text[:12000])
        raw = provider.complete(prompt, system=_SYSTEM_PROMPT, response_format="json")
        ai_result = raw if isinstance(raw, dict) else {}
        success = "_parse_error" not in ai_result and "_provider" not in ai_result
    except Exception as exc:
        logger.warning("AI resume parsing failed (%s); falling back to basic parse.", exc)
        error_code = type(exc).__name__
        ai_result = {}

    latency_ms = int((time.monotonic() - t0) * 1000)

    if db is not None:
        ai_log_to_db(
            db,
            operation="resume_parse",
            entity_type="resume",
            entity_id=entity_id,
            hospital_id=hospital_id,
            provider_name=provider.provider_name,
            model=provider.model_name,
            latency_ms=latency_ms,
            success=success,
            error_code=error_code,
        )

    return _merge_results(existing_basic_parse, ai_result, success)


# ---------------------------------------------------------------------------
# Merge helper
# ---------------------------------------------------------------------------

def _mark_ai(value: Any) -> Any:
    """Wrap a scalar or list with AI provenance metadata."""
    if isinstance(value, list):
        return [
            {**item, "source": "ai_extracted", "verification_status": "unverified"}
            if isinstance(item, dict)
            else {"value": item, "source": "ai_extracted", "verification_status": "unverified"}
            for item in value
        ]
    return value


def _confidence_score(ai: dict[str, Any]) -> float:
    """
    Simple completeness-based confidence score (0.0 – 1.0).
    Fields weighted by importance.
    """
    checks = [
        (bool(ai.get("full_name")), 0.20),
        (bool(ai.get("email")), 0.15),
        (bool(ai.get("phone")), 0.05),
        (bool(ai.get("summary")), 0.10),
        (bool(ai.get("experience")), 0.20),
        (bool(ai.get("education")), 0.15),
        (bool(ai.get("skills")), 0.10),
        (bool(ai.get("total_experience_years") is not None), 0.05),
    ]
    return round(sum(w for ok, w in checks if ok), 2)


def _merge_results(
    basic: dict[str, Any],
    ai: dict[str, Any],
    ai_succeeded: bool,
) -> dict[str, Any]:
    """
    Merge AI extraction into the basic parse output.
    AI fields take precedence when present; basic parse fills gaps.
    """
    basic_profile = basic.get("profile", {})

    merged_profile: dict[str, Any] = {
        # --- Contact (AI preferred; basic fallback) ---
        "full_name": ai.get("full_name") or None,
        "email": ai.get("email") or basic_profile.get("email"),
        "phone": ai.get("phone") or basic_profile.get("phone"),
        "location": ai.get("location") or None,
        "summary": ai.get("summary") or None,
        # --- Structured collections ---
        "education": _mark_ai(ai.get("education") or []) or basic_profile.get("education"),
        "experience": _mark_ai(ai.get("experience") or []) or basic_profile.get("experience"),
        "skills": (
            _mark_ai(ai.get("skills") or [])
            if ai.get("skills")
            else basic_profile.get("skills", [])
        ),
        "certifications": _mark_ai(ai.get("certifications") or []),
        "total_experience_years": ai.get("total_experience_years") or basic_profile.get("experience_years"),
        "languages": _mark_ai(ai.get("languages") or []),
        # --- Pass-through from basic ---
        "qualifications": basic_profile.get("qualifications"),
        "projects": basic_profile.get("projects"),
    }

    confidence = _confidence_score(ai) if ai_succeeded else 0.0

    return {
        "parser_version": basic.get("parser_version", "hros-resume-1.0"),
        "ai_parser_version": "hros-ai-resume-1.0",
        "extraction_method": basic.get("extraction_method", "unknown"),
        "ai_extraction_succeeded": ai_succeeded,
        "confidence_score": confidence,
        "profile": merged_profile,
        "warnings": basic.get("warnings", []) + (
            [] if ai_succeeded else ["AI extraction failed; using basic parser results only"]
        ),
        "source_text_length": basic.get("source_text_length", 0),
        "human_review_required": True,
        "ai_disclaimer": (
            "AI-extracted fields are marked unverified. "
            "All information must be validated by an HR professional before use in hiring decisions."
        ),
    }
