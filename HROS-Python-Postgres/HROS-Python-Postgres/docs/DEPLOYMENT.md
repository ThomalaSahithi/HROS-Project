# Deployment and operations

## Local
Use Docker Compose. `db` runs pgvector/PostgreSQL, `api` runs FastAPI and applies Alembic migrations, and `worker` polls PostgreSQL jobs.

## Production checklist
- Managed PostgreSQL 16 + pgvector with TLS, encryption at rest, automated backup/PITR, monitored connections and tested restore.
- API and worker deployed as separate long-running services; worker graceful shutdown and lease recovery.
- Private S3-compatible object storage, malware scan and short-lived authorized download URLs. Local filesystem is development-only.
- Identity provider with validated issuer/audience and key rotation; never use the development HS256 secret.
- HTTPS, trusted CORS origins, request limits, rate limiting, CSRF strategy for cookie sessions, security headers and secrets manager.
- Email provider configured and validated; delivery status/retries and idempotency monitored. Calendar integration is optional and requires provider credentials.
- Observability: health, p95 latency, queue depth, oldest queued job, retry/failure count, reminder failures, DB pool saturation and security audit events.
- HR-approved requirement weights, screening rubrics, scoring algorithm versions, retention and deletion policy.

## Worker semantics
The worker claims jobs transactionally via `FOR UPDATE SKIP LOCKED`, updates lease metadata, retries transient errors with bounded exponential backoff and records safe exception class identifiers only. Production hardening should add stale-lease recovery (e.g. reclaim jobs locked longer than `WORKER_LEASE_SECONDS`), heartbeat for long OCR tasks, worker concurrency limits and dead-letter alerting.

## Database authorization hardening
`0003_security_and_constraints.sql` enables RLS on assessment/queue tables and adds an interview exclusion constraint. RLS is intentionally enabled without permissive browser policies: PostgreSQL will deny direct access until production-specific policies and grants are installed. The API uses a dedicated server role, sets transaction-local `app.user_id` after validating JWT/profile membership, and applies explicit tenant filters. Before enabling this in staging/production, add audited policies for each table and role, grant only required columns/actions, and run negative tests. Do not use the migration owner/superuser as the API connection because table owners/superusers can bypass RLS.

## Embeddings and pgvector
The schema stores candidate profile vectors in `candidate_profile_embeddings` with a 384-dimension pgvector column and HNSW cosine index. The default provider is a deterministic feature-hashing placeholder so the stack runs without downloading a model; it is not a production semantic model. Install the optional `ml` extra and replace `services/embeddings.py` with a vetted local SentenceTransformer model (record exact model/version and rebuild vectors on upgrade) before treating semantic similarity as meaningful. Deterministic criteria-based matching remains the decision-support source of truth.
