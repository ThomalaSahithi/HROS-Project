"""Add recruitment FAQs and HROS support tables."""

from alembic import op

revision = "0004_support_and_faq_tables"
down_revision = "0003_authentication"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE IF NOT EXISTS recruitment_faqs (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id uuid REFERENCES hospitals(id),
            question text NOT NULL,
            answer text NOT NULL,
            category text,
            is_active boolean DEFAULT true,
            created_at timestamptz DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS hros_support_requests (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id uuid NOT NULL
                REFERENCES hospitals(id) ON DELETE RESTRICT,
            requester_id uuid
                REFERENCES user_profiles(user_id) ON DELETE SET NULL,
            requester_role text NOT NULL
                CHECK (requester_role IN ('recruiter', 'hr_manager', 'admin')),
            category text NOT NULL
                CHECK (category IN (
                    'technical_issue', 'chatbot_issue', 'job_management',
                    'applicant_management', 'access_permissions', 'other'
                )),
            subject text NOT NULL
                CHECK (char_length(btrim(subject)) BETWEEN 5 AND 150),
            description text NOT NULL
                CHECK (char_length(btrim(description)) BETWEEN 10 AND 5000),
            priority text NOT NULL DEFAULT 'normal'
                CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
            status text NOT NULL DEFAULT 'open'
                CHECK (status IN (
                    'open', 'in_progress', 'waiting_for_information',
                    'resolved', 'closed'
                )),
            assigned_to uuid
                REFERENCES user_profiles(user_id) ON DELETE SET NULL,
            resolution_note text
                CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 2000),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            resolved_at timestamptz
        );

        CREATE TABLE IF NOT EXISTS hros_support_notifications (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            recipient_id uuid NOT NULL,
            hospital_id uuid NOT NULL,
            support_request_id uuid NOT NULL
                REFERENCES hros_support_requests(id) ON DELETE CASCADE,
            notification_type text NOT NULL DEFAULT 'support_request_created'
                CHECK (notification_type = 'support_request_created'),
            title text NOT NULL,
            message text NOT NULL,
            is_read boolean NOT NULL DEFAULT false,
            created_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT hros_support_notifications_unique_event
                UNIQUE (recipient_id, support_request_id, notification_type)
        );

        CREATE TABLE IF NOT EXISTS hros_support_request_audit_logs (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            support_request_id uuid NOT NULL
                REFERENCES hros_support_requests(id) ON DELETE CASCADE,
            hospital_id uuid NOT NULL,
            changed_by uuid NOT NULL,
            action text NOT NULL
                CHECK (action IN (
                    'status_updated', 'assignment_updated',
                    'status_and_assignment_updated', 'resolution_note_updated'
                )),
            old_status text NOT NULL,
            new_status text NOT NULL,
            old_assigned_to uuid,
            new_assigned_to uuid,
            resolution_note_changed boolean NOT NULL DEFAULT false,
            changed_at timestamptz NOT NULL DEFAULT now()
        );

        ALTER TABLE hros_chat_conversations
        ADD COLUMN IF NOT EXISTS archived_at timestamptz;
    """)


def downgrade():
    raise RuntimeError(
        "Automatic destructive downgrade is disabled for HROS data safety"
    )
