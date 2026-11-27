-- ============================================================
-- HROS Migration 0006: Recruitment Enhancements
-- Adds: interview_feedback, job_offers, notifications,
--       ai_processing_logs, job_offer_audit, hros_chat_feedback
--       and extends existing tables with new columns
-- Safe: uses CREATE TABLE IF NOT EXISTS and ADD COLUMN IF NOT EXISTS
-- ============================================================

-- -----------------------------------------------
-- 1. Interview Feedback
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS interview_feedback (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_id    uuid NOT NULL REFERENCES hros_interviews(id) ON DELETE CASCADE,
    interviewer_id  uuid NOT NULL REFERENCES user_profiles(user_id),
    overall_rating  int CHECK (overall_rating BETWEEN 1 AND 5),
    technical_score numeric(4,1) CHECK (technical_score BETWEEN 0 AND 10),
    communication_score numeric(4,1) CHECK (communication_score BETWEEN 0 AND 10),
    culture_fit_score   numeric(4,1) CHECK (culture_fit_score BETWEEN 0 AND 10),
    strengths       text,
    concerns        text,
    recommendation  text CHECK (recommendation IN ('strong_hire','hire','no_hire','strong_no_hire','undecided')),
    detailed_notes  text,
    submitted_at    timestamptz NOT NULL DEFAULT now(),
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (interview_id, interviewer_id)
);
CREATE INDEX IF NOT EXISTS idx_interview_feedback_interview ON interview_feedback(interview_id);

-- -----------------------------------------------
-- 2. Job Offers
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS job_offers (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id          uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    vacancy_id              uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    hospital_id             uuid NOT NULL REFERENCES hospitals(id),
    candidate_id            uuid NOT NULL REFERENCES candidates(id),
    offered_by              uuid NOT NULL REFERENCES user_profiles(user_id),
    salary_offered          numeric(12,2),
    currency                text NOT NULL DEFAULT 'USD',
    start_date              date,
    offer_expires_at        timestamptz,
    status                  text NOT NULL DEFAULT 'draft'
                                CHECK (status IN ('draft','sent','accepted','declined','expired','withdrawn')),
    offer_letter_text       text,
    candidate_response_notes text,
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_job_offers_app ON job_offers(application_id);
CREATE INDEX IF NOT EXISTS idx_job_offers_hospital ON job_offers(hospital_id, status);

-- -----------------------------------------------
-- 3. Notifications
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    notification_type   text NOT NULL,
    title               text NOT NULL,
    body                text,
    entity_type         text,
    entity_id           uuid,
    is_read             boolean NOT NULL DEFAULT false,
    read_at             timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read, created_at DESC);

-- -----------------------------------------------
-- 4. AI Processing Logs
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS ai_processing_logs (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider        text NOT NULL,
    model_version   text,
    operation       text NOT NULL,
    entity_type     text,
    entity_id       uuid,
    hospital_id     uuid REFERENCES hospitals(id),
    input_tokens    int,
    output_tokens   int,
    latency_ms      int,
    success         boolean NOT NULL DEFAULT true,
    error_code      text,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_logs_hospital_op ON ai_processing_logs(hospital_id, operation, created_at DESC);

-- -----------------------------------------------
-- 5. Job Offer Audit
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS job_offer_audit (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id        uuid NOT NULL REFERENCES job_offers(id) ON DELETE CASCADE,
    actor_user_id   uuid,
    action          text NOT NULL,
    before_state    jsonb,
    after_state     jsonb,
    reason          text,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offer_audit_offer ON job_offer_audit(offer_id, created_at DESC);

-- -----------------------------------------------
-- 6. Extend existing tables (safe ADD COLUMN IF NOT EXISTS)
-- Note: hros_chat_feedback, deleted_at, intent_label etc. are in migration 0005
-- -----------------------------------------------

-- candidates: add richer profile fields
ALTER TABLE candidates
    ADD COLUMN IF NOT EXISTS location     text,
    ADD COLUMN IF NOT EXISTS linkedin_url text,
    ADD COLUMN IF NOT EXISTS summary      text,
    ADD COLUMN IF NOT EXISTS updated_at   timestamptz DEFAULT now();

-- jobs: add extended fields
ALTER TABLE jobs
    ADD COLUMN IF NOT EXISTS updated_at      timestamptz DEFAULT now(),
    ADD COLUMN IF NOT EXISTS skills_required jsonb        DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS benefits        text,
    ADD COLUMN IF NOT EXISTS remote_allowed  boolean      NOT NULL DEFAULT false;
