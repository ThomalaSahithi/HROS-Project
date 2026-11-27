import json
import os
import socket
import time
import hashlib
import logging
import re

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import text

from app.core.db import SessionLocal
from app.core.config import settings
from app.services.storage import storage
from app.services.resume_parser import parse_resume
from app.services.embeddings import embed_text
from app.services.healthcare_skill_taxonomy import get_all_skill_entries


logger = logging.getLogger(__name__)
WORKER_ID = f"{socket.gethostname()}:{os.getpid()}"


# ---------------------------------------------------------
# Healthcare skill canonicalization
# ---------------------------------------------------------

def _normalize_skill_identity(value):
    """Normalize skill names and aliases for consistent matching."""

    value = str(value or "").casefold().strip()
    value = re.sub(r"[^a-z0-9]+", " ", value)

    return " ".join(value.split())


def _build_skill_alias_map():
    """Map canonical healthcare skill names and aliases."""

    alias_map = {}
    entries = get_all_skill_entries()

    # Register canonical names first.
    for entry in entries:
        canonical_name = entry["name"]
        key = _normalize_skill_identity(canonical_name)

        alias_map[key] = canonical_name

    # Register aliases without overriding canonical names.
    for entry in entries:
        canonical_name = entry["name"]

        for alias in entry.get("aliases", []):
            key = _normalize_skill_identity(alias)

            if key and key not in alias_map:
                alias_map[key] = canonical_name

    return alias_map


def _canonical_skill_name(value, alias_map):
    """Return the canonical display name when a taxonomy match exists."""

    key = _normalize_skill_identity(value)

    return alias_map.get(key, str(value or "").strip())


def _canonical_skill_key(value, alias_map):
    """Return the normalized canonical identity of a skill."""

    canonical_name = _canonical_skill_name(value, alias_map)

    return _normalize_skill_identity(canonical_name)


# ---------------------------------------------------------
# Candidate identity validation against registered details
# ---------------------------------------------------------

def _normalize_identity_name(value):
    """Normalize a person's name for basic comparison."""

    value = str(value or "").casefold()
    value = re.sub(r"[^a-z0-9]+", " ", value)
    return " ".join(sorted(value.split()))


def _normalize_identity_phone(value):
    """Normalize phone numbers while tolerating country-code prefixes."""

    return re.sub(r"\D", "", str(value or ""))


def _add_candidate_identity_review_flags(result, candidate):
    """
    Compare extracted resume identity details with registered
    candidate details. Never modify the candidate record.
    """

    profile = result.setdefault("profile", {})
    flags = result.setdefault("hr_review_flags", [])
    warnings = result.setdefault("warnings", [])

    def add_flag(code, field, registered_value, resume_value):
        if any(flag.get("code") == code for flag in flags):
            return

        flags.append({
            "code": code,
            "severity": "warning",
            "field": field,
            "message": (
                f"Registered candidate {field} "
                f"('{registered_value}') differs from "
                f"resume {field} ('{resume_value}'). "
                "HR must verify the correct information."
            ),
        })

        warning = (
            f"HR verification required: registered candidate "
            f"{field} differs from the resume."
        )

        if warning not in warnings:
            warnings.append(warning)

    # Email comparison
    registered_email = str(candidate.get("email") or "").strip()
    resume_email = str(profile.get("email") or "").strip()

    if registered_email and resume_email:
        if registered_email.casefold() != resume_email.casefold():
            add_flag(
                "candidate_email_mismatch",
                "email",
                registered_email,
                resume_email,
            )

    # Phone comparison
    registered_phone = str(candidate.get("phone") or "").strip()
    resume_phone = str(profile.get("phone") or "").strip()

    if registered_phone and resume_phone:
        registered_digits = _normalize_identity_phone(
            registered_phone
        )
        resume_digits = _normalize_identity_phone(resume_phone)

        phones_match = (
            registered_digits == resume_digits
            or (
                len(registered_digits) >= 7
                and len(resume_digits) >= 7
                and (
                    registered_digits.endswith(resume_digits)
                    or resume_digits.endswith(registered_digits)
                )
            )
        )

        if not phones_match:
            add_flag(
                "candidate_phone_mismatch",
                "phone",
                registered_phone,
                resume_phone,
            )

    # Name comparison: token order and punctuation are ignored.
    registered_name = str(candidate.get("full_name") or "").strip()
    resume_name = str(profile.get("full_name") or "").strip()

    if registered_name and resume_name:
        if (
            _normalize_identity_name(registered_name)
            != _normalize_identity_name(resume_name)
        ):
            add_flag(
                "candidate_name_mismatch",
                "full_name",
                registered_name,
                resume_name,
            )

    if flags:
        result["human_review_required"] = True

# ---------------------------------------------------------
# Background job claiming
# ---------------------------------------------------------


