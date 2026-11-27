
from typing import Any

from app.services.normalization import normalize_skill
from app.services.healthcare_skill_taxonomy import get_all_skill_entries


ALGORITHM_VERSION = "hros-match-1.1"


def _normalise(value: Any) -> str:
    if value is None:
        return ""
    return normalize_skill(str(value))


def _build_healthcare_alias_map() -> dict[str, str]:
    aliases: dict[str, str] = {}

    for entry in get_all_skill_entries():
        canonical = entry["name"]
        aliases[_normalise(canonical)] = canonical

        for alias in entry.get("aliases", []):
            aliases[_normalise(alias)] = canonical

    return aliases


HEALTHCARE_SKILL_ALIASES = _build_healthcare_alias_map()


def _canonical_skill(value: Any) -> str:
    normalized = _normalise(value)
    return HEALTHCARE_SKILL_ALIASES.get(normalized, normalized)


def _as_list(value: Any) -> list:
    if isinstance(value, list):
        return value
    if value is None:
        return []
    return [value]


def _record_value(record: Any) -> str:
    if isinstance(record, dict):
        for key in ("name", "value", "title", "degree", "qualification"):
            if record.get(key):
                return str(record[key])
        return ""
    return str(record)


def _contains_requirement(source: str, requirement: str) -> bool:
    source_normalized = _normalise(source)
    requirement_normalized = _normalise(requirement)

    if not source_normalized or not requirement_normalized:
        return False

    return requirement_normalized in source_normalized


def _credential_records(candidate: dict[str, Any], keys: tuple[str, ...]) -> list:
    records = []

    for key in keys:
        records.extend(_as_list(candidate.get(key)))

    return records


def _skill_tokens(value: str) -> set[str]:
    return {tok for tok in _normalise(value).split() if len(tok) >= 2}


def _match_skill(
    requirement: str,
    candidate: dict[str, Any],
) -> dict[str, Any]:
    req_norm = _normalise(requirement)
    required = _canonical_skill(requirement)
    req_tokens = _skill_tokens(requirement)
    approx_candidate: dict[str, Any] | None = None

    for skill in _as_list(candidate.get("skills")):
        name = _record_value(skill)
        if not name:
            continue

        skill_norm = _normalise(name)
        skill_canonical = _canonical_skill(name)

        match_type: str | None = None
        if skill_norm == req_norm:
            match_type = "exact"
        elif skill_canonical == required:
            match_type = "alias"

        if match_type in ("exact", "alias"):
            if isinstance(skill, dict):
                return {
                    "found": True,
                    "match_type": match_type,
                    "evidence": skill.get("evidence"),
                    "evidence_type": skill.get("evidence_type"),
                    "evidence_source": skill.get("evidence_source"),
                    "verification_status": skill.get(
                        "verification_status", "unverified"
                    ),
                    "matched_name": name,
                }

            return {
                "found": True,
                "match_type": match_type,
                "evidence": None,
                "evidence_type": None,
                "evidence_source": None,
                "verification_status": "unverified",
                "matched_name": name,
            }

        # Check approximate / related skill match without labeling it as exact
        if approx_candidate is None and req_norm and skill_norm:
            skill_tokens = _skill_tokens(name)
            overlap = req_tokens & skill_tokens
            is_substring = (
                len(req_norm) >= 4
                and len(skill_norm) >= 4
                and (req_norm in skill_norm or skill_norm in req_norm)
            )
            has_token_overlap = bool(overlap) and (
                len(overlap) / max(len(req_tokens), len(skill_tokens), 1) >= 0.5
            )
            if is_substring or has_token_overlap:
                if isinstance(skill, dict):
                    approx_candidate = {
                        "found": False,
                        "approximate": True,
                        "match_type": "approximate",
                        "evidence": skill.get("evidence"),
                        "evidence_type": skill.get("evidence_type"),
                        "evidence_source": skill.get("evidence_source"),
                        "verification_status": skill.get(
                            "verification_status", "unverified"
                        ),
                        "matched_name": name,
                        "reason": f"Approximate related skill found ('{name}'); requires HR verification rather than exact match",
                    }
                else:
                    approx_candidate = {
                        "found": False,
                        "approximate": True,
                        "match_type": "approximate",
                        "evidence": None,
                        "evidence_type": None,
                        "evidence_source": None,
                        "verification_status": "unverified",
                        "matched_name": name,
                        "reason": f"Approximate related skill found ('{name}'); requires HR verification rather than exact match",
                    }

    if approx_candidate is not None:
        return approx_candidate

    return {"found": False, "match_type": "none"}


