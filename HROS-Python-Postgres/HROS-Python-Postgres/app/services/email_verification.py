import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from app.core.config import settings
from app.services.email import EmailMessage, get_email_adapter

logger = logging.getLogger(__name__)

OTP_LIFETIME_MINUTES = 10
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_MAX_SENDS_PER_HOUR = 3
OTP_MAX_ATTEMPTS = 5


def _hash_code(user_id, code):
    value = f"{user_id}:{code}".encode("utf-8")
    return hmac.new(
        settings.jwt_secret.encode("utf-8"),
        value,
        hashlib.sha256,
    ).hexdigest()


def send_verification_code(db, user_id, email):
    recent = db.execute(
        text("""
            SELECT
                count(*) AS send_count,
                max(created_at) AS last_sent
            FROM email_verification_codes
            WHERE user_id = :user_id
              AND created_at > now() - interval '1 hour'
        """),
        {"user_id": user_id},
    ).mappings().one()

    if recent["send_count"] >= OTP_MAX_SENDS_PER_HOUR:
        return False, "The verification email limit has been reached. Try again later."

    if recent["last_sent"] is not None:
        elapsed = (
            datetime.now(timezone.utc) - recent["last_sent"]
        ).total_seconds()

        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            return False, "Please wait before requesting another verification code."

    code = f"{secrets.randbelow(1_000_000):06d}"
    code_hash = _hash_code(user_id, code)
    expires_at = datetime.now(timezone.utc) + timedelta(
        minutes=OTP_LIFETIME_MINUTES
    )

    try:
        db.execute(
            text("""
                UPDATE email_verification_codes
                SET used_at = now()
                WHERE user_id = :user_id
                  AND used_at IS NULL
            """),
            {"user_id": user_id},
        )

        db.execute(
            text("""
                INSERT INTO email_verification_codes
                    (user_id, code_hash, expires_at)
                VALUES
                    (:user_id, :code_hash, :expires_at)
            """),
            {
                "user_id": user_id,
                "code_hash": code_hash,
                "expires_at": expires_at,
            },
        )
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Could not store email verification code")
        return False, "Unable to send a verification code."

    message = EmailMessage(
        to=email,
        subject="Verify your HROS email address",
        body_text=(
            "Hello,\n\n"
            f"Your HROS verification code is: {code}\n\n"
            f"This code expires in {OTP_LIFETIME_MINUTES} minutes "
            "and can only be used once.\n\n"
            "If you did not create an HROS account, you can ignore this email.\n\n"
            "HROS Recruitment Team"
        ),
    )

    if not get_email_adapter().send(message):
        db.execute(
            text("""
                UPDATE email_verification_codes
                SET used_at = now()
                WHERE user_id = :user_id
                  AND code_hash = :code_hash
                  AND used_at IS NULL
            """),
            {"user_id": user_id, "code_hash": code_hash},
        )
        db.commit()
        return False, "The verification email could not be delivered. Please try again later."

    return True, "A verification code has been sent to your email address."


def verify_email_code(db, email, code):
    user = db.execute(
        text("""
            SELECT user_id, email, email_verified
            FROM user_credentials
            WHERE lower(email) = lower(:email)
            FOR UPDATE
        """),
        {"email": email.strip().lower()},
    ).mappings().first()

    if not user:
        return False, "The verification code is invalid or has expired."

    if user["email_verified"]:
        return True, "Your email address is already verified."

    row = db.execute(
        text("""
            SELECT id, code_hash, attempts
            FROM email_verification_codes
            WHERE user_id = :user_id
              AND used_at IS NULL
              AND expires_at > now()
            ORDER BY created_at DESC
            LIMIT 1
            FOR UPDATE
        """),
        {"user_id": user["user_id"]},
    ).mappings().first()

    if not row or row["attempts"] >= OTP_MAX_ATTEMPTS:
        return False, "The verification code is invalid or has expired."

    expected = _hash_code(user["user_id"], code)

    if not hmac.compare_digest(row["code_hash"].strip(), expected):
        db.execute(
            text("""
                UPDATE email_verification_codes
                SET attempts = attempts + 1,
                    used_at = CASE
                        WHEN attempts + 1 >= :max_attempts THEN now()
                        ELSE used_at
                    END
                WHERE id = :id
            """),
            {
                "id": row["id"],
                "max_attempts": OTP_MAX_ATTEMPTS,
            },
        )
        db.commit()
        return False, "The verification code is invalid or has expired."

    db.execute(
        text("""
            UPDATE user_credentials
            SET email_verified = true
            WHERE user_id = :user_id
        """),
        {"user_id": user["user_id"]},
    )

    db.execute(
        text("""
            UPDATE email_verification_codes
            SET used_at = now()
            WHERE user_id = :user_id
              AND used_at IS NULL
        """),
        {"user_id": user["user_id"]},
    )

    db.commit()
    return True, "Your email address has been verified. You can now sign in."
