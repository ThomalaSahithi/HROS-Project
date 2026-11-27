
from dataclasses import dataclass
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db

bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class Principal:
    user_id: UUID
    role: str
    hospital_id: UUID | None

    @property
    def is_hr(self) -> bool:
        return self.role in {"recruiter", "hr_manager", "admin"}


def get_principal(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> Principal:
    token = None

    if isinstance(credentials, HTTPAuthorizationCredentials):
        token = credentials.credentials

    if not token:
        token = request.cookies.get("hros_access_token")

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            audience=settings.jwt_audience,
        )
        user_id = UUID(str(claims["sub"]))
    except Exception as exc:
        raise HTTPException(
            status_code=401,
            detail="Invalid access token",
        ) from exc

    db.execute(
        text("SELECT set_config('app.user_id', :uid, true)"),
        {"uid": str(user_id)},
    )

    row = db.execute(
        text("""
            SELECT role, hospital_id
            FROM user_profiles
            WHERE user_id = :uid AND is_active = true
        """),
        {"uid": user_id},
    ).mappings().first()

    if not row:
        raise HTTPException(
            status_code=403,
            detail="Active HROS profile not found",
        )

    return Principal(
        user_id=user_id,
        role=row["role"],
        hospital_id=row["hospital_id"],
    )


def require_hr(
    principal: Principal = Depends(get_principal),
) -> Principal:
    if not principal.is_hr or not principal.hospital_id:
        raise HTTPException(
            status_code=403,
            detail="Authorized hospital HR access required",
        )

    return principal