def claim_job(db):
    db.execute(
        text(
            """
            UPDATE background_jobs
            SET status = CASE
                    WHEN attempt_count >= max_attempts
                    THEN 'failed'
                    ELSE 'retry_wait'
                END,
                locked_at = NULL,
                locked_by = NULL,
                available_at = now(),
                last_error_code = COALESCE(
                    last_error_code,
                    'worker_lease_expired'
                ),
                updated_at = now()
            WHERE status = 'running'
              AND locked_at < now() - (
                  :lease * interval '1 second'
              )
            """
        ),
        {"lease": settings.worker_lease_seconds},
    )

    row = db.execute(
        text(
            """
            WITH candidate AS (
                SELECT id
                FROM background_jobs
                WHERE status IN ('queued', 'retry_wait')
                  AND available_at <= now()
                ORDER BY available_at, created_at
                FOR UPDATE SKIP LOCKED
                LIMIT 1
            )
            UPDATE background_jobs j
            SET status = 'running',
                locked_at = now(),
                locked_by = :worker,
                attempt_count = attempt_count + 1,
                updated_at = now()
            FROM candidate c
            WHERE j.id = c.id
            RETURNING j.*
            """
        ),
        {"worker": WORKER_ID},
    ).mappings().first()

    db.commit()

    return dict(row) if row else None



def _merge_resume_evidence(
    current_evidence,
    evidence_source_entry,
    resume_id,
    excerpt,
):
    """Update one resume's evidence without disturbing other sources."""

    if not isinstance(current_evidence, dict):
        current_evidence = {}

    current_evidence = dict(current_evidence)
    sources = current_evidence.get("sources", [])

    if not isinstance(sources, list):
        sources = []

    normalized_sources = []
    for source_item in sources:
        if not isinstance(source_item, dict):
            continue

        nested_sources = source_item.get("sources")
        if isinstance(nested_sources, list):
            normalized_sources.extend(
                dict(item)
                for item in nested_sources
                if isinstance(item, dict)
            )
        else:
            normalized_sources.append(dict(source_item))

    # Retain legacy evidence if it predates per-resume source tracking.
    if (
        not normalized_sources
        and str(current_evidence.get("excerpt") or "").strip()
    ):
        normalized_sources.append({
            key: value
            for key, value in current_evidence.items()
            if key != "sources"
        })

    resume_id = str(resume_id)
    normalized_sources = [
        item
        for item in normalized_sources
        if str(item.get("resume_id") or "") != resume_id
    ]

    if excerpt:
        normalized_sources.append(dict(evidence_source_entry))
        top_level_evidence = dict(evidence_source_entry)
    elif normalized_sources:
        top_level_evidence = dict(normalized_sources[-1])
    elif str(current_evidence.get("resume_id") or "") == resume_id:
        top_level_evidence = {
            "excerpt": "",
            "source": "resume",
            "resume_id": resume_id,
            "evidence_type": None,
            "evidence_source": None,
            "page_or_section": None,
            "matched_term": None,
        }
    else:
        # Keep legacy evidence when it cannot be safely attributed.
        top_level_evidence = {
            key: value
            for key, value in current_evidence.items()
            if key != "sources"
        }

    return {
        **current_evidence,
        **top_level_evidence,
        "sources": normalized_sources,
    }


def _merge_resume_evidence(
    current_evidence,
    evidence_source_entry,
    resume_id,
    excerpt,
):
    """Update one resume's evidence without disturbing other sources."""

    if not isinstance(current_evidence, dict):
        current_evidence = {}

    current_evidence = dict(current_evidence)
    sources = current_evidence.get("sources", [])
    if not isinstance(sources, list):
        sources = []

    normalized_sources = []
    for source_item in sources:
        if not isinstance(source_item, dict):
            continue
        nested_sources = source_item.get("sources")
        if isinstance(nested_sources, list):
            normalized_sources.extend(
                dict(item)
                for item in nested_sources
                if isinstance(item, dict)
            )
        else:
            normalized_sources.append(dict(source_item))

    if (
        not normalized_sources
        and str(current_evidence.get("excerpt") or "").strip()
    ):
        normalized_sources.append({
            key: value
            for key, value in current_evidence.items()
            if key != "sources"
        })

    resume_id = str(resume_id)
    normalized_sources = [
        item for item in normalized_sources
        if str(item.get("resume_id") or "") != resume_id
    ]

    if excerpt:
        normalized_sources.append(dict(evidence_source_entry))
        top_level_evidence = dict(evidence_source_entry)
    elif normalized_sources:
        top_level_evidence = dict(normalized_sources[-1])
    elif str(current_evidence.get("resume_id") or "") == resume_id:
        top_level_evidence = {
            "excerpt": "",
            "source": "resume",
            "resume_id": resume_id,
            "evidence_type": None,
            "evidence_source": None,
            "page_or_section": None,
            "matched_term": None,
        }
    else:
        top_level_evidence = {
            key: value
            for key, value in current_evidence.items()
            if key != "sources"
        }

    return {
        **current_evidence,
        **top_level_evidence,
        "sources": normalized_sources,
    }


# ---------------------------------------------------------
# Resume parsing
# ---------------------------------------------------------

