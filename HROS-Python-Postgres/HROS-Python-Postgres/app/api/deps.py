from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.security import Principal

def assert_application_access(db: Session, application_id: UUID, principal: Principal, allow_candidate: bool = True) -> dict:
    row=db.execute(text("""SELECT a.id application_id,a.job_id,j.hospital_id,j.title,c.id candidate_id,c.user_id candidate_user_id FROM applications a JOIN jobs j ON j.id=a.job_id JOIN candidates c ON c.id=a.candidate_id WHERE a.id=:id"""), {"id":application_id}).mappings().first()
    if not row: raise HTTPException(404,"Application not found")
    if principal.is_hr and row["hospital_id"]==principal.hospital_id: return dict(row)
    if allow_candidate and row["candidate_user_id"]==principal.user_id: return dict(row)
    raise HTTPException(403,"Application access denied")

def assert_vacancy_access(db: Session, vacancy_id: UUID, principal: Principal) -> dict:
    row=db.execute(text("SELECT id,hospital_id,title,description FROM jobs WHERE id=:id"), {"id":vacancy_id}).mappings().first()
    if not row: raise HTTPException(404,"Vacancy not found")
    if not principal.is_hr or row["hospital_id"]!=principal.hospital_id: raise HTTPException(403,"Vacancy access denied")
    return dict(row)
