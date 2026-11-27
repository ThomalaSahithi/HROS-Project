"""
HROS AI Chat Service — Enhanced multi-turn, role-aware assistant.

Priority chain:
  1. Google Gemini (GEMINI_API_KEY)
  2. OpenAI-compatible (OPENAI_API_KEY)
  3. Deterministic fallback (always available)

Features:
- Multi-turn conversation history (last N messages from DB)
- Intent detection and routing
- Role-based context injection
- Quick-reply suggestion chips
- Telemetry: latency + token counts
"""

from __future__ import annotations

import logging
import time
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Intent labels
# ---------------------------------------------------------------------------
INTENT_KEYWORDS: dict[str, list[str]] = {
    "vacancy_count": [
        "how many vacancies", "how many vacancy", "number of vacancies",
        "count vacancies", "total vacancies", "vacancy count",
        "how many jobs", "number of jobs", "count jobs",
    ],
    "application_count": [
        "how many applications", "application count",
        "number of applications", "total applications",
        "how many applications did i get", "how many applications do i have",
    ],
    "greeting": ["hello", "hi", "hey", "good morning", "good afternoon", "good evening", "howdy"],
    "application_status": [
        "my application", "application status", "track application", "applications",
        "did i apply", "applied", "where is my application", "review my application",
        "did i selected", "did i get selected", "am i selected", "got selected",
        "selected for any", "selected for", "selection status", "shortlisted",
        "am i shortlisted", "did i get shortlisted", "hired", "got hired",
        "job offer", "any offer", "rejected", "was i rejected", "selected",
    ],
    "job_search": [
        "job opening", "vacancy", "vacancies", "published vacancy", "published vacancies", "available job", "published job", "job opportunities",
        "show me jobs", "show me available", "open positions", "hiring", "openings", "find jobs",
        "what jobs", "looking for work", "searching for",
        "recruitment updates", "latest recruitment", "latest vacancies",
        "recent vacancies", "latest job openings", "recent job openings", "latest jobs",
    ],
    "recruitment_process": [
        "how do i apply", "how to apply", "recruitment process", "application process",
        "steps to apply", "what is the process", "how can i apply",
    ],
    "interview_info": [
        "interview", "scheduled interview", "interview date", "interview mode",
        "online interview", "onsite interview", "phone interview", "my interview",
    ],
    "hr_analytics": [
        "application summary", "application statistics", "how many applications",
        "analytics", "metrics", "dashboard", "total candidates", "pipeline",
    ],
    "support": [
        "help", "support", "issue", "problem", "technical", "bug", "error", "escalate",
        "contact hr", "need assistance",
    ],
}

ROLE_SUGGESTIONS: dict[str, list[str]] = {
    "candidate": [
        "Show me available job openings",
        "What is my application status?",
        "Explain the recruitment process",
        "When is my interview?",
    ],
    "hr": [
        "Show application summary",
        "List published vacancies",
        "How many candidates are shortlisted?",
        "Show interview schedule",
    ],
}


# ---------------------------------------------------------------------------
# Intent detection
# ---------------------------------------------------------------------------

def detect_intent(message: str) -> str:
    """Return the best-matching intent label for a message."""
    msg = message.lower()
    for intent, keywords in INTENT_KEYWORDS.items():
        if any(kw in msg for kw in keywords):
            return intent
    return "general"


def role_suggestion_chips(role: str) -> list[str]:
    if role in {"recruiter", "hr_manager", "admin"}:
        return ROLE_SUGGESTIONS["hr"]
    return ROLE_SUGGESTIONS["candidate"]


# ---------------------------------------------------------------------------
# Database context builders
# ---------------------------------------------------------------------------