def run_resume_parse(db, payload, use_ai: bool = False):
    """Basic + optionally AI-enhanced resume parsing."""

    rid = UUID(payload["resume_id"])

    row = db.execute(
        text("SELECT * FROM candidate_resumes WHERE id=:id"),
        {"id": rid},
    ).mappings().first()

    if not row:
        raise ValueError("resume_not_found")

    db.execute(
        text(
            "UPDATE candidate_resumes "
            "SET status='processing' WHERE id=:id"
        ),
        {"id": rid},
    )

    db.commit()

    # ---------------------------------------------------------
    # Basic resume parsing
    # ---------------------------------------------------------

    result = parse_resume(storage.open(row["storage_path"]))

    # ---------------------------------------------------------
    # AI-enhanced resume parsing
    # ---------------------------------------------------------

    if use_ai and settings.enable_ai_resume_parse:

        try:
            from app.services.ai_provider import (
                get_ai_provider,
                ai_log_to_db,
                DeterministicProvider,
            )

            from app.services.ai_resume_parser import ai_parse_resume
            from app.services.resume_parser import extract_text

            provider = get_ai_provider()

            if not isinstance(provider, DeterministicProvider):

                t0 = time.monotonic()

                # Extract text for AI processing.
                path = storage.open(row["storage_path"])
                raw_text, _, _ = extract_text(path)

                ai_result = ai_parse_resume(
                    raw_text,
                    provider,
                    result,
                )

                latency = int(
                    (time.monotonic() - t0) * 1000
                )

                ai_succeeded = bool(
                    ai_result.get(
                        "ai_extraction_succeeded",
                        False,
                    )
                )

                # Merge AI profile values without overwriting
                # existing values with None.
                ai_profile = ai_result.get("profile") or {}

                if ai_profile:
                    result.setdefault("profile", {}).update(
                        {
                            key: value
                            for key, value in ai_profile.items()
                            if value is not None
                        }
                    )

                # Reconcile basic-parser flags against the final merged profile.
                # This removes only flags made stale by fields successfully
                # extracted by AI. All remaining claims stay unverified.
                final_profile = result.setdefault("profile", {})
                review_flags = result.setdefault("hr_review_flags", [])

                if final_profile.get("experience"):
                    review_flags = [
                        flag
                        for flag in review_flags
                        if not (
                            isinstance(flag, dict)
                            and flag.get("code") == "missing_experience_section"
                        )
                    ]

                if (
                    final_profile.get("total_experience_years") is not None
                    or final_profile.get("experience_years") is not None
                ):
                    review_flags = [
                        flag
                        for flag in review_flags
                        if not (
                            isinstance(flag, dict)
                            and flag.get("code") == "experience_duration_unavailable"
                        )
                    ]

                result["hr_review_flags"] = review_flags

                # Preserve AI metadata.
                result["ai_extraction_succeeded"] = ai_succeeded

                result["ai_parser_version"] = ai_result.get(
                    "ai_parser_version"
                )

                result["confidence_score"] = (
                    ai_result.get("confidence_score")
                    if ai_succeeded
                    else None
                )

                result["human_review_required"] = (
                    ai_result.get(
                        "human_review_required",
                        True,
                    )
                )

                result["ai_disclaimer"] = ai_result.get(
                    "ai_disclaimer"
                )

                # Preserve AI warnings.
                result["warnings"] = ai_result.get(
                    "warnings",
                    result.get("warnings", []),
                )

                if ai_succeeded:
                    result["extraction_method"] = (
                        f"ai_{provider.provider_name}+"
                        f"{result['extraction_method']}"
                    )

                # Record the actual provider and result.
                ai_log_to_db(
                    db,
                    operation="resume_parse",
                    provider_name=provider.provider_name,
                    model=provider.model_name,
                    entity_type="resume",
                    entity_id=rid,
                    hospital_id=row["hospital_id"],
                    latency_ms=latency,
                    success=ai_succeeded,
                    error_code=(
                        None
                        if ai_succeeded
                        else "ai_extraction_failed"
                    ),
                )

        except Exception as exc:

            logger.warning(
                "AI resume parse failed, using basic result: %s",
                exc,
            )

            result.setdefault("warnings", []).append(
                "AI extraction could not be completed; "
                "basic parser results retained"
            )

            result["ai_extraction_succeeded"] = False
            result["confidence_score"] = None
            result["human_review_required"] = True


    # ---------------------------------------------------------
    # Validate extracted identity against registered candidate
    # ---------------------------------------------------------

    candidate = db.execute(
        text(
            """
            SELECT full_name, email, phone
            FROM candidates
            WHERE id = :candidate_id
            """
        ),
        {"candidate_id": row["candidate_id"]},
    ).mappings().first()

    if candidate:
        _add_candidate_identity_review_flags(
            result,
            dict(candidate),
        )
    else:
        result.setdefault("hr_review_flags", []).append({
            "code": "candidate_record_unavailable",
            "severity": "warning",
            "field": "candidate",
            "message": (
                "Registered candidate record could not be found. "
                "HR must verify candidate identity."
            ),
        })

        warning = (
            "HR verification required: registered candidate "
            "record could not be found."
        )

        if warning not in result.setdefault("warnings", []):
            result["warnings"].append(warning)

        result["human_review_required"] = True

    # ---------------------------------------------------------
    # Save resume parsing result
    # ---------------------------------------------------------

    db.execute(
        text(
            "INSERT INTO resume_parsing_results("
            "id, resume_id, extracted_json, extraction_method, "
            "warnings, confidence, parser_version"
            ") VALUES("
            "gen_random_uuid(), :rid, CAST(:json AS jsonb), "
            ":method, CAST(:warnings AS jsonb), "
            ":confidence, :version"
            ")"
        ),
        {
            "rid": rid,
            "json": json.dumps(result),
            "method": result["extraction_method"],
            "warnings": json.dumps(result["warnings"]),
            "confidence": result.get("confidence_score"),
            "version": result["parser_version"],
        },
    )

   
    
    # ---------------------------------------------------------
    # Insert or update candidate skills without duplicates.
    # Canonicalize aliases and preserve HR decisions.
    # Preserve evidence separately for each resume.
    # ---------------------------------------------------------

    alias_map = _build_skill_alias_map()

    existing_rows = db.execute(
        text(
            """
            SELECT
                id,
                skill_key,
                display_name,
                evidence,
                verification_status
            FROM candidate_skills
            WHERE candidate_id = :cid
            """
        ),
        {"cid": row["candidate_id"]},
    ).mappings().all()

    existing_rows = [dict(item) for item in existing_rows]
    processed_skill_keys = set()

    for skill in result.get("profile", {}).get("skills", []):

        if not isinstance(skill, dict):
            continue

        raw_name = str(skill.get("name") or "").strip()

        if not raw_name:
            continue

        raw_normalized = str(
            skill.get("normalized") or raw_name
        ).strip()

        # Resolve skill names through the healthcare taxonomy.
        skill_name = _canonical_skill_name(
            raw_name,
            alias_map,
        )

        if skill_name == raw_name:
            skill_name = _canonical_skill_name(
                raw_normalized,
                alias_map,
            )

        if not skill_name:
            continue

        skill_key = _normalize_skill_identity(skill_name)

        canonical_key = _canonical_skill_key(
            skill_name,
            alias_map,
        )
        processed_skill_keys.add(canonical_key)

        excerpt = str(skill.get("evidence") or "").strip()

        # One evidence entry belonging to this resume.
        evidence_source_entry = {
            "excerpt": excerpt,
            "source": "resume",
            "resume_id": str(rid),
            "evidence_type": skill.get("evidence_type"),
            "evidence_source": skill.get("evidence_source"),
            "page_or_section": skill.get("page_or_section"),
            "matched_term": skill.get("matched_term"),
        }

        # Evidence structure for a newly inserted skill.
        evidence_payload = {
            **evidence_source_entry,
            "sources": (
                [dict(evidence_source_entry)]
                if excerpt
                else []
            ),
        }

        # Find existing records by canonical identity.
        matching_rows = []

        for existing in existing_rows:

            display_key = _canonical_skill_key(
                existing.get("display_name"),
                alias_map,
            )

            stored_key = _canonical_skill_key(
                existing.get("skill_key"),
                alias_map,
            )

            if (
                display_key == canonical_key
                or stored_key == canonical_key
            ):
                matching_rows.append(existing)

        if matching_rows:

            # Prefer an already-canonical database record.
            existing = next(
                (
                    item
                    for item in matching_rows
                    if _normalize_skill_identity(
                        item.get("display_name")
                    )
                    == _normalize_skill_identity(skill_name)
                ),
                matching_rows[0],
            )

            # Normalize a single existing alias record.
            # Never change its HR verification status.
            if len(matching_rows) == 1:

                db.execute(
                    text(
                        """
                        UPDATE candidate_skills
                        SET display_name = :name,
                            skill_key = :key
                        WHERE id = :id
                        """
                    ),
                    {
                        "id": existing["id"],
                        "name": skill_name,
                        "key": skill_key,
                    },
                )

                existing["display_name"] = skill_name
                existing["skill_key"] = skill_key

            updated_evidence = _merge_resume_evidence(
                current_evidence=current_evidence,
                evidence_source_entry=evidence_source_entry,
                resume_id=rid,
                excerpt=excerpt,
            )

            db.execute(
                text(
                    """
                    UPDATE candidate_skills
                    SET evidence = CAST(:evidence AS jsonb)
                    WHERE id = :id
                    """
                ),
                {
                    "id": existing["id"],
                    "evidence": json.dumps(updated_evidence),
                },
            )

            existing["evidence"] = updated_evidence

            # Do not create a duplicate candidate skill.
            continue

        # No matching canonical skill exists: insert one.
        db.execute(
            text(
                """
                INSERT INTO candidate_skills (
                    id,
                    candidate_id,
                    skill_key,
                    display_name,
                    evidence,
                    verification_status
                )
                VALUES (
                    gen_random_uuid(),
                    :cid,
                    :key,
                    :name,
                    CAST(:evidence AS jsonb),
                    'unverified'
                )
                """
            ),
            {
                "cid": row["candidate_id"],
                "key": skill_key,
                "name": skill_name,
                "evidence": json.dumps(evidence_payload),
            },
        )

        # Track the inserted skill during this parsing run.
        existing_rows.append(
            {
                "id": None,
                "candidate_id": row["candidate_id"],
                "skill_key": skill_key,
                "display_name": skill_name,
                "evidence": evidence_payload,
                "verification_status": "unverified",
            }
        )


    # Remove stale evidence for skills omitted by the latest parse.
    # Keep candidate skill rows and HR verification/audit fields intact.
    for existing in existing_rows:
        display_key = _canonical_skill_key(
            existing.get("display_name"),
            alias_map,
        )
        stored_key = _canonical_skill_key(
            existing.get("skill_key"),
            alias_map,
        )
        existing_keys = {key for key in (display_key, stored_key) if key}

        if not existing_keys or existing_keys.intersection(processed_skill_keys):
            continue

        current_evidence = existing.get("evidence") or {}
        if not isinstance(current_evidence, dict):
            continue

        source_items = current_evidence.get("sources", [])
        has_resume_source = (
            isinstance(source_items, list)
            and any(
                isinstance(item, dict)
                and str(item.get("resume_id") or "") == str(rid)
                for item in source_items
            )
        ) or str(current_evidence.get("resume_id") or "") == str(rid)

        if not has_resume_source:
            continue

        cleared_evidence = _merge_resume_evidence(
            current_evidence=current_evidence,
            evidence_source_entry={
                "excerpt": "",
                "source": "resume",
                "resume_id": str(rid),
                "evidence_type": None,
                "evidence_source": None,
                "page_or_section": None,
                "matched_term": None,
            },
            resume_id=rid,
            excerpt="",
        )

        db.execute(
            text(
                """
                UPDATE candidate_skills
                SET evidence = CAST(:evidence AS jsonb)
                WHERE id = :id
                """
            ),
            {
                "id": existing["id"],
                "evidence": json.dumps(cleared_evidence),
            },
        )
        existing["evidence"] = cleared_evidence


    # ---------------------------------------------------------
    # Update resume status
    # ---------------------------------------------------------

    db.execute(
        text(
            "UPDATE candidate_resumes "
            "SET status=:status WHERE id=:id"
        ),
        {
            "status": (
                "needs_review"
                if result["warnings"]
                else "parsed"
            ),
            "id": rid,
        },
    )

    # ---------------------------------------------------------
    # Generate candidate profile embedding
    # ---------------------------------------------------------

    profile = result.get("profile", {})

    profile_text = " ".join(
        filter(
            None,
            [
                str(profile.get("qualifications") or ""),
                str(profile.get("experience") or ""),
                " ".join(
                    skill.get("name", "")
                    for skill in profile.get("skills", [])
                    if isinstance(skill, dict)
                ),
            ],
        )
    )

    if profile_text.strip():

        embedding = embed_text(profile_text)

        vector = "[" + ",".join(
            f"{value:.8f}" for value in embedding
        ) + "]"

        db.execute(
            text(
                "INSERT INTO candidate_profile_embeddings("
                "id, candidate_id, application_id, embedding, "
                "embedding_model, source_hash"
                ") VALUES("
                "gen_random_uuid(), :cid, :aid, "
                "CAST(:vector AS vector), :model, :hash"
                ") ON CONFLICT DO NOTHING"
            ),
            {
                "cid": row["candidate_id"],
                "aid": row["application_id"],
                "vector": vector,
                "model": (
                    f"hros-{result['extraction_method']}-v1"
                ),
                "hash": hashlib.sha256(
                    profile_text.encode()
                ).hexdigest(),
            },
        )

    db.commit()


