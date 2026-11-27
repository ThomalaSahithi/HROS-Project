"""Add HR profiles and secure email verification."""

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with open(
        "migrations/0009_profile_and_email_verification.sql",
        encoding="utf-8",
    ) as f:
        op.execute(f.read())


def downgrade() -> None:
    raise RuntimeError(
        "Automatic destructive downgrade is disabled for HROS data safety"
    )