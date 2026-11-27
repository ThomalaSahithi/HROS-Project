import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.auth import hash_password
from app.core.config import settings
from app.core.db import get_db
from app.services.email import EmailMessage, get_email_adapter


router = APIRouter(prefix="/auth")


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    full_name: str = Field(min_length=2, max_length=200)
    phone: str = Field(min_length=7, max_length=30)
    role: str = Field(default="candidate", max_length=32)
    department: str | None = Field(default=None, max_length=200)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=12, max_length=128)



GENERIC_RESET_MESSAGE = (
    "If an account exists for that email, password reset instructions will be sent."
)


def _resolve_admin_hospital_id(db: Session, department: str | None = None):
    existing_hid = db.execute(
        text("SELECT id FROM hospitals ORDER BY created_at ASC LIMIT 1")
    ).scalar()
    if existing_hid:
        return existing_hid
    new_hid = uuid4()
    hospital_name = (department or "").strip() or "HROS General Hospital"
    db.execute(
        text("INSERT INTO hospitals (id, name) VALUES (:id, :name)"),
        {"id": new_hid, "name": hospital_name},
    )
    return new_hid


@router.post("/register", status_code=201)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = str(payload.email).strip().lower()
    full_name = payload.full_name.strip()
    phone = payload.phone.strip()
    target_role = (
        "admin"
        if str(payload.role or "").strip().lower() == "admin"
        else "candidate"
    )

    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Please enter your full name.")

    if len(phone) < 7:
        raise HTTPException(status_code=400, detail="Please enter a valid phone number.")

    user_id = uuid4()
    candidate_id = uuid4()

    try:
        existing = db.execute(
            text("""
                SELECT 1
                FROM user_credentials
                WHERE lower(email) = :email
            """),
            {"email": email},
        ).first()

        if existing:
            raise HTTPException(
                status_code=409,
                detail="An account with this email already exists.",
            )

        hospital_id = (
            _resolve_admin_hospital_id(db, payload.department)
            if target_role == "admin"
            else None
        )

        db.execute(
            text("""
                INSERT INTO user_profiles (user_id, role, hospital_id)
                VALUES (:user_id, :role, :hospital_id)
            """),
            {"user_id": user_id, "role": target_role, "hospital_id": hospital_id},
        )

        db.execute(
            text("""
                INSERT INTO user_credentials (user_id, email, password_hash) VALUES (:user_id, :email, :password_hash)
            """),
            {
                "user_id": user_id,
                "email": email,
                "password_hash": hash_password(payload.password),
            },
        )

        if target_role == "candidate":
            db.execute(
                text("""
                    INSERT INTO candidates (id, user_id, full_name, email, phone)
                    VALUES (:id, :user_id, :full_name, :email, :phone)
                """),
                {
                    "id": candidate_id,
                    "user_id": user_id,
                    "full_name": full_name,
                    "email": email,
                    "phone": phone,
                },
            )

        db.commit()

    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists.",
        )
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to create your account.",
        )

    return {
        "success": True,
        "user_id": str(user_id),
        "email": email,
        "role": target_role,
        "message": f"Your {target_role} account has been created. You can now sign in.",
    }


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
):
    email = str(payload.email).strip().lower()

    user = db.execute(
        text("""
            SELECT user_id, email
            FROM user_credentials
            WHERE lower(email) = :email
        """),
        {"email": email},
    ).mappings().first()

    if not user:
        return {"success": True, "message": GENERIC_RESET_MESSAGE}

    recent_count = db.execute(
        text("""
            SELECT count(*)
            FROM password_reset_tokens
            WHERE user_id = :user_id
              AND created_at > now() - interval '1 hour'
        """),
        {"user_id": user["user_id"]},
    ).scalar_one()

    if recent_count >= 3:
        return {"success": True, "message": GENERIC_RESET_MESSAGE}

    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=30)

    try:
        # Only the newest active reset link remains valid.
        db.execute(
            text("""
                UPDATE password_reset_tokens
                SET used_at = now()
                WHERE user_id = :user_id
                  AND used_at IS NULL
            """),
            {"user_id": user["user_id"]},
        )

        db.execute(
            text("""
                INSERT INTO password_reset_tokens
                    (user_id, token_hash, expires_at)
                VALUES
                    (:user_id, :token_hash, :expires_at)
            """),
            {
                "user_id": user["user_id"],
                "token_hash": token_hash,
                "expires_at": expires_at,
            },
        )

        db.commit()

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to process the password reset request.",
        )

    reset_url = (
        f"{settings.frontend_origin.rstrip('/')}"
        f"/auth/update-password?token={raw_token}"
    )

    message = EmailMessage(
        to=user["email"],
        subject="Reset your HROS password",
        body_text=(
            "Hello,\n\n"
            "We received a request to reset your HROS password.\n\n"
            f"Use this link within 30 minutes:\n{reset_url}\n\n"
            "If you did not request this change, you can ignore this email.\n\n"
            "HROS Recruitment Team"
        ),
    )

    get_email_adapter().send(message)

    return {"success": True, "message": GENERIC_RESET_MESSAGE}


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
):
    token_hash = hashlib.sha256(
        payload.token.encode("utf-8")
    ).hexdigest()

    try:
        token_row = db.execute(
            text("""
                SELECT id, user_id
                FROM password_reset_tokens
                WHERE token_hash = :token_hash
                  AND used_at IS NULL
                  AND expires_at > now()
                FOR UPDATE
            """),
            {"token_hash": token_hash},
        ).mappings().first()

        if not token_row:
            db.rollback()
            raise HTTPException(
                status_code=400,
                detail="This password reset link is invalid or has expired.",
            )

        db.execute(
            text("""
                UPDATE user_credentials
                SET password_hash = :password_hash
                WHERE user_id = :user_id
            """),
            {
                "password_hash": hash_password(payload.password),
                "user_id": token_row["user_id"],
            },
        )

        # Consume this token and invalidate any other outstanding reset links.
        db.execute(
            text("""
                UPDATE password_reset_tokens
                SET used_at = now()
                WHERE user_id = :user_id
                  AND used_at IS NULL
            """),
            {"user_id": token_row["user_id"]},
        )

        db.commit()

    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to reset your password.",
        )

    return {"success": True, "message": "Your password has been updated."}



