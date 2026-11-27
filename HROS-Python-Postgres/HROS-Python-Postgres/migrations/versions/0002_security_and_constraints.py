"""Security policies and exclusion constraints"""
from alembic import op
from pathlib import Path
revision="0002_security"
down_revision="0001_initial"
branch_labels=None
depends_on=None
def upgrade():
    sql=(Path(__file__).resolve().parents[1]/"0003_security_and_constraints.sql").read_text(encoding="utf-8")
    op.execute(sql)
def downgrade():
    raise RuntimeError("Automatic destructive downgrade is disabled for HROS data safety")