def _match_experience(
    candidate: dict[str, Any],
    required_years: Any,
) -> dict[str, Any]:
    years = candidate.get(
        "total_experience_years",
        candidate.get("experience_years"),
    )

    if years is None:
        return {
            "found": False,
            "unknown": True,
            "reason": "Experience could not be verified because information is unavailable",
        }

    try:
        actual = float(years)
        required = float(required_years)
    except (ValueError, TypeError):
        return {
            "found": False,
            "unknown": True,
            "reason": "Experience could not be verified because the information could not be interpreted",
        }

    if actual < required:
        return {
            "found": False,
            "unknown": False,
            "reason": f"Resume indicates {actual:g} years; {required:g} required",
            "actual_years": actual,
        }

    return {
        "found": True,
        "match_type": "exact",
        "actual_years": actual,
        "required_years": required,
        "verification_status": (
            "verified"
            if candidate.get("experience_verified") is True
            else "unverified"
        ),
    }


def _match_qualification(
    candidate: dict[str, Any],
    requirement: str,
) -> dict[str, Any]:
    sources = []

    qualifications = candidate.get("qualifications")
    if qualifications:
        sources.append(str(qualifications))

    for education in _as_list(candidate.get("education")):
        if isinstance(education, dict):
            degree = str(education.get("degree") or "")
            field = str(education.get("field") or "")

            combined = " ".join(
                part for part in (degree, field) if part
            )

            if combined:
                sources.append(combined)

            for key in ("title", "qualification"):
                if education.get(key):
                    sources.append(str(education[key]))
        else:
            sources.append(str(education))

    # Ignore the connector "in" when comparing qualification phrases.
    normalized_requirement = _normalise(requirement).replace(" in ", " ")

    for source in sources:
        normalized_source = _normalise(source).replace(" in ", " ")

        if (
            normalized_requirement
            and normalized_requirement in normalized_source
        ):
            match_type = (
                "exact"
                if normalized_requirement == normalized_source
                else "alias"
            )
            return {
                "found": True,
                "match_type": match_type,
                "evidence": source,
                "verification_status": "unverified",
            }

    return {"found": False, "match_type": "none"}


def _match_credential(
    candidate: dict[str, Any],
    requirement: str,
    keys: tuple[str, ...],
) -> dict[str, Any]:
    for record in _credential_records(candidate, keys):
        value = _record_value(record)

        if _contains_requirement(value, requirement):
            status = "unverified"

            if isinstance(record, dict):
                status = record.get("verification_status", "unverified")

            match_type = (
                "exact"
                if _normalise(value) == _normalise(requirement)
                else "alias"
            )
            return {
                "found": True,
                "match_type": match_type,
                "evidence": value,
                "verification_status": status,
            }

    return {"found": False, "match_type": "none"}


def _component_bucket(requirement_type: str, mandatory: bool) -> str:
    if requirement_type == "skill":
        return "mandatory_skills" if mandatory else "preferred_skills"
    if requirement_type in ("experience_years", "experience"):
        return "experience"
    if requirement_type in ("qualification", "education"):
        return "qualifications"
    if requirement_type in (
        "certification",
        "certificate",
        "license",
        "licence",
        "registration",
        "professional_registration",
    ):
        return "certifications"
    return "mandatory_skills" if mandatory else "preferred_skills"


