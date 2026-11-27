from uuid import uuid4
from sqlalchemy import text
from sqlalchemy.orm import Session
import json

def enqueue(db: Session, job_type: str, payload: dict, idempotency_key: str, max_attempts: int = 4):
    job_id=uuid4()
    db.execute(text("""INSERT INTO background_jobs(id,job_type,payload_json,status,attempt_count,max_attempts,idempotency_key) VALUES (:id,:type,CAST(:payload AS jsonb),'queued',0,:max,:key) ON CONFLICT(idempotency_key) DO NOTHING"""), {"id":job_id,"type":job_type,"payload":json.dumps(payload),"max":max_attempts,"key":idempotency_key})
    db.flush()
    row=db.execute(text("SELECT id FROM background_jobs WHERE idempotency_key=:key"), {"key":idempotency_key}).scalar_one()
    return row
