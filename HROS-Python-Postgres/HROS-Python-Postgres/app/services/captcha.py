"""Simple server-side text CAPTCHA for login / register forms.

Generates a random alphanumeric string, stores it in-memory keyed by a
random token, and validates it on form submission. CAPTCHA tokens expire
after 5 minutes.
"""

import random
import string
import time
import threading
from uuid import uuid4


_store: dict[str, tuple[str, float]] = {}
_lock = threading.Lock()

CAPTCHA_LENGTH = 5
CAPTCHA_TTL_SECONDS = 300  # 5 minutes
_CHARSET = string.ascii_uppercase.replace("O", "").replace("I", "") + string.digits


def generate() -> tuple[str, str]:
    """Return (token, captcha_text). The token is used to validate later."""
    _cleanup()
    text = "".join(random.choices(_CHARSET, k=CAPTCHA_LENGTH))
    token = uuid4().hex
    with _lock:
        _store[token] = (text.upper(), time.time())
    return token, text


def validate(token: str, user_input: str) -> bool:
    """Check the user's answer. Each token can only be validated once."""
    _cleanup()
    with _lock:
        entry = _store.pop(token, None)
    if not entry:
        return False
    stored_text, created_at = entry
    if time.time() - created_at > CAPTCHA_TTL_SECONDS:
        return False
    return user_input.strip().upper() == stored_text.upper()


def _cleanup():
    """Remove expired entries."""
    now = time.time()
    with _lock:
        expired = [k for k, (_, t) in _store.items() if now - t > CAPTCHA_TTL_SECONDS * 2]
        for k in expired:
            del _store[k]
