UPDATE background_jobs
SET status = 'cancelled',
    locked_at = NULL,
    locked_by = NULL,
    updated_at = now()
WHERE job_type = 'reminder_send'
  AND status IN ('queued', 'retry_wait')
  AND payload_json->>'reminder_id' IN (
      SELECT id::text
      FROM interview_reminders
      WHERE interview_id = '1661ab43-f485-4f16-b842-8550f3151453'
        AND status = 'cancelled'
  )
RETURNING id, status, payload_json;