def calculate_match(
    candidate: dict[str, Any],
    requirements: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Deterministic, explainable matching based on resume evidence.

    Distinguishes exact, alias, and approximate skill matches.
    A match means evidence was found in the supplied candidate data.
    It does not establish professional competence or credential validity.
    Protected characteristics are not used.
    """

    possible = 0.0
    earned = 0.0

    bucket_possible: dict[str, float] = {
        "mandatory_skills": 0.0,
        "preferred_skills": 0.0,
        "experience": 0.0,
        "qualifications": 0.0,
        "certifications": 0.0,
    }
    bucket_earned: dict[str, float] = {k: 0.0 for k in bucket_possible}

    matched = []
    missing = []
    partial = []
    warnings = []

    for requirement in requirements:
        requirement_type = str(
            requirement.get("type", "skill")
        ).strip().lower()

        value = str(requirement.get("value", "")).strip()
        mandatory = bool(requirement.get("mandatory", True))

        try:
            weight = float(requirement.get("weight", 1))
        except (ValueError, TypeError):
            weight = 1.0

        if weight < 0:
            warnings.append(
                f"Negative requirement weight ignored: {value}"
            )
            weight = 0.0

        bucket = _component_bucket(requirement_type, mandatory)
        possible += weight
        bucket_possible[bucket] += weight

        if not value:
            partial.append({
                "requirement": value,
                "type": requirement_type,
                "reason": "Requirement has no value",
            })
            warnings.append("A requirement with an empty value was ignored")
            continue

        result: dict[str, Any]

        if requirement_type == "skill":
            result = _match_skill(value, candidate)

        elif requirement_type in ("experience_years", "experience"):
            result = _match_experience(candidate, value)

        elif requirement_type in ("qualification", "education"):
            result = _match_qualification(candidate, value)

        elif requirement_type in ("certification", "certificate"):
            result = _match_credential(
                candidate,
                value,
                ("certifications", "certificates"),
            )

        elif requirement_type in (
            "license",
            "licence",
            "registration",
            "professional_registration",
        ):
            result = _match_credential(
                candidate,
                value,
                (
                    "licenses",
                    "licences",
                    "registrations",
                    "professional_registrations",
                ),
            )

        else:
            result = {
                "found": False,
                "unknown": True,
                "reason": f"Unsupported requirement type: {requirement_type}",
            }

        if result.get("found"):
            earned += weight
            bucket_earned[bucket] += weight

            verification_status = result.get(
                "verification_status", "unverified"
            )
            match_type = result.get("match_type", "exact")

            if requirement_type in ("experience_years", "experience"):
                display_requirement = (
                    f"{value} year experience"
                    if str(value).strip() == "1"
                    else f"{value} years experience"
                )
                display_type = "Experience"
            else:
                display_requirement = value
                display_type = requirement_type.title()

            matched.append({
                "requirement": display_requirement,
                "type": requirement_type,
                "mandatory": mandatory,
                "weight": weight,
                "match_type": match_type,
                "evidence": result.get("evidence"),
                "matched_name": result.get("matched_name"),
                "evidence_type": result.get("evidence_type"),
                "evidence_source": result.get("evidence_source"),
                "verification_status": verification_status,
            })

            if verification_status != "verified":
                warnings.append(
                    f"{display_type} evidence is unverified: "
                    f"{display_requirement}"
                )

        elif result.get("approximate"):
            # Award bounded partial credit (60%) for approximate skill matches; never label as exact
            partial_weight = round(weight * 0.6, 4)
            earned += partial_weight
            bucket_earned[bucket] += partial_weight

            item = {
                "requirement": value,
                "type": requirement_type,
                "mandatory": mandatory,
                "weight": weight,
                "match_type": "approximate",
                "matched_name": result.get("matched_name"),
                "evidence": result.get("evidence"),
                "verification_status": result.get("verification_status", "unverified"),
                "reason": result.get("reason", "Approximate skill match; requires HR verification"),
            }
            partial.append(item)
            warnings.append(
                f"Approximate skill match (not exact) for {value}: matched '{result.get('matched_name')}'"
            )

        else:
            reason = result.get(
                "reason",
                "No matching evidence found in the resume data",
            )

            item = {
                "requirement": value,
                "type": requirement_type,
                "weight": weight,
                "match_type": "none",
                "reason": reason,
            }

            if mandatory:
                missing.append(item)
            else:
                partial.append(item)

            if result.get("unknown"):
                warnings.append(
                    f"Could not assess {requirement_type}: {value}. {reason}"
                )

    coverage = earned / possible * 100 if possible else 0.0

    if not _as_list(candidate.get("skills")):
        warnings.append("No extracted skills are available")

    component_scores: dict[str, Any] = {
        "requirements_covered": round(coverage, 2),
        "requirements_total_weight": possible,
        "requirements_earned_weight": round(earned, 2),
    }
    for key in bucket_possible:
        if bucket_possible[key] > 0:
            component_scores[key] = round(
                (bucket_earned[key] / bucket_possible[key]) * 100, 2
            )
        else:
            component_scores[key] = None

    return {
        "algorithm_version": ALGORITHM_VERSION,
        "score": round(coverage, 2),
        "component_scores": component_scores,
        "matched_requirements": matched,
        "missing_mandatory": missing,
        "partial_or_unknown": partial,
        "warnings": list(dict.fromkeys(warnings)),
        "provisional": bool(
            warnings or missing or partial
        ),
        "decision": "HR_REVIEW_REQUIRED",
    }