# ---------------------------------------------------------
# Interview notifications
# ---------------------------------------------------------

def run_send_interview_notification(db, payload):
    """Send email notifications for interview events."""

    from app.services.email import (
        send_interview_invitation,
        send_interview_reminder,
        send_interview_cancellation,
    )

    interview_id = payload.get("interview_id")
    notification_type = payload.get("notification_type", "invitation")

    if notification_type == "invitation":
        sent = send_interview_invitation(db, interview_id)

    elif notification_type == "reminder":
        reminder_id = payload.get("reminder_id")
        if not reminder_id:
            raise ValueError("reminder_id is required")
        sent = send_interview_reminder(db, reminder_id)

    elif notification_type == "cancellation":
        sent = send_interview_cancellation(
            db,
            interview_id,
            payload.get("reason", ""),
        )

    else:
        raise ValueError(
            f"Unsupported interview notification type: {notification_type}"
        )

    if not sent:
        raise RuntimeError(
            f"Interview {notification_type} email delivery failed"
        )

    db.commit()
# ---------------------------------------------------------
# AI screening summary
# ---------------------------------------------------------

def run_generate_ai_screening_summary(db, payload):
    from app.services.ai_provider import get_ai_provider
    from app.services.ai_screening import generate_screening_summary

    screening_id = payload.get("screening_id")
    if not screening_id:
        raise ValueError("screening_id is required")

    provider = get_ai_provider()

    row = db.execute(
        text(
            "SELECT s.*, t.questions, c.full_name, "
            "j.title AS job_title, j.hospital_id "
            "FROM candidate_screenings s "
            "JOIN screening_templates t ON t.id = s.template_id "
            "JOIN applications a ON a.id = s.application_id "
            "JOIN candidates c ON c.id = a.candidate_id "
            "JOIN jobs j ON j.id = a.job_id "
            "WHERE s.id = :id"
        ),
        {"id": screening_id},
    ).mappings().first()

    if not row:
        raise ValueError("Screening not found")

    summary = generate_screening_summary(
        row["full_name"],
        row["job_title"],
        row["answers"] or {},
        row["questions"] or [],
        provider,
        db=db,
        screening_id=str(screening_id),
        hospital_id=str(row["hospital_id"]),
    )

    evaluation = row["evaluation"] or {}
    evaluation["ai_summary"] = summary

    db.execute(
        text(
            "UPDATE candidate_screenings "
            "SET evaluation = CAST(:evaluation AS jsonb) "
            "WHERE id = :id"
        ),
        {
            "evaluation": json.dumps(evaluation, default=str),
            "id": screening_id,
        },
    )
    db.commit()

