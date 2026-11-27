# Quality assurance plan

## Unit tests included
- Alias-aware, explainable skill match; mandatory gaps; unknown experience warning.
- Incomplete screening has `score=null`, not a false zero; free text awaits HR review.
- WF-07 urgent/high/normal escalation and correct queue.

## Required integration / acceptance cases before go-live
1. PDF and DOCX valid, corrupt, oversized, MIME/signature mismatch, duplicate hash, scanned PDF OCR path.
2. Resume parse failure keeps application and original resume; retries bounded; stale worker lease recovered.
3. Evidence, source excerpt, parser version, warnings and HR corrections/audit survive roundtrip.
4. Draft requirements cannot be used for matching; approval version required; edits stale old assessments.
5. Exact/alias/partial skill behavior and no inference from related skills; no protected-trait influence.
6. Candidate can read only own applications/resumes/screenings/interviews; HR limited to assigned hospital.
7. Screening answer edits preserve history, incomplete forms never score zero; evaluation has rubric and excerpts.
8. Ranking handles missing match/screening, provisional flag, reproducible version and explanation.
9. No AI action changes application decision; only HR endpoint with reason creates audit event.
10. Interview conflict race: issue parallel transactions; exactly one booking commits. Reschedule cancels old reminders and inserts new idempotent reminders.
11. SMTP failure does not cancel interview; retry status observable; 24h/1h timing and timezone handling.
12. Chat history ownership, role instruction routing, published job source-grounding, no candidate PII disclosure.
13. WF-07 validation tests, urgent precedence, queue and notification failure behavior.
14. Cross-hospital negative tests for every read/write endpoint; attempt to spoof hospital_id/role in payload.
15. Full UI regression: sign-up/login/password reset, candidate dashboard/jobs/apply/status, recruiter jobs/candidates/applications, interviews, chat, support, notifications.

Run unit suite: `pytest -q`. Mark live DB checks `@pytest.mark.integration` and run against ephemeral PostgreSQL with pgvector in CI.
