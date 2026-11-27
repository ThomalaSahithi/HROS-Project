# HROS next-stage AI-assisted recruitment capabilities

This package extends the existing HROS Python/FastAPI + PostgreSQL application. It reuses
existing candidates, jobs, applications, hospitals and interview records. It does not create
a parallel recruitment database or require an LLM API key for deterministic workflows.

## Included capability slices

1. **Resume parsing and skill extraction** — authenticated PDF/DOCX upload, file signature/MIME/size/page validation,
   private local file storage, PostgreSQL queue, PDF/DOCX text extraction, optional OCR for scanned PDFs,
   extracted skills with resume evidence, unverified state, parse status and HR review profile endpoint.
2. **Vacancy-specific matching** — HR drafts and approves versioned requirements; deterministic matching returns
   matched requirements, missing mandatory requirements, unknown/partial evidence, warnings and algorithm version.
3. **Structured screening** — HR creates and publishes versioned question templates; candidates save/submit answers;
   configured choice rubrics are deterministic; free-text answers remain explicitly marked for HR review.
4. **Interview scheduling and reminders** — existing interview records are reused; booking checks overlapping
   hospital appointments while holding a hospital row lock; 24-hour and 1-hour reminder jobs are queued.
   The current worker records in-app reminder delivery only. Email/SMS delivery needs an approved provider.
5. **Candidate ranking and HR recommendations** — vacancy-specific ranked view combines available match and screening
   evidence, marks incomplete evidence provisional, and requires an explicit HR decision with a reason and audit entry.

## Important human-supervision boundary

AI may extract, compare, summarize and recommend. It must not autonomously hire, reject or make a final shortlist
decision. Missing mandatory criteria are surfaced for review and are not automatic rejection. Incomplete screening
is not assigned a zero score. Protected characteristics, appearance, voice, accent, emotion and inferred personality
must not be used.

## Run locally

From the project folder:

```powershell
docker compose up --build -d
docker compose ps
docker compose logs --tail=100 api
docker compose logs --tail=100 worker
```

The API startup runs Alembic migrations. Do not delete Docker volumes. Never run `docker compose down -v`.
The private resume volume is `hros_private_files`; PostgreSQL data is `hros_pgdata`.

## Resume workflow

1. Candidate applies to a published vacancy using the existing `/openings/{job_id}/apply` web flow.
2. The authenticated candidate uploads a PDF/DOCX to `POST /api/v1/applications/{application_id}/resumes`
   (multipart field `file`).
3. Candidate or authorized HR calls `POST /api/v1/resumes/{resume_id}/complete-upload`.
4. Worker parses the file. Check `GET /api/v1/resumes/{resume_id}/status`.
5. Authorized owner/HR reads `GET /api/v1/applications/{application_id}/candidate-profile`.
6. HR verifies/corrects extracted fields through the review process; extracted values begin unverified.

## Matching and screening workflow

1. HR creates a draft via `PUT /api/v1/vacancies/{vacancy_id}/requirements/draft`.
2. HR approves it via `POST /api/v1/vacancies/{vacancy_id}/requirements/{version_id}/approve`.
3. HR matches an application via `POST /api/v1/applications/{application_id}/match?requirement_version_id={uuid}`.
4. HR creates a screening template via `POST /api/v1/screening-templates`, then publishes it at
   `POST /api/v1/screening-templates/{template_id}/publish`.
5. Authorized application owner/HR invites via `POST /api/v1/applications/{application_id}/screenings?template_id={uuid}`.
6. Candidate saves/submits answers via `PUT /api/v1/screenings/{screening_id}/responses`.
7. HR can evaluate/review via `POST /api/v1/screenings/{screening_id}/evaluate`.

## Ranking and decisions

- `GET /api/v1/vacancies/{vacancy_id}/rankings` returns vacancy-specific positions, match scorecards, gaps,
  screening state and provisional flags.
- `POST /api/v1/applications/{application_id}/human-decision` records `advance`, `hold`, `not_advanced` or `select`
  with a required reason and audit record. This is a human action, not an AI action.

## Interview workflow

- HR books using `POST /api/v1/interviews`.
- The API checks for conflicts and queues 24h/1h reminder jobs.
- HR reschedules using `POST /api/v1/interviews/{interview_id}/reschedule` with `scheduled_at` and `reason`.
- Reminders are in-app only in this build. External email/calendar integrations are not configured by default.

## OCR and LLM configuration

- Scanned PDF OCR is enabled in the Docker image through Tesseract + pytesseract + Pillow. OCR quality must be
  reviewed; parser output remains unverified.
- No hosted LLM is required for parsing, matching, screening choice-rubric scoring or ranking. The deterministic
  services are the baseline and remain authoritative.
- Optional LLM use for extraction assistance or screening summaries requires a privacy/legal review and approved
  data-processing terms, retention and region. Keep any API key server-side in `.env`; never put it in browser code.
- The package does not send resumes to a third-party model by default.

## Verification

Run unit tests inside the API container:

```powershell
docker compose exec api pytest -q
```

The tests cover deterministic matching, screening and support behavior. Before production, add staging tests for
candidate ownership, HR hospital isolation, private file access, corrupt/scanned uploads, worker retry/restart,
concurrent interview booking, reminder delivery, retention/deletion and regression of existing support/chat flows.

## Known implementation boundaries

- Resume binaries use the existing private Docker volume adapter. For production, replace it with a private,
  hospital-scoped object-storage adapter and short-lived authorized download URLs.
- OCR extracts text but does not certify accuracy; HR verification is required.
- Open-text screening answers require HR review; there is no autonomous LLM evaluator.
- Ranking is provisional decision support and needs HR-approved criteria/weights before operational use.
- Reminder status currently represents in-app delivery; email/SMS provider integration is not configured.
- Candidate/HR user interface work for resume upload, requirements authoring, screening management and ranking
  comparison must be added to the corresponding pages; the authenticated API and worker services are supplied.
