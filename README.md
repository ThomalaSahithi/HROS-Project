# HROS — Hospital Recruitment Operating System

**HROS (Hospital Recruitment Operating System)** is a full-stack, multi-tenant, human-supervised AI recruitment platform purpose-built for hospitals and healthcare organizations. It brings together candidate self-service, HR workflow automation, explainable matching, structured clinical screening, conflict-safe interview scheduling, immutable audit logging, and a live role-aware AI assistant.

---

## Core Design Principle: Human-Supervised AI

AI in HROS is strictly **assistive and explainable**. It extracts resume evidence, recommends structured job criteria, evaluates screening rubrics, generates provisional rankings, and answers natural-language recruitment questions—**never autonomously shortlisting, rejecting, selecting, or hiring**.

- Protected traits, photographs, voice/accent, emotion, personality, and irrelevant sensitive data are excluded from scoring.
- Every extracted resume field carries provenance (`evidence`, `confidence`, and `verification_status`) and remains unverified until reviewed by HR.
- Every match score, screening evaluation, and ranking records its rubric/criteria version and full component breakdown.
- Final hiring outcomes always require an authorized human HR actor, explicit decision status, and rationale recorded in the audit log.

---

## Key Capabilities

1. **Resume Parsing & Provenance Verification**
   - Supports PDF and DOCX uploads with SHA-256 deduplication and size/page limits.
   - Extracts text via PyMuPDF (`fitz`), `python-docx`, and optional Tesseract OCR fallback (`pytesseract` + `Pillow`), producing structured candidate profiles (`skills`, `qualifications`, `certifications`, `experience_years`) with per-field evidence snippets.
   - HR reviewers can **verify, confirm, correct, or reject** individual fields and download a verified extraction summary.

2. **Vacancy Requirement Governance & Deterministic Matching**
   - HR defines mandatory skills, preferred skills, qualifications, certifications, minimum experience, and scoring weights per vacancy (with optional AI suggestion from the job description).
   - Requirements are versioned and require explicit HR approval before matching.
   - Deterministic weighted scoring (`hros-match`) breaks down matched requirements, missing mandatory items, partially evidenced/unknown fields, and staleness warnings whenever a newer criteria version is approved.
   - Experimental vector similarity (`pgvector`) is kept strictly separate as an advisory signal and never overrides the deterministic score.

3. **Structured Candidate Screening & HR Overrides**
   - Role-specific, versioned screening templates (MCQ, short text, long text, boolean).
   - Candidate responses are preserved verbatim alongside rubric definitions and are never overwritten.
   - Automated rubric scoring flags uncertain or incomplete answers as **Needs HR Review**, and HR can apply audited score/status overrides with rationale.

4. **Interview Scheduling, Self-Booking, Reminders & Feedback**
   - HR proposes interview slots (onsite, phone, or video); candidates self-book available slots with transactional double-booking prevention.
   - Supports rescheduling with automatic reminder job synchronization (24h and 2h reminders) and structured post-interview feedback (`strong_yes`, `yes`, `neutral`, `no`, `strong_no`).

5. **Provisional Candidate Ranking, Human Decision Governance & Role-Aware AI Assistant**
   - Vacancy-level provisional rankings combine weighted deterministic match and screening scores, flagging missing or unverified data and stale evaluations.
   - Role-aware **HROS AI Assistant** powered by **Google Gemini (`@google/genai`)** with **OpenAI** fallback and grounded live database context:
     - **Candidates:** Job discovery, application status tracking, interview schedules, screening/application guidance, and support escalation.
     - **HR / Recruiters:** Hospital-wide recruitment metrics, live applicant filtering (all, shortlisted, under review), match score breakdowns, interview calendars, and operational summaries.

---

## Architecture & Repository Structure

