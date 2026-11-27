"""Add HR skill verification timestamp."""

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with open("migrations/0007_candidate_skill_verification.sql", encoding="utf-8") as f:
        op.execute(f.read())


def downgrade() -> None:
    op.drop_column("candidate_skills", "verified_at")