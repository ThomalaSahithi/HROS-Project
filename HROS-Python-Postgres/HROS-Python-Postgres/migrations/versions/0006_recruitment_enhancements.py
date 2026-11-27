"""Alembic migration 0006 — Recruitment Enhancements.

Adds:
- interview_feedback table
- job_offers table
- notifications table
- ai_processing_logs table
- job_offer_audit table
- Extended columns on candidates and jobs tables
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sql_path = "migrations/0006_recruitment_enhancements.sql"
    with open(sql_path) as f:
        op.execute(f.read())


def downgrade() -> None:
    op.drop_table("job_offer_audit")
    op.drop_table("job_offers")
    op.drop_table("ai_processing_logs")
    op.drop_table("notifications")
    op.drop_table("interview_feedback")
    op.drop_column("candidates", "updated_at")
    op.drop_column("candidates", "summary")
    op.drop_column("candidates", "linkedin_url")
    op.drop_column("candidates", "location")
    op.drop_column("jobs", "remote_allowed")
    op.drop_column("jobs", "benefits")
    op.drop_column("jobs", "skills_required")
    op.drop_column("jobs", "updated_at")
