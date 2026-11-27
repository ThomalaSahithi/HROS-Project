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
# Background job claiming
# ---------------------------------------------------------

def claim_job(db):

    db.execute(
        text(
            "UPDATE background_jobs SET "
            "status=CASE WHEN attempt_count>=max_attempts "
            "THEN 'failed' ELSE 'retry_wait' END, "
            "locked_at=NULL, locked_by=NULL, available_at=now(), "
            "last_error_code=COALESCE(last_error_code,'worker_lease_expired'), "
            "updated_at=now() "
            "WHERE status='running' "
            "AND locked_at < now() - (:lease * interval '1 second')"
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
            SET status='running',
                locked_at=now(),
                locked_by=:worker,
                attempt_count=attempt_count+1,
                updated_at=now()
            FROM candidate c
            WHERE j.id=c.id
            RETURNING j.*
            """
        ),
        {"worker": WORKER_ID},
    ).mappings().first()

    db.commit()

    return dict(row) if row else None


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

    for skill in result.get("profile", {}).get("skills", []):

        if not isinstance(skill, dict):
            continue

        raw_name = str(skill.get("name") or "").strip()

        if not raw_name:
            continue

        raw_normalized = str(
            skill.get("normalized") or raw_name
        ).strip()

        # Resolve either the displayed name or normalized name
        # through the healthcare taxonomy.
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

        excerpt = str(skill.get("evidence") or "").strip()

        evidence_payload = {
            "excerpt": excerpt,
            "source": "resume",
            "page_or_section": skill.get("page_or_section"),
        }

        evidence_json = json.dumps(evidence_payload)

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

            # Prefer the already-canonical database record.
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
            # Do not modify its verification status.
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

            # Fill missing evidence only.
            # Never overwrite meaningful existing evidence.
            current_evidence = existing.get("evidence") or {}

            current_excerpt = ""

            if isinstance(current_evidence, dict):
                current_excerpt = str(
                    current_evidence.get("excerpt") or ""
                ).strip()

            if excerpt and not current_excerpt:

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
                        "evidence": evidence_json,
                    },
                )

                existing["evidence"] = evidence_payload

            # Do not create another record for this skill.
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
                "evidence": evidence_json,
            },
        )

        # Track the inserted skill during this same parsing run.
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
    """Send email notification for interview events."""

    interview_id = payload.get("interview_id")

    notification_type = payload.get(
        "notification_type",
        "invitation",
    )

    try:

        from app.services.email import (
            send_interview_invitation,
            send_interview_reminder,
            send_interview_cancellation,
        )

        if notification_type == "invitation":

            send_interview_invitation(db, interview_id)

        elif notification_type == "reminder":

            reminder_id = payload.get("reminder_id", "")

            send_interview_reminder(db, reminder_id)

        elif notification_type == "cancellation":

            reason = payload.get("reason", "")

            send_interview_cancellation(
                db,
                interview_id,
                reason,
            )

        db.commit()

    except Exception as exc:

        logger.error(
            "send_interview_notification failed: %s",
            exc,
        )


# ---------------------------------------------------------
# AI screening summary
# ---------------------------------------------------------

def run_generate_ai_screening_summary(db, payload):
    """Generate AI summary for a completed screening."""

    screening_id = payload.get("screening_id")

    try:

        from app.services.ai_provider import (
            get_ai_provider,
            DeterministicProvider,
        )

        from app.services.ai_screening import (
            generate_screening_summary,
        )

        provider = get_ai_provider()

        if isinstance(provider, DeterministicProvider):
            return

        row = db.execute(
            text(
                "SELECT s.*, t.questions, c.full_name, "
                "j.title AS job_title "
                "FROM candidate_screenings s "
                "JOIN screening_templates t "
                "ON t.id = s.template_id "
                "JOIN applications a "
                "ON a.id = s.application_id "
                "JOIN candidates c "
                "ON c.id = a.candidate_id "
                "JOIN jobs j ON j.id = a.job_id "
                "WHERE s.id = :id"
            ),
            {"id": screening_id},
        ).mappings().first()

        if not row:
            return

        summary = generate_screening_summary(
            row["full_name"],
            row["job_title"],
            row["answers"] or {},
            row["questions"] or [],
            provider,
        )

        existing = row["evaluation"] or {}
        existing["ai_summary"] = summary

        db.execute(
            text(
                "UPDATE candidate_screenings "
                "SET evaluation=CAST(:e AS jsonb) "
                "WHERE id=:id"
            ),
            {
                "e": json.dumps(existing),
                "id": screening_id,
            },
        )

        db.commit()

    except Exception as exc:

        logger.error(
            "generate_ai_screening_summary failed: %s",
            exc,
        )


# ---------------------------------------------------------
# Candidate ranking
# ---------------------------------------------------------

def run_compute_candidate_ranking(db, payload):
    """Compute AI-assisted rankings for all candidates in a vacancy."""

    vacancy_id = payload.get("vacancy_id")

    try:

        from app.services.ai_provider import get_ai_provider

        from app.services.ai_ranking import (
            rank_candidates_with_explanations,
        )

        provider = get_ai_provider()

        rows = db.execute(
            text(
                """
                SELECT
                    a.id AS application_id,
                    c.full_name,
                    m.total_score,
                    m.component_scores,
                    m.gaps,
                    s.status AS screening_status,
                    s.evaluation AS screening_evaluation
                FROM applications a
                JOIN candidates c
                    ON c.id = a.candidate_id
                LEFT JOIN LATERAL (
                    SELECT *
                    FROM candidate_job_matches
                    WHERE application_id = a.id
                      AND vacancy_id = :vid
                      AND status = 'calculated'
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
                JOIN jobs j
                    ON j.id = a.job_id
                WHERE j.id = :vid
                ORDER BY a.applied_at
                LIMIT :limit
                """
            ),
            {
                "vid": vacancy_id,
                "limit": settings.max_candidates_per_ranking,
            },
        ).mappings().all()

        candidates_data = [
            dict(row)
            for row in rows
        ]

        ranked = rank_candidates_with_explanations(
            vacancy_id,
            candidates_data,
            provider,
        )

        # Clear old rankings and insert new rankings.
        db.execute(
            text(
                "DELETE FROM candidate_rankings "
                "WHERE vacancy_id = :vid"
            ),
            {"vid": vacancy_id},
        )

        for entry in ranked:

            db.execute(
                text(
                    "INSERT INTO candidate_rankings("
                    "id, vacancy_id, application_id, model_version, "
                    "score, position, explanation"
                    ") VALUES("
                    "gen_random_uuid(), :vid, :aid, :model, "
                    ":score, :pos, CAST(:exp AS jsonb)"
                    ")"
                ),
                {
                    "vid": vacancy_id,
                    "aid": entry["application_id"],
                    "model": entry.get(
                        "model_version",
                        "hros-ranking-1.0",
                    ),
                    "score": entry["composite_score"],
                    "pos": entry["position"],
                    "exp": json.dumps(
                        entry.get("explanation", {})
                    ),
                },
            )

        db.commit()

    except Exception as exc:

        logger.error(
            "compute_candidate_ranking failed: %s",
            exc,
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

                send_interview_reminder(db, rid)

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
                        "UPDATE background_jobs "
                        "SET status='succeeded', "
                        "locked_at=NULL, locked_by=NULL, "
                        "updated_at=now() "
                        "WHERE id=:id"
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
                        "UPDATE background_jobs "
                        "SET status=:status, "
                        "available_at=now() + "
                        "(:wait * interval '1 second'), "
                        "locked_at=NULL, locked_by=NULL, "
                        "last_error_code=:error, "
                        "updated_at=now() "
                        "WHERE id=:id"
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