def _database_context(db: Session, role: str, hospital_id: Any, user_id: Any = None) -> str:
    """Fetch only records the signed-in user is authorized to see."""
    if role in {"recruiter", "hr_manager", "admin"} and hospital_id:
        jobs = db.execute(
            text("""
                SELECT title, department, qualifications, experience_required,
                       employment_type, status
                FROM jobs WHERE hospital_id=:hid
                ORDER BY created_at DESC LIMIT 20
            """),
            {"hid": hospital_id},
        ).mappings().all()
        apps = db.execute(
            text("""
                SELECT c.full_name, j.title, a.status
                FROM applications a
                JOIN candidates c ON c.id=a.candidate_id
                JOIN jobs j ON j.id=a.job_id
                WHERE j.hospital_id=:hid
                ORDER BY a.applied_at DESC LIMIT 20
            """),
            {"hid": hospital_id},
        ).mappings().all()
        interviews = db.execute(
            text("""
                SELECT c.full_name, j.title, i.scheduled_at, i.interview_mode, i.interview_status
                FROM hros_interviews i
                JOIN applications a ON a.id=i.application_id
                JOIN candidates c ON c.id=a.candidate_id
                JOIN jobs j ON j.id=a.job_id
                WHERE i.hospital_id=:hid
                ORDER BY i.scheduled_at DESC LIMIT 10
            """),
            {"hid": hospital_id},
        ).mappings().all()
    else:
        jobs = db.execute(
            text("""
                SELECT title, department, qualifications, experience_required, employment_type
                FROM jobs WHERE status='published' ORDER BY created_at DESC LIMIT 20
            """)
        ).mappings().all()
        apps = []
        interviews = []
        if user_id:
            apps = db.execute(
                text("""
                    SELECT j.title, a.status, a.applied_at
                    FROM applications a
                    JOIN candidates c ON c.id=a.candidate_id
                    JOIN jobs j ON j.id=a.job_id
                    WHERE c.user_id=:uid
                    ORDER BY a.applied_at DESC LIMIT 10
                """),
                {"uid": user_id},
            ).mappings().all()
            interviews = db.execute(
                text("""
                    SELECT j.title, i.scheduled_at, i.interview_mode, i.interview_status
                    FROM hros_interviews i
                    JOIN applications a ON a.id=i.application_id
                    JOIN candidates c ON c.id=a.candidate_id
                    JOIN jobs j ON j.id=a.job_id
                    WHERE c.user_id=:uid
                    ORDER BY i.scheduled_at DESC LIMIT 5
                """),
                {"uid": user_id},
            ).mappings().all()

    parts: list[str] = []
    if jobs:
        parts.append("VACANCIES:\n" + "\n".join(
            f"- {j['title']} | {j.get('department', '')} | {j.get('status', 'published')}"
            for j in jobs
        ))
    if apps:
        parts.append("APPLICATIONS:\n" + "\n".join(
            f"- {a.get('full_name', '')} applied for {a['title']} — status: {a['status']}"
            for a in apps
        ))
    if interviews:
        parts.append("INTERVIEWS:\n" + "\n".join(
            f"- {iv.get('full_name', '')} for {iv['title']} on {iv.get('scheduled_at', 'TBD')} ({iv.get('interview_mode', '')})"
            for iv in interviews
        ))
    return "\n\n".join(parts) if parts else "(No HROS records found for this user.)"


# ---------------------------------------------------------------------------
# Conversation history
# ---------------------------------------------------------------------------

def _fetch_conversation_history(
    db: Session, conversation_id: Any, limit: int = 10
) -> list[dict]:
    """Return previous messages for multi-turn context."""
    if not conversation_id:
        return []
    try:
        rows = db.execute(
            text("""
                SELECT role, content
                FROM hros_chat_messages
                WHERE conversation_id = :cid
                ORDER BY created_at DESC
                LIMIT :lim
            """),
            {"cid": conversation_id, "lim": limit},
        ).mappings().all()
        return [dict(r) for r in reversed(rows)]
    except Exception:
        return []


# ---------------------------------------------------------------------------
# System prompt builder
# ---------------------------------------------------------------------------

def _build_system_prompt(role: str, context: str) -> str:
    base = (
        "You are HROS Assistant, a professional and empathetic healthcare recruitment support assistant. "
        "HROS stands for Hospital Recruitment Operating System. "
        "Respond clearly, politely, and professionally. "
        "Help with vacancies, applications, interviews, candidate guidance, and HR recruitment operations. "
        "Use the supplied HROS database context as the single source of truth. "
        "Never invent vacancies, application statuses, interview dates, policies, or actions. "
        "If information is absent from the context, say so and direct the user to the appropriate HROS page or HR team. "
        "Do not claim to submit applications or change records — the user must use the relevant HROS action. "
        "For candidates, never disclose other users' data. "
        "For HR, only discuss the authorized hospital context. "
        "AI suggestions are advisory; authorized HR personnel make all final recruitment decisions. "
        "Keep answers structured, concise, and use markdown formatting (bullet lists, bold for emphasis) where it aids readability. "
        f"Signed-in role: {role}.\n\n"
        f"DATABASE CONTEXT:\n{context}"
    )
    return base


# ---------------------------------------------------------------------------
# LLM providers
# ---------------------------------------------------------------------------

