"""Add secure password reset token storage."""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with open(
        "migrations/0008_password_reset_tokens.sql",
        encoding="utf-8",
    ) as f:
        op.execute(f.read())


def downgrade() -> None:
    # Preserve authentication data; never automatically drop reset-token records.
    raise RuntimeError(
        "Automatic destructive downgrade is disabled for HROS data safety"
    )