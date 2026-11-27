import json
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, require_hr, Principal
from app.api.deps import assert_application_access
from app.schemas.recruitment import JobOfferCreate, JobOfferUpdate

router = APIRouter()


@router.post("/applications/{application_id}/offers", status_code=201)
def create_offer(
    application_id: UUID,
    payload: JobOfferCreate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    app = assert_application_access(db, application_id, principal, allow_candidate=False)

    oid = uuid4()
    db.execute(text("""
        INSERT INTO job_offers
            (id, application_id, hospital_id, candidate_id,
             offered_salary, employment_type, start_date, offer_letter_text,
             expiry_date, status)
        VALUES
            (:id, :aid, :hid, :cid,
             :salary, :emp_type, :start_date, :letter,
             :expiry, 'draft')
    """), {
        "id": oid,
        "aid": application_id,
        "hid": principal.hospital_id,
        "cid": app["candidate_id"],
        "salary": payload.offered_salary,
        "emp_type": payload.employment_type,
        "start_date": payload.start_date,
        "letter": payload.offer_letter_text,
        "expiry": payload.expiry_date,
    })

    db.execute(text("""
        INSERT INTO recruitment_audit_logs
            (id, hospital_id, actor_user_id, entity_type, entity_id, action, after_state)
        VALUES (gen_random_uuid(), :hid, :uid, 'offer', :oid, 'created',
                '{"status": "draft"}'::jsonb)
    """), {"hid": principal.hospital_id, "uid": principal.user_id, "oid": oid})

    db.commit()
    return {"offer_id": str(oid), "application_id": str(application_id), "status": "draft"}


@router.get("/applications/{application_id}/offers")
def list_offers(
    application_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    assert_application_access(db, application_id, principal)

    rows = db.execute(text("""
        SELECT id, status, offered_salary, employment_type,
               start_date, expiry_date, created_at, updated_at
        FROM job_offers
        WHERE application_id = :aid
        ORDER BY created_at DESC
    """), {"aid": application_id}).mappings().all()

    return {"data": [dict(r) for r in rows]}


@router.get("/offers/{offer_id}")
def get_offer(
    offer_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    row = db.execute(text("""
        SELECT o.id, o.application_id, o.hospital_id, o.candidate_id,
               o.offered_salary, o.employment_type, o.start_date,
               o.offer_letter_text, o.expiry_date, o.status,
               o.created_at, o.updated_at,
               c.full_name AS candidate_name, j.title AS job_title
        FROM job_offers o
        JOIN candidates c ON c.id = o.candidate_id
        JOIN applications a ON a.id = o.application_id
        JOIN jobs j ON j.id = a.job_id
        WHERE o.id = :id
    """), {"id": offer_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Offer not found")

    # Access control
    if principal.is_hr:
        if row["hospital_id"] != principal.hospital_id:
            raise HTTPException(403, "Offer access denied")
    else:
        # Candidate: check they own this application
        assert_application_access(db, row["application_id"], principal)

    return dict(row)


@router.patch("/offers/{offer_id}")
def update_offer(
    offer_id: UUID,
    payload: JobOfferUpdate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    row = db.execute(text("""
        SELECT o.id, o.status, o.hospital_id, o.application_id,
               a.candidate_id, c.user_id AS candidate_user_id
        FROM job_offers o
        JOIN applications a ON a.id = o.application_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE o.id = :id
    """), {"id": offer_id}).mappings().first()

    if not row:
        raise HTTPException(404, "Offer not found")

    new_status = payload.status

    # HR can send, withdraw; candidate can accept/decline
    allowed_hr = {"sent", "withdrawn"}
    allowed_candidate = {"accepted", "declined"}

    if principal.is_hr:
        if row["hospital_id"] != principal.hospital_id:
            raise HTTPException(403, "Offer access denied")
        if new_status not in allowed_hr:
            raise HTTPException(422, f"HR can only set status to: {allowed_hr}")
    else:
        if row["candidate_user_id"] != principal.user_id:
            raise HTTPException(403, "Offer access denied")
        if new_status not in allowed_candidate:
            raise HTTPException(422, f"Candidate can only set status to: {allowed_candidate}")

    db.execute(text("""
        UPDATE job_offers SET status = :status, updated_at = now()
        WHERE id = :id
    """), {"status": new_status, "id": offer_id})

    db.execute(text("""
        INSERT INTO recruitment_audit_logs
            (id, hospital_id, actor_user_id, entity_type, entity_id, action, after_state)
        VALUES (gen_random_uuid(), :hid, :uid, 'offer', :oid, 'status_update',
                CAST(:state AS jsonb))
    """), {
        "hid": row["hospital_id"],
        "uid": principal.user_id,
        "oid": offer_id,
        "state": json.dumps({"status": new_status}),
    })

    db.commit()
    return {"offer_id": str(offer_id), "status": new_status}
