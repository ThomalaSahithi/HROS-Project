# HROS complete project — Windows 10 + Docker Desktop

This is the complete Python/FastAPI + PostgreSQL project source, not a patch archive. It includes the application, web templates/static assets, API routes, database migrations, background worker, tests, documentation, and the supplied Supabase migration backup. It intentionally does not include a real `.env` file or production secrets.

## Before you start

- Install and start Docker Desktop.
- Extract this folder to a path such as `C:\Users\<you>\Downloads\HROS-Python-Postgres`.
- If you already have a working HROS database, keep using its existing project folder and `.env`; do not create a new database volume and do not run `docker compose down -v`.

## First run on a fresh local installation

Open PowerShell in the project folder.

1. Create your local environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Build and start all services:

   ```powershell
   docker compose up --build -d
   ```

3. Check service health:

   ```powershell
   docker compose ps
   ```

4. Check the API health endpoint:

   Open `http://localhost:8000/health` in your browser.

5. Open the API reference:

   `http://localhost:8000/docs`

The API container runs `alembic upgrade head` before starting FastAPI. The worker runs independently and processes queued resume parsing and interview reminder jobs.

## If you already have the HROS project and database running

Do not copy `.env.example` over `.env`. Do not delete Docker volumes. Back up the database before applying a new code version. From the existing project folder, use:

```powershell
docker compose up --build -d api worker
```

Then check:

```powershell
docker compose ps
docker compose logs --tail=100 api
docker compose logs --tail=100 worker
```

Important: the new recruitment schema is created by the Alembic migration in this package. If your current database already has a different Alembic history or legacy schema, stop and inspect `alembic current` and the schema before applying migrations. Do not stamp, downgrade, or reset the database blindly.

## Run automated tests

With Python 3.11+ installed, from the project folder:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -e ".[dev]"
pytest -q
```

The included unit tests cover skill normalization/matching, incomplete screening behavior, and support escalation rules. PostgreSQL integration tests require a running database and are marked `integration`.

## Test the five next-stage capabilities

Open `http://localhost:8000/docs` and use the authenticated endpoints. Protected endpoints require a valid HROS JWT and an active `user_profiles` row. Do not paste tokens or passwords into support chats or screenshots.

1. **Resume parsing and skill extraction**
   - As a candidate, upload a PDF/DOCX to `POST /api/v1/applications/{application_id}/resumes`.
   - Call `POST /api/v1/resumes/{resume_id}/complete-upload`.
   - Check `GET /api/v1/resumes/{resume_id}/status` and `GET /api/v1/applications/{application_id}/candidate-profile`.
   - Watch worker output with `docker compose logs -f worker`.

2. **Vacancy requirements and matching**
   - As HR, create a draft using `PUT /api/v1/vacancies/{vacancy_id}/requirements/draft`.
   - Approve it with `POST /api/v1/vacancies/{vacancy_id}/requirements/{version_id}/approve`.
   - Match an application with `POST /api/v1/applications/{application_id}/match` and its `requirement_version_id` query parameter.

3. **Structured candidate screening**
   - As HR, create and publish a template using `POST /api/v1/screening-templates` and `POST /api/v1/screening-templates/{template_id}/publish`.
   - Create an application screening with `POST /api/v1/applications/{application_id}/screenings`.
   - Save/submit answers using `PUT /api/v1/screenings/{screening_id}/responses`.
   - Evaluate with `POST /api/v1/screenings/{screening_id}/evaluate`.

4. **Interview scheduling and reminders**
   - As HR, book through `POST /api/v1/interviews`.
   - Reschedule through `POST /api/v1/interviews/{interview_id}/reschedule`.
   - The worker processes due in-app reminder jobs. Email delivery requires separately configured SMTP/provider credentials; it is not implied by a reminder being queued.

5. **Candidate ranking and HR recommendations**
   - As HR, call `GET /api/v1/vacancies/{vacancy_id}/rankings` after matching/screening data exists.
   - Record a final decision only through `POST /api/v1/applications/{application_id}/human-decision`, with an authorized HR identity and reason.

## Scope and limitations

- The project includes working backend service/API foundations for all five modules, a PostgreSQL-backed worker, and unit tests.
- The included web UI is the existing HROS Python web interface. It is not a complete polished HR assessment dashboard for every new module; the API workflows are tested via `/docs` until those screens are implemented.
- Resume files use the local private-files Docker volume. Production deployment should use an approved private object-storage provider, malware scanning, backups, HTTPS and a retention policy.
- OCR support depends on installed Tesseract and scanned-PDF quality.
- The default embedding provider is local hashing, not a hosted LLM. An OpenAI key is optional and must remain server-side in `.env`.
- Ranking and matching are decision-support only. AI must not automatically hire, reject or shortlist candidates; authorized HR makes the final decision.
