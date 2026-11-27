SELECT
    id,
    interview_status,
    scheduled_at
FROM hros_interviews
WHERE id = '54835eb6-61fa-4446-99e5-c361411ced37';

SELECT
    r.id AS reminder_id,
    r.scheduled_at AS reminder_time,
    r.status AS reminder_status,
    j.id AS job_id,
    j.status AS job_status
FROM interview_reminders r
LEFT JOIN background_jobs j
    ON j.job_type = 'reminder_send'
   AND j.payload_json->>'reminder_id' = r.id::text
WHERE r.interview_id = '54835eb6-61fa-4446-99e5-c361411ced37'
ORDER BY r.scheduled_at;

SELECT
    action,
    before_state,
    after_state,
    created_at
FROM recruitment_audit_logs
WHERE entity_id = '54835eb6-61fa-4446-99e5-c361411ced37'
ORDER BY created_at DESC
LIMIT 5;
