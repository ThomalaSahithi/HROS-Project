"""Alembic migration 0005 — Chatbot enhancements.

Adds:
- deleted_at to hros_chat_conversations (soft-delete)
- intent_label, suggestions, latency_ms, token_count to hros_chat_messages
- hros_chat_feedback table
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004_support_and_faq_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # --- hros_chat_conversations: soft-delete support ---
    op.add_column(
        "hros_chat_conversations",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )

    # --- hros_chat_messages: telemetry + AI metadata ---
    op.add_column(
        "hros_chat_messages",
        sa.Column("intent_label", sa.String(50), nullable=True),
    )
    op.add_column(
        "hros_chat_messages",
        sa.Column("suggestions", postgresql.JSONB(), nullable=True),
    )
    op.add_column(
        "hros_chat_messages",
        sa.Column("latency_ms", sa.Integer(), nullable=True),
    )
    op.add_column(
        "hros_chat_messages",
        sa.Column("token_count", sa.Integer(), nullable=True),
    )

    # --- hros_chat_feedback: message rating ---
    op.create_table(
        "hros_chat_feedback",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "message_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("hros_chat_messages.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column("rating", sa.String(20), nullable=False),   # helpful | not_helpful
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("message_id", "user_id", name="uq_chat_feedback_message_user"),
    )

    # Index for fast lookup by user
    op.create_index(
        "ix_hros_chat_feedback_user_id",
        "hros_chat_feedback",
        ["user_id"],
    )
    op.create_index(
        "ix_hros_chat_conversations_deleted_at",
        "hros_chat_conversations",
        ["deleted_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_hros_chat_conversations_deleted_at", table_name="hros_chat_conversations")
    op.drop_index("ix_hros_chat_feedback_user_id", table_name="hros_chat_feedback")
    op.drop_table("hros_chat_feedback")
    op.drop_column("hros_chat_messages", "token_count")
    op.drop_column("hros_chat_messages", "latency_ms")
    op.drop_column("hros_chat_messages", "suggestions")
    op.drop_column("hros_chat_messages", "intent_label")
    op.drop_column("hros_chat_conversations", "deleted_at")