# ---------------------------------------------------------
# Automatic candidate matching
# ---------------------------------------------------------

def run_compute_candidate_match(db, payload):
    """
    Calculate and persist evidence-based candidate matches
    for every application in a vacancy.

    Only approved requirement versions are used.
    The latest resume is selected independently per application.
    Candidate application statuses are never modified.
    """

    from app.services.matching import calculate_match

    vacancy_id = str(payload.get("vacancy_id") or "").strip()

    if not vacancy_id:
        raise ValueError("compute_candidate_match requires vacancy_id")

    try:
        # Serialize matching jobs for this vacancy. This prevents
        # concurrent workers from creating duplicate match records.
        db.execute(
            text(
                """
                SELECT pg_advisory_xact_lock(
                    hashtextextended(:lock_key, 0)
                )
                """
            ),
            {"lock_key": f"hros-match:{vacancy_id}"},
        )

        # Always use the latest approved requirement version.
        requirement_row = db.execute(
            text(
                """
                SELECT id, version_no, criteria
                FROM job_requirement_versions
                WHERE vacancy_id = :vid
                  AND status = 'approved'
                ORDER BY version_no DESC
                LIMIT 1
                """
            ),
            {"vid": vacancy_id},
        ).mappings().first()

        if not requirement_row:
            raise ValueError(
                f"No approved requirement version exists for vacancy {vacancy_id}"
            )

        requirement_version_id = requirement_row["id"]
        requirements = requirement_row["criteria"] or []

        # Select the latest uploaded resume separately for each
        # application, together with its latest parsing result.
        applications = db.execute(
            text(
                """
                SELECT
                    a.id AS application_id,
                    latest.resume_id,
                    latest.filename AS resume_filename,
                    latest.resume_status,
                    latest.parser_version,
                    latest.processed_at,
                    latest.extracted_json
                FROM applications a

                LEFT JOIN LATERAL (
                    SELECT
                        cr.id AS resume_id,
                        cr.filename,
                        cr.status AS resume_status,
                        pr.parser_version,
                        pr.processed_at,
                        pr.extracted_json
                    FROM candidate_resumes cr

                    LEFT JOIN LATERAL (
                        SELECT
                            parser_version,
                            processed_at,
                            extracted_json
                        FROM resume_parsing_results
                        WHERE resume_id = cr.id
                        ORDER BY
                            processed_at DESC NULLS LAST,
                            id DESC
                        LIMIT 1
                    ) pr ON TRUE

                    WHERE cr.application_id = a.id
                    ORDER BY
                        cr.uploaded_at DESC NULLS LAST,
                        cr.id DESC
                    LIMIT 1
                ) latest ON TRUE

                WHERE a.job_id = :vid
                ORDER BY a.applied_at, a.id
                """
            ),
            {"vid": vacancy_id},
        ).mappings().all()

        for row in applications:
            extracted = row["extracted_json"] or {}

            if not isinstance(extracted, dict):
                extracted = {}

            profile = extracted.get("profile") or {}

            if not isinstance(profile, dict):
                profile = {}

            # Resume-level identity and other HR flags must remain
            # visible in the matching result.
            hr_review_flags = (
                extracted.get("hr_review_flags")
                or profile.get("hr_review_flags")
                or []
            )

            if isinstance(hr_review_flags, dict):
                hr_review_flags = [hr_review_flags]

            if not isinstance(hr_review_flags, list):
                hr_review_flags = []

            result = calculate_match(profile, requirements)

            warnings = list(result.get("warnings") or [])

            # Preserve identity and other parser review warnings.
            for flag in hr_review_flags:
                if isinstance(flag, dict):
                    flag_message = (
                        flag.get("message")
                        or flag.get("code")
                        or str(flag)
                    )
                else:
                    flag_message = str(flag)

                warning = f"HR review required: {flag_message}"

                if warning not in warnings:
                    warnings.append(warning)

            if not row["resume_id"]:
                warnings.append("No resume is available for this application")

            elif not row["extracted_json"]:
                warnings.append("The latest resume has no parsing result")

            if row["resume_status"] == "needs_review":
                warnings.append(
                    "The latest resume is marked for HR review"
                )

            # Keep the original matching component scores and add
            # traceability and explanation information.
            component_scores = {
                **result["component_scores"],
                "matched_requirements": result["matched_requirements"],
                "provisional": result["provisional"],
                "decision": result["decision"],
                "source_resume": {
                    "resume_id": (
                        str(row["resume_id"])
                        if row["resume_id"] else None
                    ),
                    "filename": row["resume_filename"],
                    "parser_version": row["parser_version"],
                    "processed_at": (
                        row["processed_at"].isoformat()
                        if row["processed_at"] else None
                    ),
                },
                "requirement_version_no": requirement_row["version_no"],
                "hr_review_flags": hr_review_flags,
                "resume_status": row["resume_status"],
            }

            gaps = {
                "missing_mandatory": result["missing_mandatory"],
                "partial_or_unknown": result["partial_or_unknown"],
            }

            warnings = list(dict.fromkeys(warnings))

            # Update an existing record for this exact application,
            # vacancy and approved requirement version when possible.
            existing = db.execute(
                text(
                    """
                    SELECT id, status
                    FROM candidate_job_matches
                    WHERE application_id = :aid
                      AND vacancy_id = :vid
                      AND requirement_version_id = :rvid
                    ORDER BY created_at DESC, id DESC
                    LIMIT 1
                    FOR UPDATE
                    """
                ),
                {
                    "aid": row["application_id"],
                    "vid": vacancy_id,
                    "rvid": requirement_version_id,
                },
            ).mappings().first()

            # Preserve an existing HR review status.
            match_status = "calculated"

            if existing and existing["status"] == "needs_review":
                match_status = "needs_review"

            parameters = {
                "algorithm": result["algorithm_version"],
                "score": result["score"],
                "components": json.dumps(
                    component_scores,
                    ensure_ascii=False,
                ),
                "gaps": json.dumps(gaps, ensure_ascii=False),
                "warnings": json.dumps(
                    warnings,
                    ensure_ascii=False,
                ),
                "status": match_status,
            }

            if existing:
                db.execute(
                    text(
                        """
                        UPDATE candidate_job_matches
                        SET
                            algorithm_version = :algorithm,
                            total_score = :score,
                            component_scores = CAST(:components AS jsonb),
                            gaps = CAST(:gaps AS jsonb),
                            warnings = CAST(:warnings AS jsonb),
                            status = :status
                        WHERE id = :match_id
                        """
                    ),
                    {
                        **parameters,
                        "match_id": existing["id"],
                    },
                )

            else:
                db.execute(
                    text(
                        """
                        INSERT INTO candidate_job_matches (
                            id,
                            application_id,
                            vacancy_id,
                            requirement_version_id,
                            algorithm_version,
                            total_score,
                            component_scores,
                            gaps,
                            warnings,
                            status
                        )
                        VALUES (
                            gen_random_uuid(),
                            :aid,
                            :vid,
                            :rvid,
                            :algorithm,
                            :score,
                            CAST(:components AS jsonb),
                            CAST(:gaps AS jsonb),
                            CAST(:warnings AS jsonb),
                            :status
                        )
                        """
                    ),
                    {
                        **parameters,
                        "aid": row["application_id"],
                        "vid": vacancy_id,
                        "rvid": requirement_version_id,
                    },
                )

        db.commit()

        logger.info(
            "Candidate matching completed: vacancy=%s, "
            "requirement_version=%s, applications=%s, algorithm=%s",
            vacancy_id,
            requirement_version_id,
            len(applications),
            result["algorithm_version"] if applications else "none",
        )

    except Exception:
        db.rollback()

        logger.exception(
            "compute_candidate_match failed for vacancy=%s",
            vacancy_id,
        )

        raise

