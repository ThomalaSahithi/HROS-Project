
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.api.routes import recruitment
from app.core.config import settings
from app.core.db import get_db
from app.core.security import Principal, require_hr


HOSPITAL_ID = uuid4()
USER_ID = uuid4()
VACANCY_ID = uuid4()
JOB_ID = uuid4()
APPLICATION_ID_1 = uuid4()
APPLICATION_ID_2 = uuid4()
CANDIDATE_ID_1 = uuid4()
CANDIDATE_ID_2 = uuid4()
MATCH_ID = uuid4()
SCREENING_ID = uuid4()
RANKING_JOB_ID = uuid4()


class FakeResult:
    def __init__(self, rows=None, row=None):
        self.rows = rows or []
        self.row = row

    def mappings(self):
        return self

    def one(self):
        return self.row

    def all(self):
        return self.rows


class FakeDB:
    def __init__(self, match_count=1, ranking_rows=None):
        self.match_count = match_count
        self.ranking_rows = ranking_rows or []
        self.commits = 0
        self.executed_sql = []

    def execute(self, statement, params=None):
        sql = str(statement)
        self.executed_sql.append(sql)

        if "COUNT(m.id) AS match_count" in sql:
            return FakeResult(row={
                "match_count": self.match_count,
                "latest_match_at": datetime(
                    2026, 11, 20, 10, 0, tzinfo=timezone.utc
                ),
                "latest_screening_at": datetime(
                    2026, 11, 20, 11, 0, tzinfo=timezone.utc
                ),
            })

        if "FROM applications a" in sql and "candidate_rankings r" in sql:
            return FakeResult(rows=self.ranking_rows)

        raise AssertionError(f"Unexpected SQL in ranking API test: {sql}")

    def commit(self):
        self.commits += 1

    def rollback(self):
        pass


@pytest.fixture
def api_setup(monkeypatch):
    db = FakeDB()

    principal = Principal(
        user_id=USER_ID,
        role="hr_manager",
        hospital_id=HOSPITAL_ID,
    )

    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_hr] = lambda: principal

    monkeypatch.setattr(
        recruitment,
        "assert_vacancy_access",
        lambda *args, **kwargs: None,
    )

    with TestClient(app) as client:
        yield client, db

    app.dependency_overrides.clear()


def ranking_url():
    prefix = settings.api_v1_prefix.rstrip("/")
    return f"{prefix}/vacancies/{VACANCY_ID}/rankings"


def test_generate_rankings_queues_job(api_setup, monkeypatch):
    client, db = api_setup
    queued = {}

    def fake_enqueue(
        db_arg,
        job_type,
        payload,
        idempotency_key,
    ):
        queued["job_type"] = job_type
        queued["payload"] = payload
        queued["idempotency_key"] = idempotency_key
        return RANKING_JOB_ID

    monkeypatch.setattr(recruitment, "enqueue", fake_enqueue)

    response = client.post(
        f"{ranking_url()}/generate"
    )

    assert response.status_code == 202

    data = response.json()

    assert data["vacancy_id"] == str(VACANCY_ID)
    assert data["job_id"] == str(RANKING_JOB_ID)
    assert data["status"] == "queued"

    assert queued["job_type"] == "compute_candidate_ranking"
    assert queued["payload"]["vacancy_id"] == str(VACANCY_ID)
    assert queued["idempotency_key"].startswith(
        f"candidate-ranking:{VACANCY_ID}:"
    )

    assert db.commits == 1


def test_generate_rankings_rejects_when_no_matches(api_setup, monkeypatch):
    client, db = api_setup
    db.match_count = 0

    enqueue_called = False

    def fake_enqueue(*args, **kwargs):
        nonlocal enqueue_called
        enqueue_called = True
        return RANKING_JOB_ID

    monkeypatch.setattr(recruitment, "enqueue", fake_enqueue)

    response = client.post(
        f"{ranking_url()}/generate"
    )

    assert response.status_code == 409
    assert "Calculate at least one candidate match" in response.json()["detail"]
    assert enqueue_called is False
    assert db.commits == 0


def test_get_rankings_returns_ranked_and_unranked_candidates(api_setup):
    client, db = api_setup

    db.ranking_rows = [
        {
            "application_id": APPLICATION_ID_1,
            "candidate_id": CANDIDATE_ID_1,
            "candidate_name": "Candidate One",
            "match_id": MATCH_ID,
            "match_score": 85,
            "component_scores": {"skills": 90},
            "gaps": {},
            "warnings": [],
            "screening_id": SCREENING_ID,
            "screening_status": "completed",
            "screening_evaluation": {"score": 80},
            "position": 1,
            "ranking_score": 83,
            "model_version": "hros-ranking-1.1",
            "explanation": {
                "provisional": False,
                "scoring_method": "match_and_completed_screening",
            },
            "generated_at": datetime(
                2026, 11, 20, 12, 0, tzinfo=timezone.utc
            ),
        },
        {
            "application_id": APPLICATION_ID_2,
            "candidate_id": CANDIDATE_ID_2,
            "candidate_name": "Candidate Two",
            "match_id": None,
            "match_score": None,
            "component_scores": {},
            "gaps": {},
            "warnings": [],
            "screening_id": None,
            "screening_status": None,
            "screening_evaluation": None,
            "position": None,
            "ranking_score": None,
            "model_version": None,
            "explanation": None,
            "generated_at": None,
        },
    ]

    response = client.get(ranking_url())

    assert response.status_code == 200

    data = response.json()
    results = data["rankings"]

    assert data["vacancy_id"] == str(VACANCY_ID)
    assert len(results) == 2

    ranked = results[0]
    assert ranked["candidate_name"] == "Candidate One"
    assert ranked["ranking_status"] == "ranked"
    assert ranked["position"] == 1
    assert ranked["ranking_score"] == 83.0
    assert ranked["human_review_required"] is True

    unranked = results[1]
    assert unranked["candidate_name"] == "Candidate Two"
    assert unranked["ranking_status"] == "not_ranked"
    assert unranked["position"] is None
    assert unranked["ranking_score"] is None
    assert unranked["provisional"] is True
    assert unranked["human_review_required"] is True

    assert "advisory" in data["notice"].lower()


def test_get_rankings_includes_matches_needing_review(api_setup):
    client, db = api_setup

    response = client.get(ranking_url())

    assert response.status_code == 200

    ranking_sql = next(
        sql for sql in db.executed_sql
        if "FROM applications a" in sql
        and "candidate_rankings r" in sql
    )

    assert "status IN ('calculated', 'needs_review')" in ranking_sql
