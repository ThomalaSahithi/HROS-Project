# HROS - Python + PostgreSQL/pgvector backend

A migration-ready Python backend for HROS recruitment assistance. It is deliberately separated from the original Next.js repository: the checked-in HROS application currently depends on Supabase Auth/client APIs in its frontend and route handlers. This bundle supplies the target Python API and worker foundation; it does not claim that all original UI pages have already been ported.

## Target stack
- Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic
- PostgreSQL 16 + pgvector extension; embeddings use `vector(384)` by default
- `pgvector`, `sentence-transformers` (optional local embeddings), PyMuPDF, python-docx, optional pytesseract OCR
- PostgreSQL-backed durable queue (`FOR UPDATE SKIP LOCKED`, leases, idempotency and bounded retries); no n8n/Celery required initially
- JWT verification against an external identity issuer (or a HROS-owned identity provider); tenant scope comes from verified claims and membership lookup, never a client-supplied hospital ID

## Implemented slices
1. Resume upload metadata + secure local storage adapter, file validation, asynchronous parsing queue, PDF/DOCX extraction, structured extraction, evidence and warnings.
2. HR-approved, versioned vacancy requirements and explainable deterministic candidate matching; optional semantic retrieval via pgvector.
3. Versioned screening templates, answer preservation, deterministic rubric evaluation and optional LLM provider interface.
4. Interview booking with conflict prevention and reminder records; PostgreSQL worker sends through configurable email adapter or records in-app reminders.
5. Vacancy-level provisional rankings with missing-data flags and explanation; HR decision endpoint always requires an authorized human actor and reason.
6. Python-native chat endpoint, published job lookup, HR summary and WF-07 support escalation policy ported from supplied exports.

## Quick start
```bash
cp .env.example .env
docker compose up --build
```
API docs: http://localhost:8000/docs
Health: http://localhost:8000/health
Worker runs in a separate container process. The API and worker both connect to PostgreSQL.

For a local non-Docker run:
```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -e '.[dev]'
alembic upgrade head
uvicorn app.main:app --reload
python -m app.workers.runner
```

## Environment and production requirements
See `.env.example` and `docs/DEPLOYMENT.md`. Replace the development JWT settings, local file storage, and logging defaults before production. Add malware scanning, object storage, HTTPS, backups, alerting, key rotation, a production identity provider, and legal-approved retention policy.

## Data migration / compatibility
- `migrations/0001_core.sql` creates target tables and extension. `migrations/0002_legacy_mapping.sql` is an optional, non-destructive compatibility mapping to source entities (`hospitals`, `profiles`, `jobs`, `candidates`, `applications`, `hros_interviews`, `hros_chat_conversations`, `hros_chat_messages`). Review and execute only after schema diff and backup.
- No migration drops Supabase tables or data. Export/import is explicit; see `docs/MIGRATION_FROM_SUPABASE.md`.
- The supplied query archive reveals Supabase `auth.users`, RLS and `auth.uid()` dependencies. Those are not portable as-is. This app enforces authorization in FastAPI dependencies + tenant-aware query filters. Implement database roles/RLS as defense in depth in the production environment.
- Do not point this scaffold at production data until existing IDs, foreign keys, enum/status conventions, storage paths, tenant membership and interview constraints are reconciled.

## API groups
- `/api/v1/resumes` upload, complete, status and profile
- `/api/v1/vacancies/{id}/requirements` draft/approve
- `/api/v1/applications/{id}/match`
- `/api/v1/screening-templates`, `/api/v1/screenings`
- `/api/v1/vacancies/{id}/rankings`
- `/api/v1/interviews` booking/reschedule
- `/api/v1/chat`, `/api/v1/jobs/published`, `/api/v1/hr/summary`, `/api/v1/support/escalate`

## Safety boundary
AI can extract, compare, summarize and recommend. It cannot autonomously shortlist, reject, select or hire. Protected traits, photographs, voice/accent, emotion, personality, family/health information and other irrelevant sensitive data are excluded from scoring. Unknown facts remain unknown. Every field carries source evidence/verification status, every score has component explanations and algorithm/criteria versions, and an authorized HR decision is separately audited.

## Tests
```bash
pytest
```
The included suite validates skill normalization/matching, incomplete screening handling, and urgent/high/normal support escalation rules. Integration tests require a running PostgreSQL instance and are marked `integration`.
