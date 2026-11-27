
"""
AI-assisted candidate ranking with explainability for HROS.

Rankings are advisory. All candidates require human HR review.
Missing or incomplete screening data never counts as a zero score.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any

from app.services.ai_provider import AIProvider, ai_log_to_db

logger = logging.getLogger(__name__)

ALGORITHM_VERSION = "hros-ranking-1.1"

_AI_DISCLAIMER = (
    "This AI-assisted ranking supports HR review only. It is not a hiring "
    "decision. All final decisions must be made by qualified HR personnel."
)

_EXPLANATION_SYSTEM = (
    "You are an HR analytics assistant. Explain candidate-to-job matching "
    "using only the job-relevant evidence provided. Never reference or infer "
    "protected characteristics. Never make hiring recommendations or decisions. "
    "Treat resume claims and unverified credentials as unverified. "
    "Return valid JSON only."
)

_EXPLANATION_PROMPT = """\
Explain this candidate's job-related match for an HR reviewer.

Candidate: {candidate_name}
Job: {job_title}
Match score: {match_score:.1f}%

Component scores:
{component_scores}

Requirement gaps:
{gaps}

Screening information:
{screening_eval}

Return JSON with:
{{
  "summary": "Neutral 2-3 sentence overview",
  "why_recommended": "Neutral factual explanation of job-related alignment; do not recommend hiring",
  "strengths": ["Evidence-based job-related strength"],
  "skill_gaps": ["Relevant requirement gap"],
  "experience_fit": "Factual experience alignment",
  "next_steps": ["Suggested HR verification or review action"],
  "confidence_note": "Explain data completeness and limitations"
}}

