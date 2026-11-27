
"""
AI-enhanced resume parser for HROS.

Extends (does not replace) app/services/resume_parser.py with LLM extraction.

AI fields are marked:
    source="ai_extracted"
    verification_status="unverified"

The final result merges AI output with basic parser fallback values.

All AI extraction requires human verification before hiring decisions.
"""

from __future__ import annotations

import json
import logging
import math
import time
from typing import Any

from app.services.ai_provider import AIProvider, ai_log_to_db


logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Parser configuration
# ---------------------------------------------------------------------------

AI_PARSER_VERSION = "hros-ai-resume-1.1"

MAX_RESUME_TEXT_LENGTH = 12000


# ---------------------------------------------------------------------------
# AI extraction prompt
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
# Required AI response fields
# ---------------------------------------------------------------------------

_REQUIRED_AI_FIELDS = {
    "full_name",
    "email",
    "phone",
    "location",
    "summary",
    "education",
    "experience",
    "skills",
    "certifications",
    "total_experience_years",
    "languages",
}


# ---------------------------------------------------------------------------
# Validation helpers
# ---------------------------------------------------------------------------

def _is_nullable_string(value: Any) -> bool:
    """Check whether a value is either a string or None."""
    return value is None or isinstance(value, str)


def _validate_ai_response(
    raw: Any,
) -> tuple[dict[str, Any] | None, str | None]:
    """
    Validate the AI provider response.

    A response is accepted only when it has the expected structure and
    appropriate data types.

    Returns:
        (validated_data, None) on success.
        (None, error_message) on failure.
    """

    # Some providers may return JSON as a string.
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (json.JSONDecodeError, TypeError):
            return None, "AI response contains invalid JSON"

    if not isinstance(raw, dict):
        return None, "AI response is not a JSON object"

    # Reject missing fields.
    missing_fields = _REQUIRED_AI_FIELDS - set(raw.keys())

    if missing_fields:
        return (
            None,
            "Missing fields: " + ", ".join(sorted(missing_fields)),
        )

    # Reject unexpected top-level fields.
    extra_fields = set(raw.keys()) - _REQUIRED_AI_FIELDS

    if extra_fields:
        return (
            None,
            "Unexpected fields: " + ", ".join(sorted(extra_fields)),
        )

    # -------------------------------------------------------
    # Contact and descriptive fields
    # -------------------------------------------------------

    string_fields = (
        "full_name",
        "email",
        "phone",
        "location",
        "summary",
    )

    for field in string_fields:
        if not _is_nullable_string(raw[field]):
            return None, f"{field} must be a string or null"

    # -------------------------------------------------------
    # Education
    # -------------------------------------------------------

    if not isinstance(raw["education"], list):
        return None, "education must be a list"

    education_fields = {
        "institution",
        "degree",
        "field",
        "year",
    }

    for index, item in enumerate(raw["education"]):

        if not isinstance(item, dict):
            return None, f"education[{index}] must be an object"

        missing = education_fields - set(item.keys())

        if missing:
            return (
                None,
                f"education[{index}] is missing fields: "
                + ", ".join(sorted(missing)),
            )

        extra = set(item.keys()) - education_fields

        if extra:
            return None, f"education[{index}] contains unexpected fields"

        for field in education_fields:
            if not _is_nullable_string(item[field]):
                return (
                    None,
                    f"education[{index}].{field} must be a string or null",
                )

    # -------------------------------------------------------
    # Experience
    # -------------------------------------------------------

    if not isinstance(raw["experience"], list):
        return None, "experience must be a list"

    experience_fields = {
        "company",
        "title",
        "start_date",
        "end_date",
        "description",
    }

    for index, item in enumerate(raw["experience"]):

        if not isinstance(item, dict):
            return None, f"experience[{index}] must be an object"

        missing = experience_fields - set(item.keys())

        if missing:
            return (
                None,
                f"experience[{index}] is missing fields: "
                + ", ".join(sorted(missing)),
            )

        extra = set(item.keys()) - experience_fields

        if extra:
            return None, f"experience[{index}] contains unexpected fields"

        for field in experience_fields:
            if not _is_nullable_string(item[field]):
                return (
                    None,
                    f"experience[{index}].{field} must be a string or null",
                )

    # -------------------------------------------------------
    # Skills
    # -------------------------------------------------------

    if not isinstance(raw["skills"], list):
        return None, "skills must be a list"

    skill_fields = {
        "name",
        "category",
        "level",
    }

    for index, item in enumerate(raw["skills"]):

        if not isinstance(item, dict):
            return None, f"skills[{index}] must be an object"

        missing = skill_fields - set(item.keys())

        if missing:
            return (
                None,
                f"skills[{index}] is missing fields: "
                + ", ".join(sorted(missing)),
            )

        extra = set(item.keys()) - skill_fields

        if extra:
            return None, f"skills[{index}] contains unexpected fields"

        if not isinstance(item["name"], str) or not item["name"].strip():
            return None, f"skills[{index}].name must be a non-empty string"

        for field in ("category", "level"):
            if not _is_nullable_string(item[field]):
                return (
                    None,
                    f"skills[{index}].{field} must be a string or null",
                )

    # -------------------------------------------------------
    # Certifications and languages
    # -------------------------------------------------------

    for field in ("certifications", "languages"):

        if not isinstance(raw[field], list):
            return None, f"{field} must be a list"

        for index, item in enumerate(raw[field]):

            if not isinstance(item, str) or not item.strip():
                return (
                    None,
                    f"{field}[{index}] must be a non-empty string",
                )

    # -------------------------------------------------------
    # Total experience
    # -------------------------------------------------------

    years = raw["total_experience_years"]

    if years is not None:

        if (
            isinstance(years, bool)
            or not isinstance(years, (int, float))
            or not math.isfinite(years)
            or years < 0
        ):
            return (
                None,
                "total_experience_years must be a "
                "non-negative number or null",
            )

    return raw, None