# ---------------------------------------------------------
# Candidate ranking
# ---------------------------------------------------------




def run_compute_candidate_ranking(db, payload):
    """Compute and persist advisory rankings for a vacancy."""

    vacancy_id = payload.get("vacancy_id")

    if not vacancy_id:
        raise ValueError(
            "vacancy_id is required for candidate ranking"
        )

    try:
        from app.services.ai_provider import get_ai_provider
        from app.services.ai_ranking import (
            rank_candidates_with_explanations,
        )

        provider = get_ai_provider()

        # Load applicants, latest usable match and latest screening.
        rows = db.execute(
            text("""
                SELECT
                    a.id AS application_id,
                    a.candidate_id AS candidate_id,
                    c.full_name AS candidate_name,
                    j.title AS job_title,
                    j.hospital_id AS hospital_id,

                    m.id AS match_id,
                    m.total_score AS match_score,
                    m.component_scores AS component_scores,
                    m.gaps AS gaps,
                    m.warnings AS warnings,

                    s.id AS screening_id,
                    s.status AS screening_status,
                    s.evaluation AS screening_eval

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

                WHERE j.id = :vid

                ORDER BY a.applied_at, a.id

                LIMIT :limit
            """),
            {
                "vid": vacancy_id,
                "limit": settings.max_candidates_per_ranking,
            },
        ).mappings().all()

        candidates_data = [
            dict(row)
            for row in rows
        ]

        # Generate advisory rankings.
        # Applicants without a valid match score are not numerically ranked.
        ranked = rank_candidates_with_explanations(
            str(vacancy_id),
            candidates_data,
            provider,
        )

        # Replace previous rankings inside this transaction.
        # A failure during insertion rolls back the deletion too.
        db.execute(
            text("""
                DELETE FROM candidate_rankings
                WHERE vacancy_id = :vid
            """),
            {
                "vid": vacancy_id,
            },
        )

        for entry in ranked:

            explanation = dict(
                entry.get("explanation") or {}
            )

            # Preserve ranking reliability and review metadata.
            explanation.update({
                "provisional": entry.get(
                    "provisional",
                    True,
                ),
                "scoring_method": entry.get(
                    "scoring_method"
                ),
                "human_review_required": True,
            })

            db.execute(
                text("""
                    INSERT INTO candidate_rankings (
                        id,
                        vacancy_id,
                        application_id,
                        match_id,
                        screening_id,
                        model_version,
                        score,
                        position,
                        explanation
                    )
                    VALUES (
                        gen_random_uuid(),
                        :vid,
                        :aid,
                        :mid,
                        :sid,
                        :model,
                        :score,
                        :pos,
                        CAST(:exp AS jsonb)
                    )
                """),
                {
                    "vid": vacancy_id,
                    "aid": entry["application_id"],
                    "mid": entry.get("match_id"),
                    "sid": entry.get("screening_id"),
                    "model": entry.get(
                        "model_version",
                        "hros-ranking-1.1",
                    ),
                    "score": entry["composite_score"],
                    "pos": entry["position"],
                    "exp": json.dumps(
                        explanation,
                        default=str,
                    ),
                },
            )

        # Commit only after every ranking has been inserted.
        db.commit()

        logger.info(
            "Candidate ranking completed: vacancy=%s ranked=%s total=%s",
            vacancy_id,
            len(ranked),
            len(candidates_data),
        )

    except Exception:
        db.rollback()

        logger.exception(
            "compute_candidate_ranking failed for vacancy=%s",
            vacancy_id,
        )

        raise

