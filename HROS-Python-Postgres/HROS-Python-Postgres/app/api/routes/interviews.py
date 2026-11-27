import json
from uuid import UUID, uuid4
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, require_hr, Principal
from app.api.deps import assert_application_access
from app.schemas.recruitment import InterviewFeedbackCreate, InterviewUpdate, InterviewSlotPropose
from app.services.notifications import create_notification, notify_hospital_hr, notify_interview_scheduled
from app.services.queue import enqueue

router = APIRouter()


def _ensure_slots_table(db: Session) -> None:
    db.execute(text("""
        CREATE TABLE IF NOT EXISTS interview_proposed_slots (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
            hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
            proposed_by uuid NOT NULL,
            interview_round text NOT NULL DEFAULT 'Technical & Clinical Interview',
            scheduled_at timestamptz NOT NULL,
            duration_minutes integer NOT NULL DEFAULT 45,
            interview_mode text NOT NULL DEFAULT 'online',
            meeting_link text,
            location text,
            candidate_message text,
            timezone text NOT NULL DEFAULT 'UTC',
            status text NOT NULL DEFAULT 'available',
            booked_interview_id uuid REFERENCES hros_interviews(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """))
    db.execute(text("""
        ALTER TABLE interview_proposed_slots
        ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC'
    """))