def _gemini_reply(
    message: str,
    role: str,
    context: str,
    history: list[dict],
) -> tuple[str | None, int, int]:
    """Call Google Gemini API with retry for transient errors.

    Returns (reply, prompt_tokens, completion_tokens).
    Retries up to 3 times on 429 (rate-limit) and 503 (overload) with
    exponential backoff (1 s, 2 s, 4 s).
    """
    api_key = settings.gemini_api_key
    if not api_key:
        return None, 0, 0

    system_prompt = _build_system_prompt(role, context)

    # Build contents array for Gemini (user/model turns + current)
    contents: list[dict] = []
    for h in history:
        gemini_role = "user" if h["role"] == "user" else "model"
        contents.append({"role": gemini_role, "parts": [{"text": h["content"]}]})
    # Add current user message
    contents.append({"role": "user", "parts": [{"text": message}]})

    payload = {
        "contents": contents,
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "generationConfig": {
            "temperature": 0.3,
            "maxOutputTokens": 1024,
        },
    }

    model = settings.gemini_model
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"

    max_retries = 3
    for attempt in range(max_retries + 1):
        try:
            response = httpx.post(url, json=payload, timeout=35.0)
            response.raise_for_status()
            data = response.json()
            candidates = data.get("candidates", [])
            if not candidates:
                logger.warning("Gemini returned no candidates. Response: %s", data)
                return None, 0, 0
            content = candidates[0]["content"]["parts"][0]["text"]
            usage = data.get("usageMetadata", {})
            prompt_tokens = usage.get("promptTokenCount", 0)
            completion_tokens = usage.get("candidatesTokenCount", 0)
            logger.info(
                "Gemini reply OK \u2014 model=%s tokens_in=%d tokens_out=%d",
                model, prompt_tokens, completion_tokens,
            )
            return content.strip(), prompt_tokens, completion_tokens
        except httpx.HTTPStatusError as exc:
            status = exc.response.status_code
            if status in (429, 503) and attempt < max_retries:
                wait = 2 ** attempt  # 1s, 2s, 4s
                logger.warning(
                    "Gemini %s (attempt %d/%d) \u2014 retrying in %ds",
                    status, attempt + 1, max_retries + 1, wait,
                )
                time.sleep(wait)
                continue
            logger.warning(
                "Gemini HTTP error %s \u2014 %s",
                status, exc.response.text[:300],
            )
            return None, 0, 0
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
            logger.warning("Gemini call failed: %s", exc)
            return None, 0, 0

    return None, 0, 0


def _openai_reply(
    message: str,
    role: str,
    context: str,
    history: list[dict],
) -> tuple[str | None, int, int]:
    """Call OpenAI-compatible API. Returns (reply, prompt_tokens, completion_tokens)."""
    api_key = settings.openai_api_key
    if not api_key:
        return None, 0, 0

    system_prompt = _build_system_prompt(role, context)

    messages: list[dict] = [{"role": "system", "content": system_prompt}]
    for h in history:
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": message})

    try:
        response = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": settings.openai_model,
                "temperature": 0.3,
                "max_tokens": 1024,
                "messages": messages,
            },
            timeout=35.0,
        )
        response.raise_for_status()
        data = response.json()
        content = data["choices"][0]["message"]["content"]
        usage = data.get("usage", {})
        prompt_tokens = usage.get("prompt_tokens", 0)
        completion_tokens = usage.get("completion_tokens", 0)
        result = content.strip() if isinstance(content, str) and content.strip() else None
        if result:
            logger.info(
                "OpenAI reply OK \u2014 model=%s tokens_in=%d tokens_out=%d",
                settings.openai_model, prompt_tokens, completion_tokens,
            )
        return result, prompt_tokens, completion_tokens
    except httpx.HTTPStatusError as exc:
        logger.warning(
            "OpenAI HTTP error %s \u2014 %s",
            exc.response.status_code, exc.response.text[:300],
        )
        return None, 0, 0
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
        logger.warning("OpenAI call failed: %s", exc)
        return None, 0, 0


# ---------------------------------------------------------------------------
# Deterministic fallback responses
# ---------------------------------------------------------------------------

