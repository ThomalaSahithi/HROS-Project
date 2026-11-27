
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, Principal

router = APIRouter()


class CandidateProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    qualifications: str | None = None
    experience_years: int | None = Field(default=None, ge=0, le=80)
    location: str | None = Field(default=None, max_length=200)
    linkedin_url: str | None = Field(default=None, max_length=500)
    summary: str | None = None


class HRProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    job_title: str | None = Field(default=None, max_length=200)
    department: str | None = Field(default=None, max_length=200)


@router.get("/profile/me")
def get_my_profile(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    account = db.execute(
        text("""
            SELECT p.role, uc.email
            FROM user_profiles p
            JOIN user_credentials uc ON uc.user_id = p.user_id
            WHERE p.user_id = :uid AND p.is_active = true
        """),
        {"uid": str(principal.user_id)},
    ).mappings().first()

    if not account:
        raise HTTPException(status_code=404, detail="User profile not found")

    if principal.role == "candidate":
        row = db.execute(
            text("""
                SELECT id AS candidate_id, full_name, phone,
                       qualifications, location, linkedin_url,
                       summary, experience_years
                FROM candidates
                WHERE user_id = :uid
            """),
            {"uid": str(principal.user_id)},
        ).mappings().first()

        profile = dict(row) if row else {
            "candidate_id": None,
            "full_name": None,
            "phone": None,
            "qualifications": None,
            "location": None,
            "linkedin_url": None,
            "summary": None,
            "experience_years": None,
        }

    elif principal.is_hr:
        row = db.execute(
            text("""
                SELECT full_name, phone, job_title, department
                FROM hr_profiles
                WHERE user_id = :uid
            """),
            {"uid": str(principal.user_id)},
        ).mappings().first()

        profile = dict(row) if row else {
            "full_name": None,
            "phone": None,
            "job_title": None,
            "department": None,
        }

    else:
        raise HTTPException(
            status_code=403,
            detail="Profile editing is not available for this role",
        )

    profile["email"] = account["email"]
    profile["role"] = account["role"]

    return {"success": True, "profile": profile}


@router.patch("/profile/me")
def update_my_profile(
    payload: dict[str, Any],
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    if principal.role == "candidate":
        model = CandidateProfileUpdate
    elif principal.is_hr:
        model = HRProfileUpdate
    else:
        raise HTTPException(
            status_code=403,
            detail="Profile editing is not available for this role",
        )

    try:
        validated = model.model_validate(payload)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors()) from exc

    updates = validated.model_dump(exclude_unset=True)

    if not updates:
        raise HTTPException(
            status_code=400,
            detail="No profile changes supplied",
        )

    uid = str(principal.user_id)

    if principal.role == "candidate":
        account_email = db.execute(
            text("""
                SELECT email
                FROM user_credentials
                WHERE user_id = :uid
            """),
            {"uid": uid},
        ).scalar()

        if not account_email:
            raise HTTPException(
                status_code=404,
                detail="Account email not found",
            )

        existing = db.execute(
            text("""
                SELECT id, full_name
                FROM candidates
                WHERE user_id = :uid
            """),
            {"uid": uid},
        ).mappings().first()

        full_name = updates.get("full_name")

        if full_name is not None:
            full_name = full_name.strip()
            if len(full_name) < 2:
                raise HTTPException(
                    status_code=400,
                    detail="Please enter your full name.",
                )
            updates["full_name"] = full_name

        if not existing and not full_name:
            raise HTTPException(
                status_code=400,
                detail="Please enter your full name to create your candidate profile.",
            )

        insert_values = {
            "uid": uid,
            "email": account_email,
            "full_name": full_name or existing["full_name"],
            "phone": updates.get("phone"),
            "qualifications": updates.get("qualifications"),
            "experience_years": updates.get("experience_years"),
            "location": updates.get("location"),
            "linkedin_url": updates.get("linkedin_url"),
            "summary": updates.get("summary"),
        }

        assignments = ", ".join(
            f"{column} = :{column}"
            for column in updates
        )

        result = db.execute(
            text(f"""
                INSERT INTO candidates (
                    user_id, email, full_name, phone,
                    qualifications, experience_years,
                    location, linkedin_url, summary
                )
                VALUES (
                    :uid, :email, :full_name, :phone,
                    :qualifications, :experience_years,
                    :location, :linkedin_url, :summary
                )
                ON CONFLICT (user_id)
                DO UPDATE SET
                    {assignments},
                    updated_at = now()
                RETURNING id
            """),
            {
                **insert_values,
                **updates,
            },
        ).scalar_one()

        db.commit()

        return {
            "success": True,
            "message": "Profile updated successfully",
            "candidate_id": str(result),
        }

    db.execute(
        text("""
            INSERT INTO hr_profiles (user_id)
            VALUES (:uid)
            ON CONFLICT (user_id) DO NOTHING
        """),
        {"uid": uid},
    )

    assignments = ", ".join(
        f"{column} = :{column}" for column in updates
    )
    updates["uid"] = uid

    db.execute(
        text(f"""
            UPDATE hr_profiles
            SET {assignments}, updated_at = now()
            WHERE user_id = :uid
        """),
        updates,
    )

    db.commit()

    return {
        "success": True,
        "message": "Profile updated successfully",
    }
