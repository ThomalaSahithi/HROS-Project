"""OTP service using 2Factor.in free API (India) with email fallback.

Supports sending and verifying OTPs via SMS (2Factor.in free tier) or
email (using existing HROS email service). Falls back to email if SMS
provider is not configured or fails.

Environment variables:
  OTP_PROVIDER       = "2factor" | "email"  (default: "email")
  TWO_FACTOR_API_KEY = your 2factor.in API key
  OTP_LENGTH         = 6  (default)
  OTP_TTL_SECONDS    = 300 (5 minutes)
"""

import hashlib
import os
import random
import string
import threading
import time
from uuid import uuid4

import httpx


_otp_store: dict[str, tuple[str, float, int]] = {}  # key -> (otp_hash, created_at, attempts)
_lock = threading.Lock()

OTP_LENGTH = int(os.getenv("OTP_LENGTH", "6"))
OTP_TTL = int(os.getenv("OTP_TTL_SECONDS", "300"))
MAX_ATTEMPTS = 3
PROVIDER = os.getenv("OTP_PROVIDER", "email").lower()
TWO_FACTOR_KEY = os.getenv("TWO_FACTOR_API_KEY", "")


def _hash(otp: str) -> str:
    return hashlib.sha256(otp.encode()).hexdigest()


def _generate_otp() -> str:
    return "".join(random.choices(string.digits, k=OTP_LENGTH))


def send_otp(phone: str = "", email: str = "") -> dict:
    """Send OTP to phone (SMS) or email. Returns {session_id, channel}."""
    _cleanup()
    otp = _generate_otp()
    session_id = uuid4().hex

    sent = False
    channel = "email"

    # Try SMS via 2Factor.in
    if phone and PROVIDER == "2factor" and TWO_FACTOR_KEY:
        try:
            clean_phone = phone.strip().replace("+91", "").replace(" ", "")
            resp = httpx.get(
                f"https://2factor.in/API/V1/{TWO_FACTOR_KEY}/SMS/{clean_phone}/{otp}/HROS_OTP",
                timeout=10,
            )
            data = resp.json()
            if data.get("Status") == "Success":
                sent = True
                channel = "sms"
        except Exception:
            pass

    # Fallback to email
    if not sent and email:
        try:
            from app.services.email import send_email
            send_email(
                to=email,
                subject="HROS — Your verification code",
                body=f"Your HROS verification code is: {otp}\n\nThis code expires in 5 minutes. Do not share it with anyone.",
            )
            sent = True
            channel = "email"
        except Exception:
            pass

    # Even if delivery failed, store the OTP so dev/test can use it
    with _lock:
        _otp_store[session_id] = (_hash(otp), time.time(), 0)

    return {
        "session_id": session_id,
        "channel": channel,
        "sent": sent,
        # In development, include OTP for testing (remove in production)
        "_dev_otp": otp if os.getenv("ENVIRONMENT", "development") != "production" else None,
    }


def verify_otp(session_id: str, user_otp: str) -> bool:
    """Verify user-provided OTP against stored value."""
    _cleanup()
    with _lock:
        entry = _otp_store.get(session_id)
        if not entry:
            return False
        otp_hash, created_at, attempts = entry
        if time.time() - created_at > OTP_TTL:
            del _otp_store[session_id]
            return False
        if attempts >= MAX_ATTEMPTS:
            del _otp_store[session_id]
            return False
        if _hash(user_otp.strip()) == otp_hash:
            del _otp_store[session_id]
            return True
        _otp_store[session_id] = (otp_hash, created_at, attempts + 1)
        return False


def _cleanup():
    now = time.time()
    with _lock:
        expired = [k for k, (_, t, _) in _otp_store.items() if now - t > OTP_TTL * 2]
        for k in expired:
            del _otp_store[k]