# ---------------------------------------------------------
# Background job dispatcher
# ---------------------------------------------------------

def process(job):

    job_type = job["job_type"]
    payload = job["payload_json"]

    with SessionLocal() as db:

        if job_type == "resume_parse":

            run_resume_parse(
                db,
                payload,
                use_ai=False,
            )

        elif job_type == "ai_resume_parse":

            run_resume_parse(
                db,
                payload,
                use_ai=True,
            )

        elif job_type == "reminder_send":

            rid = payload["reminder_id"]

            reminder = db.execute(
                text(
                    "SELECT id, scheduled_at, status "
                    "FROM interview_reminders "
                    "WHERE id=:id"
                ),
                {"id": rid},
            ).mappings().first()

            if (
                reminder
                and reminder["status"] == "pending"
                and reminder["scheduled_at"]
                <= datetime.now(timezone.utc)
            ):

                from app.services.email import (
                    send_interview_reminder,
                )

                sent = send_interview_reminder(db, rid)

                if not sent:
                    raise RuntimeError(
                        f"Interview reminder email delivery failed: {rid}"
                 )
                db.execute(
                    text(
                        "UPDATE interview_reminders "
                        "SET status='sent', sent_at=now() "
                        "WHERE id=:id AND status='pending'"
                    ),
                    {"id": rid},
                )

                db.commit()

            elif reminder and reminder["status"] == "pending":

                db.execute(
                    text(
                        "UPDATE background_jobs "
                        "SET status='retry_wait', "
                        "available_at=:at, "
                        "locked_at=NULL, locked_by=NULL "
                        "WHERE id=:job"
                    ),
                    {
                        "at": reminder["scheduled_at"],
                        "job": job["id"],
                    },
                )

                db.commit()

        elif job_type == "send_interview_notification":

            run_send_interview_notification(
                db,
                payload,
            )

        elif job_type == "generate_ai_screening_summary":

            run_generate_ai_screening_summary(
                db,
                payload,
            )
        elif job_type == "compute_candidate_match":
            run_compute_candidate_match(
                db,
                payload,
            )

        elif job_type == "compute_candidate_ranking":

            run_compute_candidate_ranking(
                db,
                payload,
            )

        else:

            raise ValueError(
                f"unsupported_job_type:{job_type}"
            )