```text
HROS-Project/
├── hros-chatbot/hros-chatbot/        # Next.js 16 + React 19 + TypeScript frontend & API proxy
│   ├── app/                          # App Router pages (/candidate, /recruiter, /chatbot, /auth, /api)
│   ├── components/                   # Workspace UI, HR assessment, screening, interview & chat components
│   ├── lib/                          # API client, Drizzle/Cloud SQL backend, Gemini/OpenAI LLM chat helper
│   ├── proxy.ts                      # Cookie/token auth middleware & static asset passthrough
│   └── public/                       # Static assets & downloadable project walkthrough (.docx)
├── HROS-Python-Postgres/
│   └── HROS-Python-Postgres/         # Python 3.12 FastAPI backend + PostgreSQL async worker
│       ├── app/api/routes/           # REST endpoints (/api/v1/resumes, vacancies, applications, screenings, interviews, chat)
│       ├── app/services/             # Resume parser, deterministic matcher, screening, AI providers (Gemini/OpenAI), chat
│       ├── app/workers/              # PostgreSQL FOR UPDATE SKIP LOCKED background worker (parsing & reminders)
│       ├── app/models/               # SQLAlchemy 2 ORM models & pgvector embeddings
│       ├── migrations/               # SQL & Alembic migrations
│       └── docker-compose.yml        # PostgreSQL 16 (pgvector), FastAPI API, and background worker
├── src/db/                           # Drizzle ORM schema & PostgreSQL connection for Next.js workspace
├── .env.example                      # Shared environment variable reference
├── package.json                      # Workspace scripts (dev, build, start, lint)
└── HROS_Project_Overview_and_Walkthrough.docx
```

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend & App Shell** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5, Tailwind CSS, Radix UI, Lucide React |
| **Frontend Persistence & Auth** | Drizzle ORM, PostgreSQL (`pg`), Firebase / Firebase Admin, HTTP-only JWT cookie middleware |
| **Python Backend API & Worker** | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, Uvicorn, PostgreSQL `FOR UPDATE SKIP LOCKED` durable job queue |
| **Database & Vector Search** | PostgreSQL 16, `pgvector` (`vector(384)` experimental similarity) |
| **AI & LLM Integration** | Google Gemini (`@google/genai` on Node / Gemini REST API on Python) with OpenAI Chat Completions fallback & grounded database context |
| **Resume Parsing & OCR** | PyMuPDF (`fitz`), `python-docx`, `pytesseract`, `Pillow` |
| **Security & Governance** | Role-based tenant isolation (`candidate`, `hr_manager`, `admin`), JWT verification, SHA-256 resume checksums, immutable `audit_logs` |

---

## Getting Started

### 1. Environment Variables

Copy `.env.example` to `.env` (and `.env.local` inside `hros-chatbot/hros-chatbot/` if needed) and configure your values:

```bash
cp .env.example .env
```

Key variables:
- `DATABASE_URL` — PostgreSQL connection string
- `HROS_API_URL` — Optional URL of the running FastAPI backend (e.g., `http://localhost:8000`)
- `GEMINI_API_KEY` / `GEMINI_MODEL` — Google Gemini API key and model for the HROS AI Assistant
- `OPENAI_API_KEY` / `OPENAI_MODEL` — Optional OpenAI fallback configuration
- `AI_PROVIDER` — `gemini` (default), `openai`, or `heuristic`
- `JWT_SECRET`, `JWT_ALGORITHM`, `JWT_ISSUER`, `JWT_AUDIENCE` — Token signing/verification settings
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` — Optional SMTP email delivery for interview reminders

### 2. Run the Next.js Application

From the repository root:

```bash
npm install
npm run dev
```

The web application starts on **http://localhost:3000**.

Available root scripts:
- `npm run dev` — Start the Next.js development server on port 3000
- `npm run build` — Create a production build
- `npm run start` — Start the production server
- `npm run lint` — Run ESLint across the Next.js workspace

### 3. Run the Python FastAPI Backend & Worker (Optional / Full Backend Mode)

Using Docker Compose:

```bash
cd HROS-Python-Postgres/HROS-Python-Postgres
cp .env.example .env
docker compose up --build
```

Or run locally without Docker:

```bash
cd HROS-Python-Postgres/HROS-Python-Postgres
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -e '.[dev]'
alembic upgrade head
uvicorn app.main:app --reload
python -m app.workers.runner
```

- **Swagger API Docs:** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`

---

## Primary Routes & Workspaces

| Route | Description |
| --- | --- |
| `/` | Landing page and workspace entry |
| `/auth/login` & `/register` | Role-aware login and candidate/HR registration |
| `/candidate` | Candidate portal: browse vacancies, upload resumes, track applications, complete screenings, self-book interviews |
| `/recruiter` | HR workspace: dashboard metrics, vacancy governance, candidate management, application review, rankings, interview management, HR support |
| `/chatbot` | Role-aware HROS AI Assistant with conversation history, pinning, search, summaries, and quick actions |

---

## Testing & Verification

- **Frontend lint & build:**
  ```bash
  npm run lint
  npm run build
  ```
- **Python backend test suite:**
  ```bash
  cd HROS-Python-Postgres/HROS-Python-Postgres
  pytest
  ```

---

## Additional Documentation

- **Full Project Overview & 8-Step Walkthrough (Word Document):** `HROS_Project_Overview_and_Walkthrough.docx`
- **Frontend Workspace Guide:** `hros-chatbot/hros-chatbot/README.md`
- **Python Backend & Migration Guide:** `HROS-Python-Postgres/HROS-Python-Postgres/README.md`