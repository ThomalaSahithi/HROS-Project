
from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from pwdlib.hashers.bcrypt import BcryptHasher
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings


# Argon2 is used for new passwords; bcrypt supports migrated Supabase passwords.
password_hash = PasswordHash((Argon2Hasher(), BcryptHasher()))


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    try:
        return password_hash.verify(password, hashed_password)
    except Exception:
        return False


def authenticate(db: Session, email: str, password: str):
    row = db.execute(
        text("""
            SELECT user_id, password_hash
            FROM user_credentials
            WHERE lower(email) = lower(:email)
        """),
        {"email": email.strip().lower()},
    ).mappings().first()

    if not row or not verify_password(password, row["password_hash"]):
        return None

    now = datetime.now(timezone.utc)

    payload = {
        "sub": str(row["user_id"]),
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "iat": now,
        "exp": now + timedelta(hours=8),
    }

    token = jwt.encode(
        payload,
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )

    return {"user_id": row["user_id"], "token": token}