def _deterministic_reply(
    db: Session,
    role: str,
    hospital_id: Any,
    user_id: Any,
    message: str,
    intent: str,
) -> str | None:
    """Return a structured answer for well-known intents without an LLM."""
    msg = message.lower().strip()

    # Greeting
    if intent == "greeting":
        is_hr = role in {"recruiter", "hr_manager", "admin"}
        role_label = "HR Manager" if role == "hr_manager" else role.replace("_", " ").title()

        if is_hr:
            help_options = (
                "- Review recruitment and application summaries\n"
                "- View published vacancies\n"
                "- Track shortlisted candidates\n"
                "- Manage interview schedules\n"
            )
        else:
            help_options = (
                "- Find available job openings\n"
                "- Track your application status\n"
                "- View your interview schedule\n"
                "- Understand the recruitment process\n"
            )

        return (
            "Hello! Welcome to HROS Assistant. I'm here to help you with recruitment information.\n\n"
            f"You are signed in as **{role_label}**. Here's what I can help you with:\n"
            f"{help_options}\n"
            "What would you like to know?"
        )

    # Vacancy count
    if intent == "vacancy_count":
        if role in {"recruiter", "hr_manager", "admin"} and hospital_id:
            count = db.execute(
                text("""
                    SELECT count(*) FROM jobs
                    WHERE hospital_id=:hid AND status='published'
                """),
                {"hid": hospital_id},
            ).scalar_one()
            return f"Your hospital currently has **{count} published vacancies**."
        count = db.execute(
            text("SELECT count(*) FROM jobs WHERE status='published'")
        ).scalar_one()
        return f"HROS currently has **{count} published vacancies**."

    # Application count
    if intent == "application_count":
        if role == "candidate" and user_id:
            candidate_id = db.execute(
                text("SELECT id FROM candidates WHERE user_id=:uid"),
                {"uid": user_id},
            ).scalar()

            if not candidate_id:
                return "I could not find a candidate profile linked to your account."

            count = db.execute(
                text("SELECT count(*) FROM applications WHERE candidate_id=:cid"),
                {"cid": candidate_id},
            ).scalar_one()
            return f"You have **{count} application records** in HROS."

        if role in {"recruiter", "hr_manager", "admin"} and hospital_id:
            count = db.execute(
                text("""
                    SELECT count(a.id)
                    FROM applications a
                    JOIN jobs j ON j.id = a.job_id
                    WHERE j.hospital_id = :hid
                """),
                {"hid": hospital_id},
            ).scalar_one()
            return f"Your hospital has received **{count} applications**."

        return "I cannot determine the application count for your account."

    # Job search
    if intent == "job_search":
        if role in {"recruiter", "hr_manager", "admin"} and hospital_id:
            rows = db.execute(
                text("""
                    SELECT title, department, qualifications, experience_required, employment_type, status
                    FROM jobs WHERE hospital_id=:hid AND status='published'
                    ORDER BY created_at DESC LIMIT 50
                """),
                {"hospital": hospital_id, "hid": hospital_id},
            ).mappings().all()
        else:
            rows = db.execute(
                text("""
                    SELECT title, department, qualifications, experience_required, employment_type
                    FROM jobs WHERE status='published' ORDER BY created_at DESC LIMIT 50
                """)
            ).mappings().all()

        if not rows:
            return (
                "There are currently **no published vacancies** in the HROS records. "
                "Please check back later or visit the Open Vacancies page."
            )
        lines = []
        for i, r in enumerate(rows, 1):
            lines.append(
                f"**{i}. {r['title']}**\n"
                f"   - Department: {r['department'] or 'Not specified'}\n"
                f"   - Qualifications: {r['qualifications'] or 'Not specified'}\n"
                f"   - Experience: {r['experience_required'] or 'Not specified'}\n"
                f"   - Employment: {r['employment_type'] or 'Not specified'}"
            )
        return (
            "Here are the currently published HROS vacancies:\n\n"
            + "\n\n".join(lines)
            + "\n\n> To apply, go to **Open Vacancies** and select **Apply**."
        )

    # Application status
    if intent == "application_status":
        if role == "candidate" and user_id:
            candidate_id = db.execute(
                text("SELECT id FROM candidates WHERE user_id=:uid"), {"uid": user_id}
            ).scalar()
            if candidate_id:
                rows = db.execute(
                    text("""
                        SELECT j.title, a.status, a.applied_at FROM applications a
                        JOIN jobs j ON j.id=a.job_id WHERE a.candidate_id=:cid
                        ORDER BY a.applied_at DESC
                    """),
                    {"cid": candidate_id},
                ).mappings().all()
                if rows:
                    msg_lower = message.lower()
                    selected_rows = [r for r in rows if r["status"] == "selected"]
                    shortlisted_rows = [r for r in rows if r["status"] == "shortlisted"]
                    lines = [
                        f"- **{r['title']}** \u2014 {r['status'].replace('_', ' ').title()}"
                        for r in rows
                    ]
                    header = "Your application records in HROS:"
                    if any(k in msg_lower for k in ("selected", "hired", "offer")):
                        if selected_rows:
                            sel_titles = ", ".join(f"**{r['title']}**" for r in selected_rows)
                            header = f"Congratulations! You have been **selected** for: {sel_titles}.\n\nAll your application statuses:"
                        else:
                            header = "You have **not been selected** for any vacancy yet. Here is the current status of your applications:"
                    elif "shortlist" in msg_lower:
                        if shortlisted_rows:
                            sh_titles = ", ".join(f"**{r['title']}**" for r in shortlisted_rows)
                            header = f"You have been **shortlisted** for: {sh_titles}.\n\nAll your application statuses:"
                        else:
                            header = "You have not been shortlisted for a vacancy yet. Here is the current status of your applications:"
                    return (
                        f"{header}\n\n"
                        + "\n".join(lines)
                        + "\n\nView full details under **My Applications**."
                    )
                return (
                    "No applications found linked to your profile. "
                    "Browse published roles under **Open Vacancies**."
                )
        return "Review your application progress from the **Applications** section in the sidebar."

    # Recruitment process
    if intent == "recruitment_process":
        return (
            "The HROS recruitment process:\n\n"
            "1. **Browse** \u2014 Open **Open Vacancies** and review published roles.\n"
            "2. **Apply** \u2014 Select **Apply for vacancy** on the role you want.\n"
            "3. **Track** \u2014 Monitor your status under **My Applications**.\n"
            "4. **Screening** \u2014 Complete any screening questions if invited.\n"
            "5. **Interview** \u2014 Accept your interview slot if shortlisted.\n"
            "6. **Decision** \u2014 HR reviews and records a final hiring decision.\n\n"
            "> Shortlisting and all final decisions are made by authorized hospital HR personnel."
        )

    # Interview info
    if intent == "interview_info":
        if user_id:
            if role == "candidate":
                rows = db.execute(
                    text("""
                        SELECT j.title, i.scheduled_at, i.interview_mode, i.interview_status, i.interview_round
                        FROM hros_interviews i
                        JOIN applications a ON a.id=i.application_id
                        JOIN candidates c ON c.id=a.candidate_id
                        JOIN jobs j ON j.id=a.job_id
                        WHERE c.user_id=:uid
                        ORDER BY i.scheduled_at DESC LIMIT 10
                    """),
                    {"uid": user_id},
                ).mappings().all()
            else:
                rows = db.execute(
                    text("""
                        SELECT c.full_name, j.title, i.scheduled_at, i.interview_mode, i.interview_status
                        FROM hros_interviews i
                        JOIN applications a ON a.id=i.application_id
                        JOIN candidates c ON c.id=a.candidate_id
                        JOIN jobs j ON j.id=a.job_id
                        WHERE i.hospital_id=:hid
                        ORDER BY i.scheduled_at DESC LIMIT 20
                    """),
                    {"hid": hospital_id},
                ).mappings().all()

            if rows:
                lines = []
                for r in rows:
                    dt = r["scheduled_at"].strftime("%d %b %Y at %H:%M") if r.get("scheduled_at") else "TBD"
                    lines.append(f"- **{r.get('title', '')}** \u2014 {dt} ({r.get('interview_mode', '')})")
                return "Interview schedule:\n\n" + "\n".join(lines) + "\n\nFull details are in the **Interviews** section."
        return "View your upcoming interviews in the **Interviews** section."

    # HR analytics
    if intent == "hr_analytics" and role in {"recruiter", "hr_manager", "admin"} and hospital_id:
        row = db.execute(
            text("""
                SELECT count(a.id) AS total_applications,
                       count(a.id) FILTER (WHERE a.status='submitted') AS submitted,
                       count(a.id) FILTER (WHERE a.status='under_review') AS under_review,
                       count(a.id) FILTER (WHERE a.status='shortlisted') AS shortlisted,
                       count(a.id) FILTER (WHERE a.status='interview_scheduled') AS interview_scheduled,
                       count(a.id) FILTER (WHERE a.status='selected') AS selected,
                       count(a.id) FILTER (WHERE a.status='rejected') AS rejected
                FROM applications a JOIN jobs j ON j.id=a.job_id WHERE j.hospital_id=:hid
            """),
            {"hid": hospital_id},
        ).mappings().one()
        lines = [f"- **{k.replace('_', ' ').title()}**: {v}" for k, v in row.items()]
        return "Application summary for your hospital:\n\n" + "\n".join(lines)

    return None


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def answer_chat(
    db: Session,
    role: str,
    hospital_id: Any,
    message: str,
    user_id: Any = None,
    conversation_id: Any = None,
) -> dict[str, Any]:
    """
    Process a chat message and return a structured response dict:
    {
      "reply": str,
      "intent": str,
      "suggestions": list[str],
      "latency_ms": int,
      "prompt_tokens": int,
      "completion_tokens": int,
      "provider": str,
    }
    """
    start = time.monotonic()
    intent = detect_intent(message)

    # Build DB context
    context = _database_context(db, role, hospital_id, user_id)

    # Fetch conversation history for multi-turn
    history = _fetch_conversation_history(db, conversation_id, limit=settings.chat_max_history_messages)

    provider = "deterministic"
    prompt_tokens = 0
    completion_tokens = 0
    reply: str | None = None

    # Use authorized database answers first for HR recruitment data queries.
    is_hr = role in {"recruiter", "hr_manager", "admin"}
    database_intents = {
        "job_search",
        "vacancy_count",
        "application_count",
        "hr_analytics",
    }

    if is_hr and intent in database_intents:
        reply = _deterministic_reply(db, role, hospital_id, user_id, message, intent)

    ai_provider_setting = (settings.ai_provider or "auto").lower()
    use_gemini = ai_provider_setting in {"auto", "gemini"} and bool(settings.gemini_api_key)
    use_openai = ai_provider_setting in {"auto", "openai"} and bool(settings.openai_api_key)

    logger.debug(
        "Chat provider selection \u2014 setting=%s use_gemini=%s use_openai=%s intent=%s",
        ai_provider_setting, use_gemini, use_openai, intent,
    )

    # Try Gemini first for questions not answered by the database.
    if not reply and use_gemini:
        reply, prompt_tokens, completion_tokens = _gemini_reply(message, role, context, history)
        if reply:
            provider = "gemini"
        else:
            logger.warning("Gemini did not return a reply; trying next provider.")

    # Try OpenAI next if Gemini did not answer.
    if not reply and use_openai:
        reply, prompt_tokens, completion_tokens = _openai_reply(message, role, context, history)
        if reply:
            provider = "openai"
        else:
            logger.warning("OpenAI did not return a reply; falling back to deterministic.")

    # Deterministic fallback for remaining recognized intents.
    if not reply:
        reply = _deterministic_reply(db, role, hospital_id, user_id, message, intent)

    # Ultimate fallback
    if not reply:
        reply = (
            "Thank you for contacting HROS Assistant. I can help with:\n\n"
            "- \U0001f50d **Job openings** \u2014 ask about available vacancies\n"
            "- \U0001f4cb **Application tracking** \u2014 check your application status\n"
            "- \U0001f4c5 **Interview schedule** \u2014 view upcoming interviews\n"
            "- \U0001f4bc **Recruitment process** \u2014 understand how to apply\n\n"
            "Please rephrase your question or use one of the quick actions below."
        )

    # Build context-sensitive suggestion chips
    suggestions = _build_suggestions(intent, role)

    latency_ms = int((time.monotonic() - start) * 1000)

    return {
        "reply": reply,
        "intent": intent,
        "suggestions": suggestions,
        "latency_ms": latency_ms,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "provider": provider,
    }


def _build_suggestions(intent: str, role: str) -> list[str]:
    """Return contextual follow-up suggestion chips."""
    is_hr = role in {"recruiter", "hr_manager", "admin"}

    suggestion_map: dict[str, list[str]] = {
        "greeting": ROLE_SUGGESTIONS["hr"] if is_hr else ROLE_SUGGESTIONS["candidate"],
        "job_search": ["How do I apply?", "What qualifications do I need?", "Show all departments"],
        "application_status": ["How do I improve my application?", "What happens after shortlisting?"],
        "recruitment_process": ["Show available jobs", "How is screening done?", "What is the interview format?"],
        "interview_info": ["How should I prepare?", "Can I reschedule?", "What documents do I need?"],
        "hr_analytics": ["Show by department", "List shortlisted candidates", "Show interview pipeline"],
        "support": ["Submit a support request", "Contact HR team", "View FAQ"],
        "general": ROLE_SUGGESTIONS["hr"] if is_hr else ROLE_SUGGESTIONS["candidate"],
    }
    return suggestion_map.get(intent, [])