# ---------------------------------------------------------------------------
# Main AI resume parser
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
    Extract structured resume information using an AI provider.

    AI extraction is validated before being merged with basic parser output.

    If AI extraction fails or returns invalid data, the basic parser results
    are retained.

    Args:
        text:
            Raw resume text.

        provider:
            Configured AIProvider instance.

        existing_basic_parse:
            Output from parse_resume() in resume_parser.py.

        db:
            Optional SQLAlchemy session for audit logging.

        entity_id:
            Optional resume or candidate ID.

        hospital_id:
            Optional hospital ID.

    Returns:
        Merged resume extraction result.
    """

    t0 = time.monotonic()

    ai_result: dict[str, Any] = {}

    success = False

    error_code: str | None = None

    try:

        if not isinstance(text, str) or not text.strip():
            raise ValueError("Resume text is empty")

        prompt = _EXTRACT_PROMPT_TEMPLATE.format(
            resume_text=text[:MAX_RESUME_TEXT_LENGTH]
        )

        raw = provider.complete(
            prompt,
            system=_SYSTEM_PROMPT,
            response_format="json",
        )

        validated_result, validation_error = _validate_ai_response(raw)

        if validated_result is None:

            success = False

            error_code = "InvalidAIResponse"

            ai_result = {}

            logger.warning(
                "AI resume parsing returned an invalid response: %s. "
                "Falling back to basic parser.",
                validation_error,
            )

        else:

            ai_result = validated_result

            success = True

    except Exception as exc:

        logger.warning(
            "AI resume parsing failed (%s); falling back to basic parse.",
            exc,
        )

        error_code = type(exc).__name__

        ai_result = {}

        success = False

    latency_ms = int((time.monotonic() - t0) * 1000)

    # -------------------------------------------------------
    # Database audit logging
    # -------------------------------------------------------

    if db is not None:

        try:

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

        except Exception:

            logger.exception(
                "Could not write AI resume parsing audit log"
            )

    # -------------------------------------------------------
    # Merge AI output with basic parser results
    # -------------------------------------------------------

    return _merge_results(
        existing_basic_parse,
        ai_result,
        success,
    )


# ---------------------------------------------------------------------------
# AI provenance helper
# ---------------------------------------------------------------------------

def _mark_ai(value: Any) -> Any:
    """
    Add provenance metadata to AI-extracted collections.

    Every AI-extracted item remains unverified until HR checks it.
    """

    if isinstance(value, list):

        return [
            {
                **item,
                "source": "ai_extracted",
                "verification_status": "unverified",
            }
            if isinstance(item, dict)
            else {
                "value": item,
                "source": "ai_extracted",
                "verification_status": "unverified",
            }
            for item in value
        ]

    return value


# ---------------------------------------------------------------------------
# Completeness score
# ---------------------------------------------------------------------------

def _confidence_score(ai: dict[str, Any]) -> float:
    """
    Calculate a completeness score between 0.0 and 1.0.

    IMPORTANT:
    This measures how many important fields were extracted.
    It does NOT measure factual accuracy or truthfulness.
    """

    checks = [
        (bool(ai.get("full_name")), 0.20),
        (bool(ai.get("email")), 0.15),
        (bool(ai.get("phone")), 0.05),
        (bool(ai.get("summary")), 0.10),
        (bool(ai.get("experience")), 0.20),
        (bool(ai.get("education")), 0.15),
        (bool(ai.get("skills")), 0.10),
        (ai.get("total_experience_years") is not None, 0.05),
    ]

    return round(
        sum(weight for present, weight in checks if present),
        2,
    )


# ---------------------------------------------------------------------------
# Basic parser fallback helpers
# ---------------------------------------------------------------------------

def _get_basic_profile(basic: dict[str, Any]) -> dict[str, Any]:
    """Safely retrieve the basic parser profile."""

    if not isinstance(basic, dict):
        return {}

    profile = basic.get("profile", {})

    if not isinstance(profile, dict):
        return {}

    return profile


def _get_collection(
    ai: dict[str, Any],
    basic_profile: dict[str, Any],
    field: str,
    fallback_field: str | None = None,
) -> list[Any]:
    """
    Prefer non-empty AI collection data.

    If AI data is empty or missing, preserve the basic parser collection.
    """

    ai_value = ai.get(field)

    if isinstance(ai_value, list) and ai_value:
        return _mark_ai(ai_value)

    fallback = basic_profile.get(fallback_field or field, [])

    if isinstance(fallback, list):
        return fallback

    return []


def _get_experience_years(
    ai: dict[str, Any],
    basic_profile: dict[str, Any],
) -> Any:
    """Preserve zero as a valid experience value."""

    ai_years = ai.get("total_experience_years")

    if ai_years is not None:
        return ai_years

    basic_years = basic_profile.get("total_experience_years")

    if basic_years is not None:
        return basic_years

    return basic_profile.get("experience_years")


# ---------------------------------------------------------------------------
# Merge AI and basic parser results
# ---------------------------------------------------------------------------

def _merge_results(
    basic: dict[str, Any],
    ai: dict[str, Any],
    ai_succeeded: bool,
) -> dict[str, Any]:
    """
    Merge AI extraction with basic parser output.

    AI values take precedence when present.

    Basic parser values fill missing AI fields.

    When AI extraction fails, basic parser information is retained.
    """

    if not isinstance(ai, dict):
        ai = {}

    basic_profile = _get_basic_profile(basic)

    # -------------------------------------------------------
    # Contact and descriptive fields
    # -------------------------------------------------------

    merged_profile: dict[str, Any] = {

        "full_name": (
            ai.get("full_name")
            or basic_profile.get("full_name")
        ),

        "email": (
            ai.get("email")
            or basic_profile.get("email")
        ),

        "phone": (
            ai.get("phone")
            or basic_profile.get("phone")
        ),

        "location": (
            ai.get("location")
            or basic_profile.get("location")
        ),

        "summary": (
            ai.get("summary")
            or basic_profile.get("summary")
        ),

        # ---------------------------------------------------
        # Structured collections
        # ---------------------------------------------------

        "education": _get_collection(
            ai,
            basic_profile,
            "education",
        ),

        "experience": _get_collection(
            ai,
            basic_profile,
            "experience",
        ),

        "skills": _get_collection(
            ai,
            basic_profile,
            "skills",
        ),

        "certifications": _get_collection(
            ai,
            basic_profile,
            "certifications",
        ),

        "languages": _get_collection(
            ai,
            basic_profile,
            "languages",
        ),

        "total_experience_years": _get_experience_years(
            ai,
            basic_profile,
        ),

        # ---------------------------------------------------
        # Existing basic parser fields
        # ---------------------------------------------------

        "qualifications": basic_profile.get("qualifications"),

        "projects": basic_profile.get("projects"),
    }

    # -------------------------------------------------------
    # Completeness score
    # -------------------------------------------------------

    completeness_score = (
        _confidence_score(ai)
        if ai_succeeded
        else 0.0
    )

    # -------------------------------------------------------
    # Warnings
    # -------------------------------------------------------

    basic_warnings = basic.get("warnings", [])

    if not isinstance(basic_warnings, list):
        basic_warnings = []

    warnings = list(basic_warnings)

    if not ai_succeeded:

        warnings.append(
            "AI extraction failed or returned invalid data; "
            "basic parser results were retained."
        )

    # -------------------------------------------------------
    # Final result
    # -------------------------------------------------------

    return {

        "parser_version": basic.get(
            "parser_version",
            "hros-resume-1.2",
        ),

        "ai_parser_version": AI_PARSER_VERSION,

        "extraction_method": basic.get(
            "extraction_method",
            "unknown",
        ),

        "ai_extraction_succeeded": ai_succeeded,

        "confidence_score": completeness_score,

        "profile": merged_profile,

        "warnings": warnings,

        "source_text_length": basic.get(
            "source_text_length",
            0,
        ),

        "human_review_required": True,

        "ai_disclaimer": (
            "AI-extracted fields are marked unverified. "
            "The completeness score does not establish factual accuracy. "
            "All information must be validated by an HR professional "
            "before use in hiring decisions."
        ),
    }
