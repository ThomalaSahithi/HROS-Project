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

import re

# ---------------------------------------------------------------------------
# Intent labels
# ---------------------------------------------------------------------------
HR_ROLES = {"recruiter", "hr_manager", "admin"}

HR_INTENT_KEYWORDS: dict[str, list[str]] = {
    "vacancy_count": [
        "how many vacancies", "how many vacancy", "number of vacancies",
        "count vacancies", "total vacancies", "vacancy count",
        "how many jobs", "number of jobs", "count jobs",
    ],
    "application_count": [
        "how many applications", "application count",
        "number of applications", "total applications",
        "how many applicants", "how many candidates",
        "count applicants", "count candidates", "count applications",
    ],
    "hr_analytics": [
        "recruitment statistics", "recruitment summary", "recruitment overview",
        "recruitment activity", "recruitment insights", "application status trends",
        "status trends", "application summary", "application statistics",
        "hiring summary", "hiring statistics", "hospital statistics",
        "summarize recruitment", "summarise recruitment",
        "statistics", "stats", "analytics", "metrics", "overview",
        "dashboard", "pipeline", "trends", "summary",
    ],
    "interview_info": [
        "interview schedule", "scheduled interview", "upcoming interview",
        "interviews", "interview", "interview date", "interview mode",
    ],
    "hr_applicants": [
        "list all applicants", "all applicants", "applicants", "applicant",
        "candidates", "candidate", "shortlisted", "under review",
        "pending review", "awaiting review", "selected", "rejected",
        "who applied", "rankings", "ranking", "top candidates",
        "list applications", "show applications", "all applications",
        "applications", "screening", "hired",
    ],
    "job_search": [
        "vacancy", "vacancies", "job opening", "job openings",
        "published job", "published jobs", "draft job", "closed job",
        "list jobs", "show jobs", "open positions", "all jobs",
        "hiring", "openings", "department", "departments",
        "recruitment updates", "latest recruitment", "latest jobs",
    ],
    "support": [
        "support", "issue", "problem", "technical", "bug", "error", "escalate",
    ],
}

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

GREETING_RE = re.compile(
    r"\b(hello|hi|hey|good morning|good afternoon|good evening|howdy)\b",
    re.IGNORECASE,
)

ROLE_SUGGESTIONS: dict[str, list[str]] = {
    "candidate": [
        "Show me available job openings",
        "What is my application status?",
        "Explain the recruitment process",
        "When is my interview?",
    ],
    "hr": [
        "Show recruitment statistics for my hospital",
        "List all applicants",
        "List shortlisted applicants",
        "List applicants under review",
    ],
}


# ---------------------------------------------------------------------------
# Intent detection
# ---------------------------------------------------------------------------

def detect_intent(message: str, role: str = "") -> str:
    """Return the best-matching intent label for a message."""
    msg = message.lower().strip()
    is_hr = role in HR_ROLES

    if is_hr:
        for intent, keywords in HR_INTENT_KEYWORDS.items():
            if any(kw in msg for kw in keywords):
                return intent
        if GREETING_RE.search(msg):
            return "greeting"
        return "general"

    for intent, keywords in INTENT_KEYWORDS.items():
        if any(kw in msg for kw in keywords):
            return intent
    if GREETING_RE.search(msg):
        return "greeting"
    return "general"


def role_suggestion_chips(role: str) -> list[str]:
    if role in HR_ROLES:
        return ROLE_SUGGESTIONS["hr"]
    return ROLE_SUGGESTIONS["candidate"]


# ---------------------------------------------------------------------------
# Database context builders
# ---------------------------------------------------------------------------

