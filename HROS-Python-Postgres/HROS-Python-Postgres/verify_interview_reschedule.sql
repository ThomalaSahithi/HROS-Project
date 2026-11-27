SELECT id, interview_status, scheduled_at, updated_at
FROM hros_interviews
WHERE id = '1661ab43-f485-4f16-b842-8550f3151453';

SELECT id, status, scheduled_at, idempotency_key
FROM interview_reminders
WHERE interview_id = '1661ab43-f485-4f16-b842-8550f3151453'
ORDER BY scheduled_at;

SELECT id, job_type, status, attempt_count, payload_json
FROM background_jobs
WHERE payload_json->>'interview_id' = '1661ab43-f485-4f16-b842-8550f3151453'
   OR payload_json->>'reminder_id' IN (
       SELECT id::text
       FROM interview_reminders
       WHERE interview_id = '1661ab43-f485-4f16-b842-8550f3151453'
   )
ORDER BY created_at;

SELECT entity_type, entity_id, action, reason, before_state, after_state
FROM recruitment_audit_logs
WHERE entity_id = '1661ab43-f485-4f16-b842-8550f3151453'
ORDER BY created_at DESC;
