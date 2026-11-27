
"""Add HROS user credentials for authentication."""

from alembic import op

revision = "0003_authentication"
down_revision = "0002_security"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE IF NOT EXISTS user_credentials (
            user_id uuid PRIMARY KEY
                REFERENCES user_profiles(user_id) ON DELETE CASCADE,
            email text NOT NULL,
            password_hash text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT user_credentials_email_unique UNIQUE (email)
        );

        CREATE UNIQUE INDEX IF NOT EXISTS
            user_credentials_email_lower_idx
        ON user_credentials (lower(email));
    """)


def downgrade():
    raise RuntimeError(
        "Automatic destructive downgrade is disabled for HROS data safety"
    )