def _database_context(db: Session, role: str, hospital_id: Any, user_id: Any = None) -> str:
    """Fetch only records the signed-in user is authorized to see."""
    parts: list[str] = []
    if role in HR_ROLES and hospital_id:
        vac_summary = db.execute(
            text("""
                SELECT count(*) AS total,
                       count(*) FILTER (WHERE status='published') AS published,
                       count(*) FILTER (WHERE status='draft') AS draft,
                       count(*) FILTER (WHERE status='closed') AS closed
                FROM jobs WHERE hospital_id=:hid
            """),
            {"hid": hospital_id},
        ).mappings().one()
        app_summary = db.execute(
            text("""
                SELECT count(a.id) AS total,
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
        parts.append(
            "HOSPITAL RECRUITMENT METRICS:\n"
            f"- Vacancies: {vac_summary['total']} total ({vac_summary['published']} published, {vac_summary['draft']} draft, {vac_summary['closed']} closed)\n"
            f"- Applications: {app_summary['total']} total "
            f"(submitted={app_summary['submitted']}, under_review={app_summary['under_review']}, "
            f"shortlisted={app_summary['shortlisted']}, interview_scheduled={app_summary['interview_scheduled']}, "
            f"selected={app_summary['selected']}, rejected={app_summary['rejected']})"
        )
        jobs = db.execute(
            text("""
                SELECT j.title, j.department, j.qualifications, j.experience_required,
                       j.employment_type, j.status, count(a.id) AS applicant_count
                FROM jobs j
                LEFT JOIN applications a ON a.job_id = j.id
                WHERE j.hospital_id=:hid
                GROUP BY j.id
                ORDER BY j.created_at DESC LIMIT 30
            """),
            {"hid": hospital_id},
        ).mappings().all()
        apps = db.execute(
            text("""
                SELECT c.full_name, c.email, j.title, j.department, a.status, a.applied_at,
                       m.total_score AS match_score
                FROM applications a
                JOIN candidates c ON c.id=a.candidate_id
                JOIN jobs j ON j.id=a.job_id
                LEFT JOIN LATERAL (
                    SELECT total_score FROM candidate_job_matches
                    WHERE application_id = a.id
                    ORDER BY created_at DESC LIMIT 1
                ) m ON true
                WHERE j.hospital_id=:hid
                ORDER BY m.total_score DESC NULLS LAST, a.applied_at DESC LIMIT 40
            """),
            {"hid": hospital_id},
        ).mappings().all()
        interviews = db.execute(
            text("""
                SELECT c.full_name, j.title, i.interview_round, i.scheduled_at,
                       i.interview_mode, i.interview_status
                FROM hros_interviews i
                JOIN applications a ON a.id=i.application_id
                JOIN candidates c ON c.id=a.candidate_id
                JOIN jobs j ON j.id=a.job_id
                WHERE i.hospital_id=:hid
                ORDER BY i.scheduled_at DESC LIMIT 20
            """),
            {"hid": hospital_id},
        ).mappings().all()
    else:
        jobs = db.execute(
            text("""
                SELECT title, department, qualifications, experience_required, employment_type
                FROM jobs WHERE status='published' ORDER BY created_at DESC LIMIT 25
            """)
        ).mappings().all()
        apps = []
        interviews = []
        if user_id:
            apps = db.execute(
                text("""
                    SELECT j.title, j.department, a.status, a.applied_at
                    FROM applications a
                    JOIN candidates c ON c.id=a.candidate_id
                    JOIN jobs j ON j.id=a.job_id
                    WHERE c.user_id=:uid
                    ORDER BY a.applied_at DESC LIMIT 15
                """),
                {"uid": user_id},
            ).mappings().all()
            interviews = db.execute(
                text("""
                    SELECT j.title, i.interview_round, i.scheduled_at, i.interview_mode, i.interview_status
                    FROM hros_interviews i
                    JOIN applications a ON a.id=i.application_id
                    JOIN candidates c ON c.id=a.candidate_id
                    JOIN jobs j ON j.id=a.job_id
                    WHERE c.user_id=:uid
                    ORDER BY i.scheduled_at DESC LIMIT 10
                """),
                {"uid": user_id},
            ).mappings().all()

    if jobs:
        parts.append("VACANCIES:\n" + "\n".join(
            f"- {j['title']} | Dept: {j.get('department') or 'General'} | Status: {j.get('status', 'published')}"
            + (f" | Applicants: {j['applicant_count']}" if "applicant_count" in j else "")
            + (f" | Quals: {j['qualifications']}" if j.get("qualifications") else "")
            for j in jobs
        ))
    if apps:
        parts.append("APPLICATIONS:\n" + "\n".join(
            f"- {a.get('full_name') or 'Candidate'}"
            + (f" ({a['email']})" if a.get("email") else "")
            + f" | Vacancy: {a['title']} | Status: {a['status']}"
            + (f" | Match: {float(a['match_score']):.1f}%" if a.get("match_score") is not None else "")
            for a in apps
        ))
    if interviews:
        parts.append("INTERVIEWS:\n" + "\n".join(
            f"- {iv.get('full_name') or 'Candidate'} | Vacancy: {iv['title']}"
            + (f" | Round: {iv['interview_round']}" if iv.get("interview_round") else "")
            + f" | Scheduled: {iv.get('scheduled_at', 'TBD')} | Mode: {iv.get('interview_mode', '')} | Status: {iv.get('interview_status', '')}"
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
    """Call Google Gemini API with retry and model fallback.

    Returns (reply, prompt_tokens, completion_tokens).
    """
    api_key = getattr(settings, "effective_gemini_api_key", None) or settings.gemini_api_key
    if not api_key:
        return None, 0, 0

    system_prompt = _build_system_prompt(role, context)

    # Build contents array for Gemini (user/model turns + current)
    contents: list[dict] = []
    for h in history:
        gemini_role = "user" if h["role"] == "user" else "model"
        contents.append({"role": gemini_role, "parts": [{"text": h["content"]}]})
    contents.append({"role": "user", "parts": [{"text": message}]})

    primary_model = getattr(settings, "effective_gemini_model", None) or settings.gemini_model or "gemini-2.5-flash"
    candidate_models = [primary_model]
    for fallback_model in ("gemini-2.5-flash", "gemini-4-hydrogen"):
        if fallback_model not in candidate_models:
            candidate_models.append(fallback_model)

    for model in candidate_models:
        payload: dict[str, Any] = {
            "contents": contents,
            "systemInstruction": {"parts": [{"text": system_prompt}]},
        }
        if not model.startswith("gemini-4"):
            payload["generationConfig"] = {
                "temperature": 0.3,
                "maxOutputTokens": 1024,
            }

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        max_retries = 2
        try_next_model = False
        for attempt in range(max_retries + 1):
            try:
                response = httpx.post(url, json=payload, timeout=35.0)
                response.raise_for_status()
                data = response.json()
                candidates = data.get("candidates", [])
                if not candidates:
                    logger.warning("Gemini (%s) returned no candidates.", model)
                    break
                parts = candidates[0].get("content", {}).get("parts", [])
                content = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
                if not content:
                    break
                usage = data.get("usageMetadata", {})
                prompt_tokens = usage.get("promptTokenCount", 0)
                completion_tokens = usage.get("candidatesTokenCount", 0)
                logger.info(
                    "Gemini reply OK — model=%s tokens_in=%d tokens_out=%d",
                    model, prompt_tokens, completion_tokens,
                )
                return content, prompt_tokens, completion_tokens
            except httpx.HTTPStatusError as exc:
                status = exc.response.status_code
                if status == 404:
                    logger.warning("Gemini model %s returned 404; trying fallback model.", model)
                    try_next_model = True
                    break
                if status in (429, 503) and attempt < max_retries:
                    wait = 2 ** attempt
                    logger.warning(
                        "Gemini %s (attempt %d/%d) — retrying in %ds",
                        status, attempt + 1, max_retries + 1, wait,
                    )
                    time.sleep(wait)
                    continue
                logger.warning(
                    "Gemini HTTP error %s (%s) — %s",
                    status, model, exc.response.text[:300],
                )
                return None, 0, 0
            except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
                logger.warning("Gemini call failed (%s): %s", model, exc)
                return None, 0, 0

        if not try_next_model:
            break

    return None, 0, 0


def _openai_reply(
    message: str,
    role: str,
    context: str,
    history: list[dict],
) -> tuple[str | None, int, int]:
    """Call OpenAI-compatible API. Returns (reply, prompt_tokens, completion_tokens)."""
    api_key = getattr(settings, "effective_openai_api_key", None) or settings.openai_api_key
    if not api_key:
        return None, 0, 0

    system_prompt = _build_system_prompt(role, context)

    messages: list[dict] = [{"role": "system", "content": system_prompt}]
    for h in history:
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": message})

    model = (settings.openai_model or "gpt-4o-mini").strip() or "gpt-4o-mini"
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
    }
    if model.lower().startswith(("o1", "o3", "o4", "gpt-5")):
        payload["max_completion_tokens"] = 1024
    else:
        payload["max_tokens"] = 1024
        payload["temperature"] = 0.3

    try:
        response = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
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
                "OpenAI reply OK — model=%s tokens_in=%d tokens_out=%d",
                model, prompt_tokens, completion_tokens,
            )
        return result, prompt_tokens, completion_tokens
    except httpx.HTTPStatusError as exc:
        logger.warning(
            "OpenAI HTTP error %s — %s",
            exc.response.status_code, exc.response.text[:300],
        )
        return None, 0, 0
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
        logger.warning("OpenAI call failed: %s", exc)
        return None, 0, 0


# ---------------------------------------------------------------------------
# Deterministic fallback responses
# ---------------------------------------------------------------------------

def _detect_hr_status_filter(msg: str) -> tuple[str | None, str]:
    """Infer an application status filter from an HR query."""
    if "shortlist" in msg:
        return "shortlisted", "Shortlisted"
    if "under review" in msg or "pending review" in msg or "awaiting review" in msg:
        return "under_review", "Under Review"
    if "selected" in msg or "hired" in msg:
        return "selected", "Selected"
    if "rejected" in msg or "not advanced" in msg:
        return "rejected", "Rejected"
    if "interview_scheduled" in msg or "interview scheduled" in msg:
        return "interview_scheduled", "Interview Scheduled"
    if "submitted" in msg or "new applicant" in msg:
        return "submitted", "Submitted"
    return None, "All"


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
    is_hr = role in HR_ROLES

    # Greeting
    if intent == "greeting":
        role_label = "HR Manager" if role == "hr_manager" else role.replace("_", " ").title()

        if is_hr:
            help_options = (
                "- View hospital recruitment statistics and status trends\n"
                "- List all applicants, shortlisted candidates, or applications under review\n"
                "- Review published, draft, and closed vacancies\n"
                "- Check upcoming hospital interview schedules\n"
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
        if is_hr and hospital_id:
            counts = db.execute(
                text("""
                    SELECT count(*) AS total,
                           count(*) FILTER (WHERE status='published') AS published,
                           count(*) FILTER (WHERE status='draft') AS draft,
                           count(*) FILTER (WHERE status='closed') AS closed
                    FROM jobs
                    WHERE hospital_id=:hid
                """),
                {"hid": hospital_id},
            ).mappings().one()
            return (
                f"Your hospital currently has **{counts['total']} total vacancies**:\n\n"
                f"- **Published:** {counts['published']}\n"
                f"- **Draft:** {counts['draft']}\n"
                f"- **Closed:** {counts['closed']}"
            )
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

        if is_hr and hospital_id:
            status_filter, status_label = _detect_hr_status_filter(msg)
            if status_filter:
                count = db.execute(
                    text("""
                        SELECT count(a.id)
                        FROM applications a
                        JOIN jobs j ON j.id = a.job_id
                        WHERE j.hospital_id = :hid AND a.status = :st
                    """),
                    {"hid": hospital_id, "st": status_filter},
                ).scalar_one()
                return f"Your hospital currently has **{count} {status_label.lower()} applicant(s)**."
            count = db.execute(
                text("""
                    SELECT count(a.id)
                    FROM applications a
                    JOIN jobs j ON j.id = a.job_id
                    WHERE j.hospital_id = :hid
                """),
                {"hid": hospital_id},
            ).scalar_one()
            return f"Your hospital has received **{count} total applications**."

        return "I cannot determine the application count for your account."

    # HR Applicants list (all / shortlisted / under review / selected / rejected / submitted)
    if intent == "hr_applicants" and is_hr and hospital_id:
        status_filter, status_label = _detect_hr_status_filter(msg)
        params: dict[str, Any] = {"hid": hospital_id}
        status_clause = ""
        if status_filter:
            status_clause = "AND a.status = :st"
            params["st"] = status_filter

        rows = db.execute(
            text(f"""
                SELECT a.id, c.full_name, c.email, j.title AS job_title, j.department,
                       a.status, a.applied_at, m.total_score AS match_score
                FROM applications a
                JOIN candidates c ON c.id = a.candidate_id
                JOIN jobs j ON j.id = a.job_id
                LEFT JOIN LATERAL (
                    SELECT total_score
                    FROM candidate_job_matches
                    WHERE application_id = a.id
                    ORDER BY created_at DESC
                    LIMIT 1
                ) m ON true
                WHERE j.hospital_id = :hid {status_clause}
                ORDER BY m.total_score DESC NULLS LAST, a.applied_at DESC
                LIMIT 30
            """),
            params,
        ).mappings().all()

        if not rows:
            if status_filter:
                return (
                    f"There are currently **no {status_label.lower()} applicants** in your hospital's records.\n\n"
                    "> Review all applications under **Applications & Ranking**."
                )
            return (
                "Your hospital has **no applications submitted yet**.\n\n"
                "> Once candidates apply to your published vacancies, they will appear under **Applications & Ranking**."
            )

        lines = []
        for idx, r in enumerate(rows, 1):
            score_txt = f" · Match: **{float(r['match_score']):.1f}%**" if r.get("match_score") is not None else ""
            status_txt = str(r.get("status") or "submitted").replace("_", " ").title()
            dept_txt = f" ({r['department']})" if r.get("department") else ""
            lines.append(
                f"{idx}. **{r['full_name']}** ({r.get('email') or 'No email'}) — "
                f"**{r['job_title']}**{dept_txt} · Status: **{status_txt}**{score_txt}"
            )

        heading = (
            f"**{status_label} Applicants ({len(rows)})**"
            if status_filter
            else f"**All Hospital Applicants ({len(rows)})**"
        )
        return (
            f"{heading}\n\n"
            + "\n".join(lines)
            + "\n\n> Open **Applications & Ranking** to inspect resumes, matching criteria, screening results, and record HR decisions."
        )

    # Job search / Vacancies list
    if intent == "job_search":
        if is_hr and hospital_id:
            v_filter = ""
            v_params: dict[str, Any] = {"hid": hospital_id}
            if "draft" in msg:
                v_filter = "AND j.status = 'draft'"
            elif "closed" in msg:
                v_filter = "AND j.status = 'closed'"
            elif "published" in msg or "open" in msg:
                v_filter = "AND j.status = 'published'"

            rows = db.execute(
                text(f"""
                    SELECT j.title, j.department, j.qualifications, j.experience_required,
                           j.employment_type, j.status,
                           count(a.id) AS applicant_count
                    FROM jobs j
                    LEFT JOIN applications a ON a.job_id = j.id
                    WHERE j.hospital_id = :hid {v_filter}
                    GROUP BY j.id
                    ORDER BY j.created_at DESC LIMIT 50
                """),
                v_params,
            ).mappings().all()

            if not rows:
                return (
                    "There are currently **no matching vacancies** in your hospital's records.\n\n"
                    "> Create or publish vacancies under **Job Vacancies**."
                )

            lines = []
            for i, r in enumerate(rows, 1):
                st = str(r.get("status") or "draft").title()
                lines.append(
                    f"**{i}. {r['title']}** ({st} · {r['applicant_count']} applicant{'s' if r['applicant_count'] != 1 else ''})\n"
                    f"   - Department: {r['department'] or 'Not specified'}\n"
                    f"   - Qualifications: {r['qualifications'] or 'Not specified'}\n"
                    f"   - Experience: {r['experience_required'] or 'Not specified'}"
                )
            return (
                f"Here are your hospital's vacancies ({len(rows)}):\n\n"
                + "\n\n".join(lines)
                + "\n\n> Manage vacancy criteria, rankings, and applicants under **Job Vacancies**."
            )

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
        if is_hr and hospital_id:
            return _deterministic_reply(db, role, hospital_id, user_id, message, "hr_applicants")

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
        if is_hr and hospital_id:
            rows = db.execute(
                text("""
                    SELECT c.full_name, j.title, i.scheduled_at, i.interview_mode,
                           i.interview_status, i.interview_round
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
                    st = str(r.get("interview_status") or "scheduled").replace("_", " ").title()
                    rnd = f" · {r['interview_round']}" if r.get("interview_round") else ""
                    lines.append(
                        f"- **{r.get('full_name', 'Candidate')}** — **{r.get('title', '')}**{rnd} · {dt} ({r.get('interview_mode', '')}, {st})"
                    )
                return (
                    f"**Hospital Interview Schedule ({len(rows)})**\n\n"
                    + "\n".join(lines)
                    + "\n\n> Manage interviews, reminders, and feedback under **Interview Management**."
                )
            return "There are currently **no interviews scheduled** for your hospital. Schedule interviews from **Interview Management** or an applicant's review page."

        if user_id and role == "candidate":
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
            if rows:
                lines = []
                for r in rows:
                    dt = r["scheduled_at"].strftime("%d %b %Y at %H:%M") if r.get("scheduled_at") else "TBD"
                    lines.append(f"- **{r.get('title', '')}** \u2014 {dt} ({r.get('interview_mode', '')})")
                return "Interview schedule:\n\n" + "\n".join(lines) + "\n\nFull details are in the **Interviews** section."
        return "View your upcoming interviews in the **Interviews** section."

    # HR analytics / Recruitment summary & trends
    if intent == "hr_analytics" and is_hr and hospital_id:
        vac_row = db.execute(
            text("""
                SELECT count(*) AS total_vacancies,
                       count(*) FILTER (WHERE status='published') AS published_vacancies,
                       count(*) FILTER (WHERE status='draft') AS draft_vacancies,
                       count(*) FILTER (WHERE status='closed') AS closed_vacancies
                FROM jobs WHERE hospital_id = :hid
            """),
            {"hid": hospital_id},
        ).mappings().one()
        app_row = db.execute(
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
        iv_count = db.execute(
            text("""
                SELECT count(*) FROM hros_interviews
                WHERE hospital_id = :hid AND interview_status = 'scheduled'
            """),
            {"hid": hospital_id},
        ).scalar_one()
        top_jobs = db.execute(
            text("""
                SELECT j.title, count(a.id) AS app_count
                FROM jobs j
                LEFT JOIN applications a ON a.job_id = j.id
                WHERE j.hospital_id = :hid
                GROUP BY j.id
                ORDER BY app_count DESC, j.created_at DESC
                LIMIT 5
            """),
            {"hid": hospital_id},
        ).mappings().all()

        lines = [
            f"- **Vacancies:** {vac_row['total_vacancies']} total ({vac_row['published_vacancies']} published, {vac_row['draft_vacancies']} draft, {vac_row['closed_vacancies']} closed)",
            f"- **Total Applications:** {app_row['total_applications']}",
            f"- **Submitted:** {app_row['submitted']}",
            f"- **Under Review:** {app_row['under_review']}",
            f"- **Shortlisted:** {app_row['shortlisted']}",
            f"- **Interview Scheduled:** {app_row['interview_scheduled']} ({iv_count} active scheduled interview{'s' if iv_count != 1 else ''})",
            f"- **Selected:** {app_row['selected']}",
            f"- **Rejected:** {app_row['rejected']}",
        ]
        if top_jobs:
            top_lines = [
                f"  - **{j['title']}** — {j['app_count']} applicant{'s' if j['app_count'] != 1 else ''}"
                for j in top_jobs
            ]
            lines.append("\n**Top Vacancies by Applicant Volume:**\n" + "\n".join(top_lines))

        return (
            "**Hospital Recruitment Overview & Status Summary**\n\n"
            + "\n".join(lines)
            + "\n\n> Review candidate rankings under **Applications & Ranking** or manage vacancies under **Job Vacancies**."
        )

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
    intent = detect_intent(message, role)

    # Build DB context
    context = _database_context(db, role, hospital_id, user_id)

    # Fetch conversation history for multi-turn
    history = _fetch_conversation_history(db, conversation_id, limit=settings.chat_max_history_messages)

    provider = "deterministic"
    prompt_tokens = 0
    completion_tokens = 0
    reply: str | None = None

    is_hr = role in HR_ROLES

    ai_provider_setting = (settings.ai_provider or "auto").strip().lower()
    has_gemini_key = bool(getattr(settings, "effective_gemini_api_key", None) or settings.gemini_api_key)
    has_openai_key = bool(getattr(settings, "effective_openai_api_key", None) or settings.openai_api_key)

    logger.info(
        "Chat provider selection — role=%s setting=%s has_gemini=%s has_openai=%s intent=%s",
        role, ai_provider_setting, has_gemini_key, has_openai_key, intent,
    )

    if ai_provider_setting != "deterministic":
        provider_order = (
            ("openai", "gemini") if ai_provider_setting == "openai" else ("gemini", "openai")
        )
        for candidate_provider in provider_order:
            if reply:
                break
            if candidate_provider == "gemini" and has_gemini_key:
                reply, prompt_tokens, completion_tokens = _gemini_reply(message, role, context, history)
                if reply:
                    provider = "gemini"
                else:
                    logger.warning("Gemini did not return a reply; trying next provider.")
            elif candidate_provider == "openai" and has_openai_key:
                reply, prompt_tokens, completion_tokens = _openai_reply(message, role, context, history)
                if reply:
                    provider = "openai"
                else:
                    logger.warning("OpenAI did not return a reply; trying next provider.")

    # Deterministic fallback when no LLM key is configured or upstream providers fail.
    if not reply:
        reply = _deterministic_reply(db, role, hospital_id, user_id, message, intent)

    # Role-aware ultimate fallback
    if not reply:
        if is_hr:
            reply = (
                "Thank you for contacting HROS Assistant. As an HR user, I can help you with:\n\n"
                "- **Applicants & Candidates** \u2014 list all applicants, shortlisted, under review, or selected candidates\n"
                "- **Recruitment Overview & Trends** \u2014 view hospital statistics and application status breakdowns\n"
                "- **Job Vacancies** \u2014 list published, draft, or closed vacancies and applicant counts\n"
                "- **Interview Schedule** \u2014 view scheduled interviews across your hospital\n\n"
                "Try one of the HR quick actions below or ask a specific question about your hospital's pipeline."
            )
        else:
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
    is_hr = role in HR_ROLES

    if is_hr:
        hr_map: dict[str, list[str]] = {
            "greeting": ROLE_SUGGESTIONS["hr"],
            "hr_applicants": [
                "Show recruitment statistics for my hospital",
                "List shortlisted applicants",
                "List applicants under review",
                "Show interview schedule",
            ],
            "hr_analytics": [
                "List all applicants",
                "List shortlisted applicants",
                "List published vacancies",
                "Show interview schedule",
            ],
            "job_search": [
                "Show recruitment statistics for my hospital",
                "List all applicants",
                "How many vacancies do we have?",
            ],
            "interview_info": [
                "List shortlisted applicants",
                "Show recruitment statistics for my hospital",
                "List all applicants",
            ],
            "general": ROLE_SUGGESTIONS["hr"],
        }
        return hr_map.get(intent, ROLE_SUGGESTIONS["hr"])

    suggestion_map: dict[str, list[str]] = {
        "greeting": ROLE_SUGGESTIONS["candidate"],
        "job_search": ["How do I apply?", "What qualifications do I need?", "Show all departments"],
        "application_status": ["How do I improve my application?", "What happens after shortlisting?"],
        "recruitment_process": ["Show available jobs", "How is screening done?", "What is the interview format?"],
        "interview_info": ["How should I prepare?", "Can I reschedule?", "What documents do I need?"],
        "support": ["Submit a support request", "Contact HR team", "View FAQ"],
        "general": ROLE_SUGGESTIONS["candidate"],
    }
    return suggestion_map.get(intent, ROLE_SUGGESTIONS["candidate"])
