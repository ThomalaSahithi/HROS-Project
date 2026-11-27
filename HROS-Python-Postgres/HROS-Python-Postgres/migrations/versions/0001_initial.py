"""Initial HROS schema via SQL migration"""
from alembic import op
from pathlib import Path
revision="0001_initial"
down_revision=None
branch_labels=None
depends_on=None
def upgrade():
    sql=(Path(__file__).resolve().parents[1]/"0001_core.sql").read_text(encoding="utf-8")
    op.execute(sql)
def downgrade():
    # Destructive downgrade deliberately disabled; use a reviewed backup/restore plan.
    raise RuntimeError("Automatic destructive downgrade is disabled for HROS data safety")
