# HROS — Python + PostgreSQL/pgvector Backend

Human-supervised AI recruitment backend for **HROS (Hospital Recruitment Operating System)**, built with **FastAPI**, **SQLAlchemy 2**, **PostgreSQL 16 + `pgvector`**, and a PostgreSQL-backed asynchronous worker queue.

---

## Core Safety & Governance Boundary

AI in HROS is strictly assistive and explainable. It extracts resume evidence, suggests structured job criteria, evaluates screening rubrics, computes provisional rankings, and powers the grounded recruitment chatbot—**it never autonomously shortlists, rejects, selects, or hires**.

- Protected traits, photographs, voice/accent, emotion, personality, family/health data, and irrelevant personal attributes are excluded from scoring.
- Unknown facts remain unknown; extracted resume fields remain unverified until explicitly verified, confirmed, corrected, or rejected by HR.
- Every match score, screening evaluation, and ranking records its criteria/rubric version and component explanations.
- Every final hiring decision requires an authorized human HR actor, explicit decision status, and rationale logged in `audit_logs`.

---

## Technology Stack

- **Runtime & API:** Python 3.11+, FastAPI, Uvicorn, Pydantic v2, `pydantic-settings`, `orjson`, `structlog`
- **Database & Vector Search:** PostgreSQL 16, SQLAlchemy 2, `psycopg` v3, Alembic, `pgvector` (`vector(384)` experimental similarity)
- **Background Worker:** PostgreSQL durable job queue (`FOR UPDATE SKIP LOCKED`, leases, idempotency keys, bounded retries — no Redis/Celery required)
- **Resume Parsing & OCR:** PyMuPDF (`fitz`), `python-docx`, `pytesseract`, `Pillow`
- **AI & LLM Providers:** Google Gemini (`GEMINI_API_KEY` / `GOOGLE_API_KEY`), OpenAI (`OPENAI_API_KEY`), optional local embeddings (`sentence-transformers`), and deterministic heuristic fallback
- **Authentication & Security:** JWT (`PyJWT[crypto]`), password hashing (`pwdlib[bcrypt,argon2]`), strict multi-tenant hospital scoping enforced in FastAPI dependencies

---

## Implemented Capabilities

1. **Resume Upload, Async Parsing & HR Provenance Verification**
   - Validated PDF/DOCX upload, SHA-256 checksum deduplication, size/page enforcement, and queued background parsing.
   - Extracts structured fields (`skills`, `qualifications`, `certifications`, `experience_years`, contact info) with source evidence snippets and parser warnings.
   - Per-field HR provenance patching (`verify`, `confirm`, `correct`, `reject`) with resolved HR actor attribution and audit logs.

2. **Versioned Vacancy Requirements & Explainable Deterministic Matching**
   - Draft and HR-approved versioned vacancy requirements (mandatory/preferred skills, qualifications, certifications, minimum experience, weights).
   - Deterministic requirements matching (`hros-match`) with matched, missing mandatory, partially evidenced/unknown breakdowns, staleness detection (`match_stale`), and separate advisory `pgvector` similarity.

3. **Structured Candidate Screening & HR Overrides**
   - Versioned screening templates (`mcq`, `short_text`, `long_text`, `boolean`) with verbatim answer preservation.
   - Deterministic rubric + optional LLM evaluation flagging uncertain answers as **Needs HR Review**, plus audited HR score/status overrides.

4. **Interview Scheduling, Self-Booking, Reminders & Feedback**
   - HR interview slot proposals, candidate self-booking with transactional conflict prevention, rescheduling with automatic reminder synchronization (24h/2h), email/in-app reminder worker delivery, and structured post-interview feedback.

5. **Provisional Rankings, Final HR Decisions & Role-Aware AI Assistant**
   - Vacancy-level provisional rankings combining weighted match and screening scores with missing-data and staleness flags.
   - Final human HR decision endpoints and full application review aggregation (`GET /api/v1/applications/{id}`).
   - Role-aware AI chatbot (`POST /api/v1/chat`) grounded in live PostgreSQL hospital data for both **HR Managers** (live stats, applicant lists, shortlisted/under-review filtering, match scores, interview calendars) and **Candidates** (vacancies, application status, interview schedules, support escalation).

