from fastapi import APIRouter
from sqlalchemy import text
from app.core.db import engine

router = APIRouter()


@router.get("/health")
def health():
    queue_metrics = {
        "queued": 0,
        "running": 0,
        "failed": 0,
        "oldest_queued_at": None,
    }
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
        try:
            row = conn.execute(
                text(
                    """
                    SELECT
                        COUNT(*) FILTER (WHERE status IN ('queued', 'retry_wait')) AS queued,
                        COUNT(*) FILTER (WHERE status = 'running') AS running,
                        COUNT(*) FILTER (WHERE status = 'failed') AS failed,
                        MIN(created_at) FILTER (WHERE status IN ('queued', 'retry_wait')) AS oldest_queued_at
                    FROM background_jobs
                    """
                )
            ).mappings().first()
            if row:
                queue_metrics = {
                    "queued": int(row["queued"] or 0),
                    "running": int(row["running"] or 0),
                    "failed": int(row["failed"] or 0),
                    "oldest_queued_at": (
                        row["oldest_queued_at"].isoformat()
                        if row["oldest_queued_at"] is not None
                        else None
                    ),
                }
        except Exception:
            # Table may not exist yet before migrations run.
            pass
    return {"status": "ok", "database": "ok", "queue": queue_metrics}

