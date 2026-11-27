
import pytest

from app.workers import runner
from app.services import ai_provider, ai_ranking


VACANCY_ID = "749136c0-604a-4e1d-8205-59d6f67bb078"


class FakeResult:
    def __init__(self, rows=None):
        self.rows = rows or []

    def mappings(self):
        return self

    def all(self):
        return self.rows


class FakeProvider:
    provider_name = "test"
    model_name = "test-model"


class FakeDB:
    def __init__(self, rows=None, fail_on_insert=False):
        self.rows = rows or []
        self.fail_on_insert = fail_on_insert
        self.executed_sql = []
        self.insert_params = []
        self.commits = 0
        self.rollbacks = 0

    def execute(self, statement, params=None):
        sql = str(statement)
        params = params or {}

        self.executed_sql.append(sql)

        if "FROM applications a" in sql:
            return FakeResult(rows=self.rows)

        if "DELETE FROM candidate_rankings" in sql:
            return FakeResult()

        if "INSERT INTO candidate_rankings" in sql:
            if self.fail_on_insert:
                raise RuntimeError("Simulated ranking insert failure")

            self.insert_params.append(params)
            return FakeResult()

        raise AssertionError(f"Unexpected SQL: {sql}")

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1


@pytest.fixture
def ranking_dependencies(monkeypatch):
    monkeypatch.setattr(
        ai_provider,
        "get_ai_provider",
        lambda: FakeProvider(),
    )


def sample_candidate():
    return {
        "application_id": "application-001",
        "candidate_id": "candidate-001",
        "candidate_name": "Test Candidate",
        "job_title": "Medical Laboratory Technician",
        "hospital_id": "hospital-001",
        "match_id": "match-001",
        "match_score": 85,
        "component_scores": {"skills": 90},
        "gaps": {},
        "warnings": [],
        "screening_id": "screening-001",
        "screening_status": "completed",
        "screening_eval": {"score": 80},
    }


def sample_ranking():
    return {
        "application_id": "application-001",
        "match_id": "match-001",
        "screening_id": "screening-001",
        "model_version": "hros-ranking-1.1",
        "composite_score": 83.0,
        "position": 1,
        "provisional": False,
        "scoring_method": "match_and_completed_screening",
        "explanation": {
            "summary": "Advisory ranking based on available evidence."
        },
    }


def test_ranking_worker_persists_results(
    ranking_dependencies,
    monkeypatch,
):
    db = FakeDB(rows=[sample_candidate()])

    monkeypatch.setattr(
        ai_ranking,
        "rank_candidates_with_explanations",
        lambda *args: [sample_ranking()],
    )

    runner.run_compute_candidate_ranking(
        db,
        {"vacancy_id": VACANCY_ID},
    )

    assert db.commits == 1
    assert db.rollbacks == 0
    assert len(db.insert_params) == 1

    inserted = db.insert_params[0]

    assert inserted["vid"] == VACANCY_ID
    assert inserted["aid"] == "application-001"
    assert inserted["mid"] == "match-001"
    assert inserted["sid"] == "screening-001"
    assert inserted["score"] == 83.0
    assert inserted["pos"] == 1

    assert inserted["model"] == "hros-ranking-1.1"

    explanation = __import__("json").loads(inserted["exp"])

    assert explanation["provisional"] is False
    assert explanation["human_review_required"] is True
    assert explanation["scoring_method"] == (
        "match_and_completed_screening"
    )

    assert any(
        "DELETE FROM candidate_rankings" in sql
        for sql in db.executed_sql
    )


def test_ranking_worker_clears_old_results_when_no_candidates_rank(
    ranking_dependencies,
    monkeypatch,
):
    db = FakeDB(rows=[sample_candidate()])

    monkeypatch.setattr(
        ai_ranking,
        "rank_candidates_with_explanations",
        lambda *args: [],
    )

    runner.run_compute_candidate_ranking(
        db,
        {"vacancy_id": VACANCY_ID},
    )

    assert db.commits == 1
    assert db.rollbacks == 0
    assert db.insert_params == []

    assert any(
        "DELETE FROM candidate_rankings" in sql
        for sql in db.executed_sql
    )


def test_ranking_worker_rolls_back_failed_insert(
    ranking_dependencies,
    monkeypatch,
):
    db = FakeDB(
        rows=[sample_candidate()],
        fail_on_insert=True,
    )

    monkeypatch.setattr(
        ai_ranking,
        "rank_candidates_with_explanations",
        lambda *args: [sample_ranking()],
    )

    with pytest.raises(
        RuntimeError,
        match="Simulated ranking insert failure",
    ):
        runner.run_compute_candidate_ranking(
            db,
            {"vacancy_id": VACANCY_ID},
        )

    assert db.commits == 0
    assert db.rollbacks == 1


def test_ranking_worker_requires_vacancy_id():
    db = FakeDB()

    with pytest.raises(
        ValueError,
        match="vacancy_id is required",
    ):
        runner.run_compute_candidate_ranking(db, {})

    assert db.commits == 0
    assert db.rollbacks == 0