---

## API Route Groups (`/api/v1`)

| Module | Endpoints / Responsibility |
| --- | --- |
| `health.py` | `/health` — API and database health check |
| `auth.py` & `profile.py` | Authentication, JWT login/registration, and user profile management |
| `vacancies.py` | Vacancy CRUD, publishing, and public/tenant job listings |
| `recruitment.py` | Resumes, provenance verification, vacancy requirement versions, matching, screening templates, screenings, HR overrides, rankings, and final decisions |
| `applications.py` | Candidate application submission, listing, and full HR application review payload |
| `candidates_hr.py` | HR candidate directory and full candidate profile inspection |
| `interviews.py` | Interview slot proposals, candidate self-booking, rescheduling, reminders, and feedback |
| `offers.py` | Offer generation and management |
| `chatbot.py` & `operations.py` | Role-aware Gemini/OpenAI chatbot, conversation history, published jobs, HR summaries, and WF-07 support escalation |
| `analytics.py`, `ai_tools.py`, `notifications.py`, `support.py` | Recruitment analytics, JD criteria suggestion helpers, notifications, and support workflows |

---

## Quick Start

### Option 1: Docker Compose (Recommended)

```bash
cd HROS-Python-Postgres/HROS-Python-Postgres
cp ../../.env.example .env
docker compose up --build
```

- **Swagger API Docs:** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`

Docker Compose launches PostgreSQL 16 (with `pgvector`), the FastAPI API container, and the background worker container.

### Option 2: Local Python Virtual Environment

```bash
cd HROS-Python-Postgres/HROS-Python-Postgres
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -e '.[dev]'          # Optional extras: .[dev,llm,ocr,ml]
alembic upgrade head
uvicorn app.main:app --reload
```

In a second terminal, start the durable background worker (handles async resume parsing and interview reminders):

```bash
source .venv/bin/activate
python -m app.workers.runner
```

---

## Key Environment Variables

See root `.env.example` and `docs/DEPLOYMENT.md` for full configuration:

- `DATABASE_URL` — PostgreSQL connection string (`postgresql+psycopg://...`)
- `FRONTEND_ORIGIN` — Allowed CORS origin (e.g., `http://localhost:3000`)
- `AI_PROVIDER` — `gemini` (default), `openai`, or `heuristic`
- `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) & `GEMINI_MODEL` — Google Gemini configuration
- `OPENAI_API_KEY` & `OPENAI_MODEL` — OpenAI configuration/fallback
- `EMBEDDING_PROVIDER` & `DEFAULT_EMBEDDING_DIM` — `hashing` (default) or `sentence_transformers` (`384`)
- `JWT_SECRET`, `JWT_ALGORITHM`, `JWT_ISSUER`, `JWT_AUDIENCE` — Token signing/verification
- `UPLOAD_DIR`, `MAX_UPLOAD_BYTES`, `MAX_PDF_PAGES` — Resume upload limits
- `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` — Reminder email delivery
- `WORKER_POLL_SECONDS`, `WORKER_LEASE_SECONDS`, `WORKER_MAX_ATTEMPTS` — Async job queue tuning

---

## Database Migrations

- `migrations/0001_core.sql` initializes the core schema and `pgvector` extension.
- `migrations/0002_legacy_mapping.sql` provides optional non-destructive compatibility mappings for legacy tables (`hospitals`, `profiles`, `jobs`, `candidates`, `applications`, `hros_interviews`, `hros_chat_conversations`, `hros_chat_messages`).
- Run `alembic upgrade head` to apply Alembic revisions.

---

## Running Tests

```bash
pytest
```

The test suite validates skill normalization and deterministic matching, incomplete screening handling, and urgent/high/normal support escalation rules. Tests marked `integration` require a running PostgreSQL instance.
