# Supabase to PostgreSQL migration runbook

## 0. Do not cut over before discovery
The checked repository has Supabase imports in Next.js routes and UI, and source SQL uses `auth.users`, `auth.uid()`, RLS and storage. Back up database, storage objects, auth user export and current app deployment. Confirm schema with `pg_dump --schema-only`, inspect RLS/policies/functions/triggers, and obtain a mapping of all IDs.

## 1. Prepare target
1. Provision PostgreSQL 16 with pgvector and TLS, backups, point-in-time recovery and least-privilege database roles.
2. Apply reviewed target migrations. Reconcile `profiles` vs `user_profiles`, candidate/job/application IDs, chat schemas and interview records. Avoid creating a second set of core entities if they already exist.
3. Select a replacement identity provider. Map each old auth UUID to a verified principal UUID; copy no password hashes unless the identity provider supports a secure migration path. Update user_profiles and foreign keys consistently.
4. Copy hospitals, jobs, candidates, applications, interviews, support requests, notifications and chat with FK order and row counts verified.
5. Export private resume/storage objects to private object storage; preserve original keys/hashes and ensure no public ACL.

## 2. Move runtime dependencies
- Replace `@supabase/ssr` and `@supabase/supabase-js` route calls with HTTP calls to FastAPI. Do not put database credentials in Next.js/browser code.
- Port login/signup/session handling to selected identity provider; issue JWTs with configured issuer/audience.
- Port profile/dashboard reads and writes, application status mutation, recruiter candidate search, support notification APIs, interview list/update, chat history list/pin/delete, and auth callback routes. The FastAPI foundation in this bundle only covers API functions described in README, not every legacy UI endpoint.
- Replace existing n8n webhook URLs / workflow calls with Python API endpoints. Port all role prompts, contextual history, candidate application status queries, applicant search, summary, published jobs, HR support escalation and tool policies. Add LLM only behind validated provider and structured outputs.

## 3. Shadow verification
- Run old and new endpoints in parallel read-only (no duplicated writes).
- Compare published jobs, HR summary totals/by-job, candidate status, interview records and chat history for same user/hospital.
- Verify two-hospital negative access, candidate-own-record-only access, HR role matrix, upload access and no PII leaks.
- Run synthetic recruitment scenarios, reminder idempotency tests, concurrent slot booking and failure/retry tests.

## 4. Cutover / rollback
1. Freeze writes or use CDC/final delta export.
2. Take final backup and reconcile counts/checksums.
3. Switch frontend API base URL to Python service and authentication issuer.
4. Monitor error rate, queue depth, oldest job, dead-letter count, reminder delivery and tenant-denial events.
5. Keep Supabase and n8n available read-only during agreed rollback window. Rollback frontend routing and identity config if acceptance checks fail; do not allow dual writers to diverge.
6. Decommission n8n workflows and Supabase only after sign-off, backup retention, legal review and proof there are no active consumers.

## 5. Security mapping
Supabase RLS must be replaced by server-side checks, tenant filters and preferably PostgreSQL role/RLS policies using transaction-local identity context. Client-supplied hospital IDs must never establish tenancy. The supplied `profiles` table role/hospital assignment becomes the authoritative membership source after identity mapping.
