from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import require_hr, Principal
from app.api.deps import assert_vacancy_access
from app.schemas.recruitment import VacancyUpdate

router = APIRouter()


@router.get("/vacancies")
def list_vacancies(
    status: str | None = Query(None),
    department: str | None = Query(None),
    search: str | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    offset = (page - 1) * per_page
    filters = ["j.hospital_id = :hid"]
    params: dict = {"hid": principal.hospital_id, "per_page": per_page, "offset": offset}

    if status:
        filters.append("j.status = :status")
        params["status"] = status
    if department:
        filters.append("j.department ILIKE :dept")
        params["dept"] = f"%{department}%"
    if search:
        filters.append("(j.title ILIKE :search OR j.description ILIKE :search)")
        params["search"] = f"%{search}%"

    where = " AND ".join(filters)

    rows = db.execute(text(f"""
        SELECT j.id, j.title, j.department, j.status, j.employment_type,
               j.application_deadline, j.created_at, j.updated_at,
               COUNT(a.id) AS application_count,
               COUNT(a.id) FILTER (WHERE a.status = 'shortlisted') AS shortlisted_count
        FROM jobs j
        LEFT JOIN applications a ON a.job_id = j.id
        WHERE {where}
        GROUP BY j.id
        ORDER BY j.created_at DESC
        LIMIT :per_page OFFSET :offset
    """), params).mappings().all()

    total = db.execute(text(f"""
        SELECT COUNT(*) FROM jobs j WHERE {where}
    """), params).scalar_one()

    return {
        "data": [dict(r) for r in rows],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@router.get("/vacancies/{vacancy_id}")
def get_vacancy(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    vac = assert_vacancy_access(db, vacancy_id, principal)

    # Latest approved requirements
    req = db.execute(text("""
        SELECT id, version_no, criteria, status, approved_at
        FROM job_requirement_versions
        WHERE vacancy_id = :vid AND status = 'approved'
        ORDER BY version_no DESC LIMIT 1
    """), {"vid": vacancy_id}).mappings().first()

    # Application stats
    stats = db.execute(text("""
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE status = 'shortlisted') AS shortlisted,
            COUNT(*) FILTER (WHERE status = 'interview_scheduled') AS interview_scheduled,
            COUNT(*) FILTER (WHERE status = 'selected') AS selected,
            COUNT(*) FILTER (WHERE status = 'rejected') AS rejected
        FROM applications WHERE job_id = :vid
    """), {"vid": vacancy_id}).mappings().first()

    return {
        **vac,
        "requirements": dict(req) if req else None,
        "application_stats": dict(stats) if stats else {},
    }


@router.patch("/vacancies/{vacancy_id}")
def update_vacancy(
    vacancy_id: UUID,
    payload: VacancyUpdate,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    assert_vacancy_access(db, vacancy_id, principal)
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(422, "No fields provided to update")

    set_clauses = ", ".join(f"{k} = :{k}" for k in updates)
    updates["id"] = vacancy_id
    updates["hid"] = principal.hospital_id

    row = db.execute(text(f"""
        UPDATE jobs SET {set_clauses}, updated_at = now()
        WHERE id = :id AND hospital_id = :hid
        RETURNING id, title, status, updated_at
    """), updates).mappings().first()

    if not row:
        raise HTTPException(404, "Vacancy not found")
    db.commit()
    return dict(row)


@router.delete("/vacancies/{vacancy_id}", status_code=200)
def close_vacancy(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    assert_vacancy_access(db, vacancy_id, principal)
    row = db.execute(text("""
        UPDATE jobs SET status = 'closed', updated_at = now()
        WHERE id = :id AND hospital_id = :hid
        RETURNING id, status, updated_at
    """), {"id": vacancy_id, "hid": principal.hospital_id}).mappings().first()
    if not row:
        raise HTTPException(404, "Vacancy not found")
    db.commit()
    return dict(row)


@router.get("/vacancies/{vacancy_id}/applications")
def vacancy_applications(
    vacancy_id: UUID,
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    assert_vacancy_access(db, vacancy_id, principal)
    offset = (page - 1) * per_page

    rows = db.execute(text("""
        SELECT a.id, a.status, a.applied_at, a.updated_at,
               c.full_name, c.id AS candidate_id,
               m.total_score AS match_score,
               s.status AS screening_status
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        LEFT JOIN LATERAL (
            SELECT total_score FROM candidate_job_matches
            WHERE application_id = a.id AND status = 'calculated'
            ORDER BY created_at DESC LIMIT 1
        ) m ON true
        LEFT JOIN LATERAL (
            SELECT status FROM candidate_screenings
            WHERE application_id = a.id
            ORDER BY submitted_at DESC NULLS LAST LIMIT 1
        ) s ON true
        WHERE a.job_id = :vid
        ORDER BY a.applied_at DESC
        LIMIT :per_page OFFSET :offset
    """), {"vid": vacancy_id, "per_page": per_page, "offset": offset}).mappings().all()

    total = db.execute(text(
        "SELECT COUNT(*) FROM applications WHERE job_id = :vid"
    ), {"vid": vacancy_id}).scalar_one()

    return {
        "data": [dict(r) for r in rows],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@router.get("/vacancies/{vacancy_id}/pipeline")
def vacancy_pipeline(
    vacancy_id: UUID,
    db: Session = Depends(get_db),
    principal: Principal = Depends(require_hr),
):
    assert_vacancy_access(db, vacancy_id, principal)

    rows = db.execute(text("""
        SELECT status, COUNT(*) AS count
        FROM applications
        WHERE job_id = :vid
        GROUP BY status
    """), {"vid": vacancy_id}).mappings().all()

    pipeline = {r["status"]: r["count"] for r in rows}
    return {"vacancy_id": str(vacancy_id), "pipeline": pipeline}