# ---------------------------------------------------------
# Worker main loop
# ---------------------------------------------------------


def main():
    print(
        f"HROS worker started: {WORKER_ID}",
        flush=True,
    )

    while True:
        with SessionLocal() as db:
            job = claim_job(db)

        if not job:
            time.sleep(settings.worker_poll_seconds)
            continue

        try:
            process(job)

            with SessionLocal() as db:
                db.execute(
                    text(
                        """
                        UPDATE background_jobs
                        SET status = 'succeeded',
                            locked_at = NULL,
                            locked_by = NULL,
                            updated_at = now()
                        WHERE id = :id
                          AND status = 'running'
                        """
                    ),
                    {"id": job["id"]},
                )
                db.commit()

        except Exception as exc:
            retry = (
                job["attempt_count"]
                < job["max_attempts"]
            )

            wait = min(
                300,
                2 ** job["attempt_count"] * 5,
            )

            with SessionLocal() as db:
                db.execute(
                    text(
                        """
                        UPDATE background_jobs
                        SET status = :status,
                            available_at = now() + (
                                :wait * interval '1 second'
                            ),
                            locked_at = NULL,
                            locked_by = NULL,
                            last_error_code = :error,
                            updated_at = now()
                        WHERE id = :id
                          AND status = 'running'
                        """
                    ),
                    {
                        "status": (
                            "retry_wait"
                            if retry
                            else "failed"
                        ),
                        "wait": wait,
                        "error": type(exc).__name__,
                        "id": job["id"],
                    },
                )
                db.commit()

            logger.error(
                "job=%s failed type=%s retry=%s",
                job["id"],
                type(exc).__name__,
                retry,
            )

if __name__ == "__main__":
    main()