@router.get("/interviews")
def list_interviews(
    status: str | None = Query(None),
    application_id: UUID | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    offset = (page - 1) * per_page
    filters = []
    params: dict = {"per_page": per_page, "offset": offset}

    if principal.is_hr:
        filters.append("i.hospital_id = :hid")
        params["hid"] = principal.hospital_id
    else:
        filters.append("c.user_id = :uid")
        params["uid"] = principal.user_id

    if status:
        filters.append("i.interview_status = :status")
        params["status"] = status
    if application_id:
        filters.append("i.application_id = :app_id")
        params["app_id"] = application_id

    where = " AND ".join(filters) if filters else "TRUE"

    rows = db.execute(text(f"""
        SELECT i.id, i.interview_round, i.scheduled_at, i.duration_minutes,
               i.interview_mode, i.meeting_link, i.location, i.interview_status,
               i.candidate_message, i.application_id, j.title AS job_title, c.full_name AS candidate_name
        FROM hros_interviews i
        JOIN applications a ON a.id = i.application_id
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE {where}
        ORDER BY i.scheduled_at DESC
        LIMIT :per_page OFFSET :offset
    """), params).mappings().all()

    total = db.execute(text(f"""
        SELECT COUNT(*)
        FROM hros_interviews i
        JOIN applications a ON a.id = i.application_id
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE {where}
    """), params).scalar_one()

    return {
        "data": [dict(r) for r in rows],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@router.get("/interviews/calendar")
def interview_calendar(
    start_date: datetime = Query(...),
    end_date: datetime = Query(...),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    params: dict = {"start": start_date, "end": end_date}
    if principal.is_hr:
        hid_filter = "AND i.hospital_id = :hid"
        params["hid"] = principal.hospital_id
    else:
        hid_filter = "AND c.user_id = :uid"
        params["uid"] = principal.user_id

    rows = db.execute(text(f"""
        SELECT i.id, i.interview_round, i.scheduled_at, i.duration_minutes,
               i.interview_mode, i.meeting_link, i.location, i.interview_status,
               i.candidate_message, i.application_id, j.title AS job_title, c.full_name AS candidate_name
        FROM hros_interviews i
        JOIN applications a ON a.id = i.application_id
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE i.scheduled_at >= :start AND i.scheduled_at <= :end
          {hid_filter}
        ORDER BY i.scheduled_at ASC
    """), params).mappings().all()

    return {"interviews": [dict(r) for r in rows]}


@router.get("/interviews/slots")
def list_interview_slots(
    application_id: UUID | None = Query(None),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    _ensure_slots_table(db)
    filters = []
    params: dict = {}

    if principal.is_hr:
        filters.append("s.hospital_id = :hid")
        params["hid"] = principal.hospital_id
    else:
        filters.append("c.user_id = :uid")
        params["uid"] = principal.user_id

    if application_id:
        filters.append("s.application_id = :aid")
        params["aid"] = application_id

    where = " AND ".join(filters) if filters else "TRUE"
    rows = db.execute(text(f"""
        SELECT s.id, s.application_id, s.interview_round, s.scheduled_at,
               s.duration_minutes, s.interview_mode, s.meeting_link, s.location,
               s.candidate_message, s.timezone, s.status, s.booked_interview_id, s.created_at,
               j.title AS job_title, j.department, c.full_name AS candidate_name
        FROM interview_proposed_slots s
        JOIN applications a ON a.id = s.application_id
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE {where}
        ORDER BY s.scheduled_at ASC
    """), params).mappings().all()

    return {"slots": [dict(r) for r in rows]}


@router.post("/interviews/slots", status_code=201)
def propose_interview_slots(
    payload: InterviewSlotPropose,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    _ensure_slots_table(db)
    assert_application_access(db, payload.application_id, principal, allow_candidate=False)

    created = []
    try:
        for slot in payload.slots:
            if slot.scheduled_at.tzinfo is None or slot.scheduled_at.utcoffset() is None:
                raise HTTPException(422, "Proposed slot times must include a timezone")
            if slot.scheduled_at <= datetime.now(timezone.utc):
                raise HTTPException(422, "Proposed slot times must be in the future")
            if slot.interview_mode == "online":
                if not slot.meeting_link or not slot.meeting_link.strip().lower().startswith("https://"):
                    raise HTTPException(422, "Online interview slots require an HTTPS meeting link")
            if slot.interview_mode == "onsite" and (not slot.location or not slot.location.strip()):
                raise HTTPException(422, "Onsite interview slots require a location")

            sid = uuid4()
            row = db.execute(text("""
                INSERT INTO interview_proposed_slots (
                    id, application_id, hospital_id, proposed_by,
                    interview_round, scheduled_at, duration_minutes,
                    interview_mode, meeting_link, location, candidate_message, timezone, status
                )
                VALUES (
                    :id, :aid, :hid, :uid,
                    :round, :at, :duration,
                    :mode, :link, :location, :msg, :tz, 'available'
                )
                RETURNING id, application_id, interview_round, scheduled_at,
                          duration_minutes, interview_mode, meeting_link,
                          location, candidate_message, timezone, status, created_at
            """), {
                "id": sid,
                "aid": payload.application_id,
                "hid": principal.hospital_id,
                "uid": principal.user_id,
                "round": slot.interview_round,
                "at": slot.scheduled_at,
                "duration": slot.duration_minutes,
                "mode": slot.interview_mode,
                "link": slot.meeting_link,
                "location": slot.location,
                "msg": slot.candidate_message,
                "tz": (slot.timezone or "UTC").strip() or "UTC",
            }).mappings().first()
            created.append(dict(row))

        db.execute(text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type, entity_id, action, after_state, reason)
            VALUES
                (gen_random_uuid(), :hid, :uid, 'application', :aid, 'interview_slots_proposed',
                 CAST(:after AS jsonb), 'HR proposed interview slots for candidate selection')
        """), {
            "hid": principal.hospital_id,
            "uid": principal.user_id,
            "aid": payload.application_id,
            "after": json.dumps({"slot_count": len(created)}),
        })
        app_info = db.execute(text("""
            SELECT c.user_id AS candidate_user_id, j.title AS job_title
            FROM applications a
            JOIN candidates c ON c.id = a.candidate_id
            JOIN jobs j ON j.id = a.job_id
            WHERE a.id = :aid
        """), {"aid": payload.application_id}).mappings().first()
        if app_info and app_info["candidate_user_id"]:
            create_notification(
                db,
                app_info["candidate_user_id"],
                "slot_proposed",
                f"Interview slots proposed for {app_info['job_title']}",
                f"HR proposed {len(created)} interview slot(s). Open Interviews to choose your preferred time.",
                entity_type="interview",
                entity_id=payload.application_id,
            )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {"success": True, "slots": created}


@router.post("/interviews/slots/{slot_id}/book", status_code=201)
def book_proposed_slot(
    slot_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    _ensure_slots_table(db)
    try:
        slot = db.execute(text("""
            SELECT s.*, c.user_id AS candidate_user_id
            FROM interview_proposed_slots s
            JOIN applications a ON a.id = s.application_id
            JOIN candidates c ON c.id = a.candidate_id
            WHERE s.id = :sid
            FOR UPDATE
        """), {"sid": slot_id}).mappings().first()

        if not slot:
            raise HTTPException(404, "Proposed interview slot not found")

        if principal.is_hr:
            if slot["hospital_id"] != principal.hospital_id:
                raise HTTPException(403, "Interview slot access denied")
        elif slot["candidate_user_id"] != principal.user_id:
            raise HTTPException(403, "Interview slot access denied")

        if slot["status"] != "available":
            raise HTTPException(409, "This interview slot is no longer available")

        scheduled_at = slot["scheduled_at"]
        if scheduled_at <= datetime.now(timezone.utc):
            raise HTTPException(409, "This interview slot is already in the past")

        # Lock hospital to guarantee atomic conflict check
        db.execute(text("SELECT id FROM hospitals WHERE id = :hid FOR UPDATE"), {"hid": slot["hospital_id"]})

        end = scheduled_at + timedelta(minutes=slot["duration_minutes"])
        conflict = db.execute(text("""
            SELECT id
            FROM hros_interviews
            WHERE hospital_id = :hid
              AND interview_status = 'scheduled'
              AND scheduled_at < :end
              AND scheduled_at + duration_minutes * interval '1 minute' > :start
            FOR UPDATE
        """), {"hid": slot["hospital_id"], "start": scheduled_at, "end": end}).scalar()

        if conflict:
            raise HTTPException(409, "Selected slot conflicts with an already-booked interview")

        interview_id = uuid4()
        db.execute(text("""
            INSERT INTO hros_interviews (
                id, application_id, hospital_id, scheduled_by,
                interview_round, scheduled_at, duration_minutes,
                interview_mode, meeting_link, location, candidate_message, interview_status
            )
            VALUES (
                :id, :aid, :hid, :uid,
                :round, :at, :duration,
                :mode, :link, :location, :msg, 'scheduled'
            )
        """), {
            "id": interview_id,
            "aid": slot["application_id"],
            "hid": slot["hospital_id"],
            "uid": principal.user_id,
            "round": slot["interview_round"],
            "at": scheduled_at,
            "duration": slot["duration_minutes"],
            "mode": slot["interview_mode"],
            "link": slot["meeting_link"],
            "location": slot["location"],
            "msg": slot["candidate_message"],
        })

        db.execute(text("""
            UPDATE interview_proposed_slots
            SET status = 'booked', booked_interview_id = :iid
            WHERE id = :sid
        """), {"iid": interview_id, "sid": slot_id})

        db.execute(text("""
            UPDATE interview_proposed_slots
            SET status = 'expired'
            WHERE application_id = :aid AND id <> :sid AND status = 'available'
        """), {"aid": slot["application_id"], "sid": slot_id})

        enqueue(
            db,
            "send_interview_notification",
            {"interview_id": str(interview_id), "notification_type": "invitation"},
            f"interview-invitation:{interview_id}",
        )

        for hours in (24, 1):
            reminder_at = scheduled_at - timedelta(hours=hours)
            if reminder_at > datetime.now(timezone.utc):
                reminder_id = uuid4()
                key = f"interview:{interview_id}:{hours}h"
                db.execute(text("""
                    INSERT INTO interview_reminders
                        (id, interview_id, reminder_type, scheduled_at, status, idempotency_key)
                    VALUES (:rid, :iid, :type, :when, 'pending', :key)
                    ON CONFLICT (idempotency_key) DO NOTHING
                """), {
                    "rid": reminder_id,
                    "iid": interview_id,
                    "type": f"{hours}h",
                    "when": reminder_at,
                    "key": key,
                })
                enqueue(db, "reminder_send", {"reminder_id": str(reminder_id)}, f"reminder-send:{interview_id}:{hours}h")

        db.execute(text("""
            UPDATE applications SET status = 'interview_scheduled', updated_at = now()
            WHERE id = :aid
        """), {"aid": slot["application_id"]})

        db.execute(text("""
            INSERT INTO recruitment_audit_logs
                (id, hospital_id, actor_user_id, entity_type, entity_id, action, after_state, reason)
            VALUES
                (gen_random_uuid(), :hid, :uid, 'interview', :iid, 'slot_booked',
                 CAST(:after AS jsonb), 'Candidate/HR confirmed proposed interview slot')
        """), {
            "hid": slot["hospital_id"],
            "uid": principal.user_id,
            "iid": interview_id,
            "after": json.dumps({"slot_id": str(slot_id), "scheduled_at": scheduled_at.isoformat()}),
        })
        job_meta = db.execute(text("""
            SELECT j.title AS job_title, c.full_name AS candidate_name
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            JOIN candidates c ON c.id = a.candidate_id
            WHERE a.id = :aid
        """), {"aid": slot["application_id"]}).mappings().first()
        job_title = (job_meta["job_title"] if job_meta else "your application") or "your application"
        candidate_name = (job_meta["candidate_name"] if job_meta else "Candidate") or "Candidate"
        when_label = scheduled_at.strftime("%d %b %Y %H:%M UTC")
        notify_interview_scheduled(
            db,
            slot["candidate_user_id"],
            interview_id,
            job_title,
            when_text=when_label,
            mode=slot["interview_mode"],
        )
        notify_hospital_hr(
            db,
            slot["hospital_id"],
            "slot_booked",
            f"Interview confirmed: {candidate_name} ({job_title})",
            f"{slot['interview_round']} confirmed for {when_label} ({slot['interview_mode']}).",
            entity_type="interview",
            entity_id=interview_id,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "success": True,
        "interview_id": str(interview_id),
        "slot_id": str(slot_id),
        "status": "scheduled",
        "scheduled_at": scheduled_at,
    }


@router.get("/interviews/{interview_id}")
def get_interview(
    interview_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    row = db.execute(text("""
        SELECT i.id, i.interview_round, i.scheduled_at, i.duration_minutes,
               i.interview_mode, i.meeting_link, i.location, i.interview_status,
               i.candidate_message, i.application_id, i.hospital_id,
               j.title AS job_title, c.full_name AS candidate_name, c.user_id AS candidate_user_id
        FROM hros_interviews i
        JOIN applications a ON a.id = i.application_id
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE i.id = :id
    """), {"id": interview_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Interview not found")

    if principal.is_hr and row["hospital_id"] != principal.hospital_id:
        raise HTTPException(403, "Interview access denied")
    if not principal.is_hr and row["candidate_user_id"] != principal.user_id:
        raise HTTPException(403, "Interview access denied")

    return dict(row)




@router.post("/interviews/{interview_id}/cancel")
def cancel_interview(
    interview_id: UUID,
    reason: str = Query(..., min_length=5, max_length=1000),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    try:
        # Lock the interview to prevent concurrent cancellation.
        row = db.execute(
            text(
                """
                SELECT id, interview_status, scheduled_at
                FROM hros_interviews
                WHERE id = :id
                  AND hospital_id = :hid
                FOR UPDATE
                """
            ),
            {
                "id": interview_id,
                "hid": principal.hospital_id,
            },
        ).mappings().first()

        if not row:
            raise HTTPException(
                status_code=404,
                detail="Interview not found",
            )

        if row["interview_status"] != "scheduled":
            raise HTTPException(
                status_code=409,
                detail="Only scheduled interviews can be cancelled",
            )

        before_state = {
            "interview_status": row["interview_status"],
            "scheduled_at": row["scheduled_at"].isoformat(),
        }

        # Cancel the interview.
        db.execute(
            text(
                """
                UPDATE hros_interviews
                SET interview_status = 'cancelled',
                    updated_at = now()
                WHERE id = :id
                  AND hospital_id = :hid
                """
            ),
            {
                "id": interview_id,
                "hid": principal.hospital_id,
            },
        )

        # Cancel all pending reminders.
        db.execute(
            text(
                """
                UPDATE interview_reminders
                SET status = 'cancelled'
                WHERE interview_id = :id
                  AND status = 'pending'
                """
            ),
            {"id": interview_id},
        )

        # Cancel queued or waiting reminder jobs.
        db.execute(
            text(
                """
                UPDATE background_jobs
                SET status = 'cancelled',
                    locked_at = NULL,
                    locked_by = NULL,
                    updated_at = now()
                WHERE job_type = 'reminder_send'
                  AND status IN ('queued', 'retry_wait')
                  AND payload_json->>'reminder_id' IN (
                      SELECT id::text
                      FROM interview_reminders
                      WHERE interview_id = :id
                        AND status = 'cancelled'
                  )
                """
            ),
            {"id": interview_id},
        )

        # Record the cancellation in the audit log.
        db.execute(
            text(
                """
                INSERT INTO recruitment_audit_logs (
                    id,
                    hospital_id,
                    actor_user_id,
                    entity_type,
                    entity_id,
                    action,
                    before_state,
                    after_state,
                    reason
                )
                VALUES (
                    gen_random_uuid(),
                    :hid,
                    :uid,
                    'interview',
                    :iid,
                    'cancelled',
                    CAST(:before_state AS jsonb),
                    '{"interview_status": "cancelled"}'::jsonb,
                    :reason
                )
                """
            ),
            {
                "hid": principal.hospital_id,
                "uid": principal.user_id,
                "iid": interview_id,
                "before_state": json.dumps(
                    before_state,
                    default=str,
                ),
                "reason": reason,
            },
        )

        # Queue the candidate cancellation notification.
        enqueue(
            db,
            "send_interview_notification",
            {
                "interview_id": str(interview_id),
                "notification_type": "cancellation",
                "reason": reason,
            },
            f"interview-cancellation:{interview_id}",
        )

        cancel_meta = db.execute(text("""
            SELECT c.user_id AS candidate_user_id, j.title AS job_title
            FROM hros_interviews i
            JOIN applications a ON a.id = i.application_id
            JOIN candidates c ON c.id = a.candidate_id
            JOIN jobs j ON j.id = a.job_id
            WHERE i.id = :id
        """), {"id": interview_id}).mappings().first()
        if cancel_meta and cancel_meta["candidate_user_id"]:
            create_notification(
                db,
                cancel_meta["candidate_user_id"],
                "interview_cancelled",
                f"Interview cancelled for {cancel_meta['job_title']}",
                f"Reason: {reason}",
                entity_type="interview",
                entity_id=interview_id,
            )

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "success": True,
        "interview_id": str(interview_id),
        "status": "cancelled",
        "notification_queued": True,
    }

@router.post("/interviews/{interview_id}/complete")
def complete_interview(
    interview_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    row = db.execute(text("""
        SELECT id, interview_status FROM hros_interviews
        WHERE id = :id AND hospital_id = :hid
    """), {"id": interview_id, "hid": principal.hospital_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Interview not found")
    if row["interview_status"] != "scheduled":
        raise HTTPException(409, "Only scheduled interviews can be marked completed")

    db.execute(text("""
        UPDATE hros_interviews SET interview_status = 'completed', updated_at = now()
        WHERE id = :id
    """), {"id": interview_id})

    db.execute(text("""
        INSERT INTO recruitment_audit_logs
            (id, hospital_id, actor_user_id, entity_type, entity_id, action, after_state)
        VALUES (gen_random_uuid(), :hid, :uid, 'interview', :iid, 'completed',
                '{"status": "completed"}'::jsonb)
    """), {"hid": principal.hospital_id, "uid": principal.user_id, "iid": interview_id})

    db.commit()
    return {"interview_id": str(interview_id), "status": "completed"}


@router.post("/interviews/{interview_id}/feedback", status_code=201)
def submit_feedback(
    interview_id: UUID,
    payload: InterviewFeedbackCreate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    row = db.execute(text("""
        SELECT id, interview_status FROM hros_interviews
        WHERE id = :id AND hospital_id = :hid
    """), {"id": interview_id, "hid": principal.hospital_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Interview not found")
    if row["interview_status"] not in {"scheduled", "completed"}:
        raise HTTPException(409, "Feedback can only be submitted for scheduled or completed interviews")

    rec_map = {
        "strongly_recommend": "strong_hire",
        "recommend": "hire",
        "neutral": "undecided",
        "not_recommend": "no_hire",
        "strongly_not_recommend": "strong_no_hire",
    }
    rec_val = rec_map.get(payload.recommendation, payload.recommendation)

    fid = uuid4()
    db.execute(text("""
        INSERT INTO interview_feedback
            (id, interview_id, interviewer_id,
             overall_rating, technical_score, communication_score, culture_fit_score,
             strengths, concerns, recommendation, detailed_notes)
        VALUES (:id, :iid, :uid,
                :overall, :technical, :communication, :culture,
                :strengths, :concerns, :recommendation, :notes)
        ON CONFLICT (interview_id, interviewer_id) DO UPDATE SET
            overall_rating = EXCLUDED.overall_rating,
            technical_score = EXCLUDED.technical_score,
            communication_score = EXCLUDED.communication_score,
            culture_fit_score = EXCLUDED.culture_fit_score,
            strengths = EXCLUDED.strengths,
            concerns = EXCLUDED.concerns,
            recommendation = EXCLUDED.recommendation,
            detailed_notes = EXCLUDED.detailed_notes
    """), {
        "id": fid, "iid": interview_id, "uid": principal.user_id,
        "overall": payload.overall_rating, "technical": payload.technical_score,
        "communication": payload.communication_score, "culture": payload.culture_fit_score,
        "strengths": payload.strengths, "concerns": payload.concerns,
        "recommendation": rec_val, "notes": payload.detailed_notes,
    })
    db.commit()
    return {"feedback_id": str(fid), "interview_id": str(interview_id), "status": "submitted"}


@router.get("/interviews/{interview_id}/feedback")
def get_feedback(
    interview_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    row = db.execute(text("""
        SELECT f.id, f.interview_id, f.interviewer_id, f.overall_rating, f.technical_score,
               f.communication_score, f.culture_fit_score, f.strengths, f.concerns,
               f.recommendation, f.detailed_notes, f.submitted_at, f.created_at
        FROM interview_feedback f
        JOIN hros_interviews i ON i.id = f.interview_id
        WHERE f.interview_id = :iid AND i.hospital_id = :hid
    """), {"iid": interview_id, "hid": principal.hospital_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Feedback not found for this interview")
    return dict(row)


@router.patch("/interviews/{interview_id}")
def update_interview(
    interview_id: UUID,
    payload: InterviewUpdate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    changes = payload.model_dump(exclude_unset=True)

    if not changes:
        raise HTTPException(
            status_code=422,
            detail="No interview changes supplied",
        )

    required_fields = {
        "interview_status",
        "interview_round",
        "scheduled_at",
        "duration_minutes",
        "interview_mode",
    }

    for field in required_fields:
        if field in changes and changes[field] is None:
            raise HTTPException(
                status_code=422,
                detail=f"{field} cannot be null",
            )

    try:
        # Lock the hospital first to serialize booking changes.
        db.execute(
            text(
                "SELECT id FROM hospitals WHERE id = :hid FOR UPDATE"
            ),
            {"hid": principal.hospital_id},
        )

        # Lock the interview being updated.
        row = db.execute(
            text("""
                SELECT
                    id,
                    application_id,
                    interview_round,
                    scheduled_at,
                    duration_minutes,
                    interview_mode,
                    meeting_link,
                    location,
                    candidate_message,
                    interview_status
                FROM hros_interviews
                WHERE id = :id
                  AND hospital_id = :hid
                FOR UPDATE
            """),
            {
                "id": interview_id,
                "hid": principal.hospital_id,
            },
        ).mappings().first()

        if not row:
            raise HTTPException(
                status_code=404,
                detail="Interview not found",
            )

        before = dict(row)
        after = dict(row)

        allowed_fields = {
            "interview_status",
            "interview_round",
            "scheduled_at",
            "duration_minutes",
            "interview_mode",
            "meeting_link",
            "location",
            "candidate_message",
        }

        for key, value in changes.items():
            if key in allowed_fields:
                after[key] = value

        # Validate online interview details.
        if after["interview_mode"] == "online":
            link = after["meeting_link"]

            if not link or not link.strip().lower().startswith("https://"):
                raise HTTPException(
                    status_code=422,
                    detail="Online interviews require an HTTPS meeting link",
                )

        # Validate onsite interview details.
        if after["interview_mode"] == "onsite":
            location = after["location"]

            if not location or not location.strip():
                raise HTTPException(
                    status_code=422,
                    detail="Onsite interviews require a location",
                )

        schedule_changed = (
            after["scheduled_at"] != before["scheduled_at"]
            or after["duration_minutes"] != before["duration_minutes"]
        )

        status_changed = (
            after["interview_status"] != before["interview_status"]
        )

        # Only scheduled interviews can be rescheduled.
        if schedule_changed and after["interview_status"] != "scheduled":
            raise HTTPException(
                status_code=409,
                detail="Only scheduled interviews can be rescheduled",
            )

        if schedule_changed:
            scheduled_at = after["scheduled_at"]

            if (
                scheduled_at.tzinfo is None
                or scheduled_at.utcoffset() is None
            ):
                raise HTTPException(
                    status_code=422,
                    detail="Interview time must include a timezone",
                )

            if scheduled_at <= datetime.now(timezone.utc):
                raise HTTPException(
                    status_code=422,
                    detail="Interview must be scheduled in the future",
                )

            end = scheduled_at + timedelta(
                minutes=after["duration_minutes"]
            )

            # Prevent overlapping interviews at the same hospital.
            conflict = db.execute(
                text("""
                    SELECT id
                    FROM hros_interviews
                    WHERE hospital_id = :hid
                      AND id <> :id
                      AND interview_status = 'scheduled'
                      AND scheduled_at < :end
                      AND scheduled_at
                          + duration_minutes * interval '1 minute' > :start
                    LIMIT 1
                """),
                {
                    "hid": principal.hospital_id,
                    "id": interview_id,
                    "start": scheduled_at,
                    "end": end,
                },
            ).scalar()

            if conflict:
                raise HTTPException(
                    status_code=409,
                    detail="Interview slot conflicts with an existing booking",
                )

        # Apply the requested interview changes.
        update_fields = {
            key: value
            for key, value in changes.items()
            if key in allowed_fields
        }

        if update_fields:
            update_fields["updated_at"] = datetime.now(timezone.utc)

            assignments = ", ".join(
                f"{key} = :{key}"
                for key in update_fields
            )

            db.execute(
                text(
                    f"""
                    UPDATE hros_interviews
                    SET {assignments}
                    WHERE id = :id
                      AND hospital_id = :hid
                    """
                ),
                {
                    **update_fields,
                    "id": interview_id,
                    "hid": principal.hospital_id,
                },
            )

        # Cancel old reminders when the schedule changes
        # or the interview is no longer scheduled.
        if (
            schedule_changed
            or after["interview_status"] != "scheduled"
        ):
            db.execute(
                text("""
                    UPDATE interview_reminders
                    SET status = 'cancelled'
                    WHERE interview_id = :id
                      AND status = 'pending'
                """),
                {"id": interview_id},
            )

            # Also cancel queued or waiting jobs for those reminders.
            db.execute(
                text("""
                    UPDATE background_jobs
                    SET status = 'cancelled',
                        locked_at = NULL,
                        locked_by = NULL,
                        updated_at = now()
                    WHERE job_type = 'reminder_send'
                      AND status IN ('queued', 'retry_wait')
                      AND payload_json->>'reminder_id' IN (
                          SELECT id::text
                          FROM interview_reminders
                          WHERE interview_id = :id
                            AND status = 'cancelled'
                      )
                """),
                {"id": interview_id},
            )

        # Create replacement reminders after rescheduling.
        if schedule_changed:
            for hours in (24, 1):
                when = after["scheduled_at"] - timedelta(hours=hours)

                if when > datetime.now(timezone.utc):
                    reminder_id = uuid4()

                    key = (
                        f"interview:{interview_id}:{hours}h:"
                        f"{after['scheduled_at'].isoformat()}"
                    )

                    db.execute(
                        text("""
                            INSERT INTO interview_reminders
                                (
                                    id,
                                    interview_id,
                                    reminder_type,
                                    scheduled_at,
                                    status,
                                    idempotency_key
                                )
                            VALUES
                                (
                                    :rid,
                                    :iid,
                                    :type,
                                    :when,
                                    'pending',
                                    :key
                                )
                            ON CONFLICT (idempotency_key) DO NOTHING
                        """),
                        {
                            "rid": reminder_id,
                            "iid": interview_id,
                            "type": f"{hours}h",
                            "when": when,
                            "key": key,
                        },
                    )

                    enqueue(
                        db,
                        "reminder_send",
                        {"reminder_id": str(reminder_id)},
                        f"reminder-send:{key}",
                    )

        # Determine the audit action.
        action = (
            "rescheduled"
            if schedule_changed
            else "status_updated"
            if status_changed
            else "updated"
        )

        before_json = json.dumps(
            {
                key: str(value)
                if isinstance(value, (UUID, datetime))
                else value
                for key, value in before.items()
            }
        )

        after_json = json.dumps(
            {
                key: str(value)
                if isinstance(value, (UUID, datetime))
                else value
                for key, value in after.items()
            }
        )

        # Record the update in the audit log.
        db.execute(
            text("""
                INSERT INTO recruitment_audit_logs
                    (
                        id,
                        hospital_id,
                        actor_user_id,
                        entity_type,
                        entity_id,
                        action,
                        before_state,
                        after_state,
                        reason
                    )
                VALUES
                    (
                        gen_random_uuid(),
                        :hid,
                        :uid,
                        'interview',
                        :iid,
                        :action,
                        CAST(:before AS jsonb),
                        CAST(:after AS jsonb),
                        :reason
                    )
            """),
            {
                "hid": principal.hospital_id,
                "uid": principal.user_id,
                "iid": interview_id,
                "action": action,
                "before": before_json,
                "after": after_json,
                "reason": changes.get("reason"),
            },
        )

        db.commit()

    except HTTPException:
        db.rollback()
        raise

    except Exception:
        db.rollback()
        raise

    # Return the updated interview.
    updated = db.execute(
        text("""
            SELECT
                id,
                application_id,
                interview_round,
                scheduled_at,
                duration_minutes,
                interview_mode,
                meeting_link,
                location,
                candidate_message,
                interview_status,
                updated_at
            FROM hros_interviews
            WHERE id = :id
              AND hospital_id = :hid
        """),
        {
            "id": interview_id,
            "hid": principal.hospital_id,
        },
    ).mappings().first()

    return {
        "success": True,
        "message": "Interview updated successfully",
        "interview": dict(updated),
    }