# ---------------------------------------------------------------------------
# CAPTCHA
# ---------------------------------------------------------------------------

@router.get('/captcha/refresh', tags=['captcha'])
def captcha_refresh():
    from app.services.captcha import generate
    token, captcha_text = generate()
    return {'token': token, 'text': captcha_text}

@router.post('/captcha/validate', tags=['captcha'])
def captcha_validate_endpoint(payload: dict):
    from app.services.captcha import validate
    token = payload.get('token', '')
    answer = payload.get('answer', '')
    return {'valid': validate(token, answer)}

# ---------------------------------------------------------------------------
# OTP
# ---------------------------------------------------------------------------

@router.post('/send-otp', tags=['otp'])
def send_otp_endpoint(payload: dict):
    from app.services.otp import send_otp as _send
    phone = payload.get('phone', '')
    email = payload.get('email', '')
    if not phone and not email:
        raise HTTPException(422, 'Phone or email required')
    result = _send(phone=phone, email=email)
    resp = {'session_id': result['session_id'], 'channel': result['channel'], 'sent': result['sent']}
    if result.get('_dev_otp'):
        resp['_dev_otp'] = result['_dev_otp']
    return resp

@router.post('/check-email', tags=['otp'])
def check_email_endpoint(payload: dict, db: Session = Depends(get_db)):
    email = payload.get('email', '').strip().lower()
    if not email:
        raise HTTPException(422, 'Email required')
    exists = db.execute(text("SELECT 1 FROM user_credentials WHERE lower(email)=lower(:e)"), {'e': email}).first() is not None
    return {'exists': exists}

@router.post('/verify-and-register', tags=['otp'])
def verify_and_register(payload: dict, db: Session = Depends(get_db)):
    from app.services.otp import verify_otp as _verify
    session_id = payload.get('session_id', '')
    otp = payload.get('otp', '')
    full_name = payload.get('full_name', '').strip()
    email = payload.get('email', '').strip().lower()
    phone = payload.get('phone', '').strip()
    password = payload.get('password', '')
    department = str(payload.get('department', '') or '').strip()
    target_role = (
        'admin'
        if str(payload.get('role', '')).strip().lower() == 'admin'
        else 'candidate'
    )
    if not all([full_name, email, phone, password]):
        raise HTTPException(422, 'All fields are required')
    if len(password) < 12:
        raise HTTPException(422, 'Password must be at least 12 characters')
    if not _verify(session_id, otp):
        raise HTTPException(400, 'Invalid or expired OTP. Please try again.')
    if db.execute(text("SELECT 1 FROM user_credentials WHERE lower(email)=lower(:e)"), {'e': email}).first():
        raise HTTPException(409, 'An account with this email already exists.')
    uid = uuid4()
    cid = uuid4()
    hospital_id = _resolve_admin_hospital_id(db, department) if target_role == 'admin' else None
    db.execute(
        text("INSERT INTO user_profiles(user_id,role,hospital_id) VALUES(:uid,:role,:hid)"),
        {'uid': uid, 'role': target_role, 'hid': hospital_id},
    )
    db.execute(
        text("INSERT INTO user_credentials(user_id,email,password_hash) VALUES(:uid,:email,:pw)"),
        {'uid': uid, 'email': email, 'pw': hash_password(password)},
    )
    if target_role == 'candidate':
        db.execute(
            text("INSERT INTO candidates(id,user_id,full_name,email,phone) VALUES(:id,:uid,:name,:email,:phone)"),
            {'id': cid, 'uid': uid, 'name': full_name, 'email': email, 'phone': phone},
        )
    db.commit()
    return {'registered': True, 'email': email, 'role': target_role}
