-- Defense-in-depth tenant restrictions. API transactions must set app.user_id with SET LOCAL.
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE resume_parsing_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_requirement_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_job_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE screening_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_screenings ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_rankings ENABLE ROW LEVEL SECURITY;
ALTER TABLE interview_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;

-- No direct application database role is granted access to sensitive tables by this migration.
-- API runtime uses a dedicated role and transaction-local authenticated identity context.
-- Create a non-login owner role for migrations and grant the runtime role only required columns/actions
-- after wiring app.user_id and the policies below to the deployed identity provider.

-- Prevent overlapping scheduled interviews in the same hospital, even with concurrent API calls.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE hros_interviews ADD CONSTRAINT hros_interviews_no_time_overlap
EXCLUDE USING gist (
  hospital_id WITH =,
  tsrange(
    scheduled_at AT TIME ZONE 'UTC',
    (scheduled_at AT TIME ZONE 'UTC') + duration_minutes * interval '1 minute',
    '[)'
) WITH &&
) WHERE (interview_status = 'scheduled');

-- Trigger to reject queue payloads that accidentally contain long resume text or credential-like fields.
CREATE OR REPLACE FUNCTION reject_sensitive_job_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF length(NEW.payload_json::text) > 4096 THEN
    RAISE EXCEPTION 'Background job payload exceeds safe metadata limit';
  END IF;
  IF NEW.payload_json::text ~* '"(access_token|refresh_token|password|resume_text|document_text)"' THEN
    RAISE EXCEPTION 'Sensitive fields are not permitted in background job payloads';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_reject_sensitive_job_payload ON background_jobs;
CREATE TRIGGER trg_reject_sensitive_job_payload BEFORE INSERT OR UPDATE OF payload_json ON background_jobs FOR EACH ROW EXECUTE FUNCTION reject_sensitive_job_payload();