Do not infer competence from an unverified resume claim.
Do not mention protected characteristics.
Do not make a hiring decision.
"""


def _number(value: Any) -> float | None:
    """Convert a valid numeric value to float without treating missing as zero."""
    if value is None or isinstance(value, bool):
        return None
    try:
        result = float(value)
        if result != result or result in (float("inf"), float("-inf")):
            return None
        if not 0 <= result <= 100:
            return None
        return result
    except (TypeError, ValueError):
        return None


def _screening_score(candidate: dict[str, Any]) -> float | None:
    """
    Only completed screenings with an explicit valid score contribute.
    Incomplete and HR-review screenings are not scored as zero.
    """
    if candidate.get("screening_status") != "completed":
        return None

    score = _number(candidate.get("screening_score"))
    if score is not None:
        return score

    evaluation = candidate.get("screening_eval") or candidate.get(
        "screening_evaluation"
    ) or {}

    if isinstance(evaluation, str):
        try:
            evaluation = json.loads(evaluation)
        except (TypeError, ValueError):
            return None

    if not isinstance(evaluation, dict):
        return None

    return _number(evaluation.get("score"))


def generate_ranking_explanation(
    candidate_name: str,
    job_title: str,
    match_score: float,
    component_scores: dict[str, Any],
    gaps: dict[str, Any],
    screening_eval: dict[str, Any],
    provider: AIProvider,
    *,
    db=None,
    vacancy_id: str | None = None,
    candidate_id: str | None = None,
    hospital_id: str | None = None,
) -> dict[str, Any]:

    prompt = _EXPLANATION_PROMPT.format(
        candidate_name=candidate_name,
        job_title=job_title,
        match_score=match_score,
        component_scores=json.dumps(component_scores, default=str),
        gaps=json.dumps(gaps, default=str),
        screening_eval=json.dumps(screening_eval, default=str)
        if screening_eval else "Not available",
    )

    started = time.monotonic()
    success = False
    error_code = None
    result: dict[str, Any] = {}

    try:
        result = provider.complete(
            prompt,
            system=_EXPLANATION_SYSTEM,
            response_format="json",
        )
        success = (
            isinstance(result, dict)
            and "_parse_error" not in result
            and "_provider" not in result
        )
    except Exception as exc:
        logger.warning("Ranking explanation generation failed: %s", exc)
        error_code = type(exc).__name__

    latency_ms = int((time.monotonic() - started) * 1000)

    if db is not None:
        try:
            ai_log_to_db(
                db,
                operation="ranking",
                entity_type="candidate",
                entity_id=candidate_id,
                hospital_id=hospital_id,
                provider_name=provider.provider_name,
                model=provider.model_name,
                latency_ms=latency_ms,
                success=success,
                error_code=error_code,
            )
        except Exception:
            logger.exception("Could not record ranking AI log")

    fallback = {
        "summary": (
            f"Job-related match score: {match_score:.1f}%. "
            "AI explanation unavailable; HR review is required."
        ),
        "why_recommended": (
            "No AI explanation is available. Review the underlying "
            "job-related evidence manually."
        ),
        "strengths": [],
        "skill_gaps": [
            item.get("requirement", str(item))
            if isinstance(item, dict) else str(item)
            for item in gaps.get("missing_mandatory", [])
        ],
        "experience_fit": "Not independently assessed.",
        "next_steps": [
            "Review candidate profile and supporting documents",
            "Verify qualifications, credentials and experience",
        ],
        "confidence_note": (
            "This explanation is based on available matching data. "
            "Resume claims and unverified credentials require HR verification."
        ),
    }

    if not isinstance(result, dict):
        result = {}

    explanation = {**fallback, **result}
    explanation["ai_disclaimer"] = _AI_DISCLAIMER
    explanation["human_review_required"] = True
    explanation["ai_generation_succeeded"] = success

    return explanation


def rank_candidates_with_explanations(
    vacancy_id: str,
    candidates_data: list[dict[str, Any]],
    provider: AIProvider,
    *,
    db=None,
    hospital_id: str | None = None,
) -> list[dict[str, Any]]:
    """
    Rank candidates with valid match scores.

    Completed screening:
        60% match + 40% screening.

    Missing/incomplete/unreviewed screening:
        100% available match score.

    Candidates without a valid match score are excluded from numerical
    rankings rather than being assigned an artificial zero.
    """

    scored: list[dict[str, Any]] = []

    for original in candidates_data:
        candidate = dict(original)

        # Accept the worker's database field names as well as service names.
        if candidate.get("candidate_name") is None:
            candidate["candidate_name"] = candidate.get("full_name", "Unknown")

        if candidate.get("match_score") is None:
            candidate["match_score"] = candidate.get("total_score")

        if candidate.get("screening_eval") is None:
            candidate["screening_eval"] = candidate.get(
                "screening_evaluation"
            )

        if candidate.get("screening_score") is None:
            candidate["screening_score"] = _screening_score(candidate)

        match_score = _number(candidate.get("match_score"))

        if match_score is None:
            # No numerical rank without a valid match result.
            continue

        screening_score = _screening_score(candidate)

        if screening_score is not None:
            composite_score = round(
                match_score * 0.60 + screening_score * 0.40, 2
            )
            scoring_method = "match_60_screening_40"
            provisional = False
        else:
            composite_score = round(match_score, 2)
            scoring_method = "match_only_screening_unavailable"
            provisional = True

        candidate.update({
            "match_score": match_score,
            "screening_score": screening_score,
            "composite_score": composite_score,
            "scoring_method": scoring_method,
            "provisional": provisional,
            "human_review_required": True,
            "model_version": ALGORITHM_VERSION,
        })

        scored.append(candidate)

    # Stable, deterministic ordering for tied scores.
    scored.sort(
        key=lambda item: (
            -item["composite_score"],
            -item["match_score"],
            str(item.get("application_id") or ""),
        )
    )

    results: list[dict[str, Any]] = []

    for position, candidate in enumerate(scored, start=1):
        explanation = generate_ranking_explanation(
            candidate_name=candidate.get("candidate_name", "Unknown"),
            job_title=candidate.get("job_title", "Unknown"),
            match_score=candidate["match_score"],
            component_scores=candidate.get("component_scores") or {},
            gaps=candidate.get("gaps") or {},
            screening_eval=candidate.get("screening_eval") or {},
            provider=provider,
            db=db,
            vacancy_id=str(vacancy_id),
            candidate_id=str(candidate.get("candidate_id") or ""),
            hospital_id=hospital_id,
        )

        results.append({
            **candidate,
            "position": position,
            "rank": position,
            "explanation": explanation,
            "human_review_required": True,
        })

    return results
