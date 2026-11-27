from sqlalchemy import text
from app.workers.runner import SessionLocal

vacancy_id = "749136c0-604a-4e1d-8205-59d6f67bb078"

query = text("""
    SELECT
        j.id,
        j.title,
        j.status,
        COUNT(DISTINCT a.id) AS applicant_count,
        COUNT(DISTINCT m.id) AS usable_match_count,
        COUNT(DISTINCT r.id) AS existing_ranking_count
    FROM jobs j
    LEFT JOIN applications a
        ON a.job_id = j.id
    LEFT JOIN candidate_job_matches m
        ON m.application_id = a.id
       AND m.vacancy_id = j.id
       AND m.status IN ('calculated', 'needs_review')
    LEFT JOIN candidate_rankings r
        ON r.application_id = a.id
       AND r.vacancy_id = j.id
    WHERE j.id = :vid
    GROUP BY j.id, j.title, j.status
""")

with SessionLocal() as db:
    row = db.execute(
        query,
        {"vid": vacancy_id},
    ).mappings().first()

    print(dict(row) if row else "VACANCY NOT FOUND")