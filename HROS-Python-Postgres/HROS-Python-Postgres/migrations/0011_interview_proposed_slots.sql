-- 0011_interview_proposed_slots.sql
-- Supports Module 4 (Interview Scheduling): HR-proposed interview slots and candidate self-selection booking.

CREATE TABLE IF NOT EXISTS interview_proposed_slots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
    proposed_by uuid NOT NULL,
    interview_round text NOT NULL DEFAULT 'Technical & Clinical Interview',
    scheduled_at timestamptz NOT NULL,
    duration_minutes integer NOT NULL DEFAULT 45,
    timezone text NOT NULL DEFAULT 'UTC',
    interview_mode text NOT NULL DEFAULT 'online',
    meeting_link text,
    location text,
    candidate_message text,
    status text NOT NULL DEFAULT 'available',
    booked_interview_id uuid REFERENCES hros_interviews(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interview_proposed_slots_app
    ON interview_proposed_slots (application_id, status);

CREATE INDEX IF NOT EXISTS idx_interview_proposed_slots_hospital
    ON interview_proposed_slots (hospital_id, scheduled_at);
