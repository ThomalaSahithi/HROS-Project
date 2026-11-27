
import json
import pytest

from app.workers.runner import run_generate_ai_screening_summary


SCREENING_ID = "screening-test-001"
HOSPITAL_ID = "hospital-test-001"


class FakeResult:
    def __init__(self, row=None):
        self.row = row

    def mappings(self):
        return self

    def first(self):
        return self.row


class FakeDB:
    def __init__(self, row=None):
        self.row = row
        self.statements = []
        self.updated = []
        self.committed = False

    def execute(self, statement, parameters=None):
        sql = str(statement)
        parameters = parameters or {}

        self.statements.append((sql, parameters))

        if "FROM candidate_screenings s" in sql:
            assert "j.hospital_id" in sql
            assert "WHERE s.id = :id" in sql
            return FakeResult(self.row)

        if "UPDATE candidate_screenings" in sql:
            self.updated.append(parameters)
            return FakeResult()

        raise AssertionError(f"Unexpected SQL:\n{sql}")

    def commit(self):
        self.committed = True


def make_screening():
    return {
        "id": SCREENING_ID,
        "answers": {
            "q1": "I supported daily patient care."
        },
        "evaluation": {
            "objective_rubric_score": 4
        },
        "questions": [
            {
                "id": "q1",
                "text": "Describe your patient care experience."
            }
        ],
        "full_name": "Test Candidate",
        "job_title": "Staff Nurse",
        "hospital_id": HOSPITAL_ID,
    }


class FakeProvider:
    provider_name = "test"
    model_name = "test-model"


def test_worker_requires_screening_id():
    db = FakeDB()

    with pytest.raises(ValueError, match="screening_id is required"):
        run_generate_ai_screening_summary(db, {})

    assert db.updated == []
    assert db.committed is False


def test_worker_rejects_missing_screening():
    db = FakeDB(row=None)

    with pytest.raises(ValueError, match="Screening not found"):
        run_generate_ai_screening_summary(
            db,
            {"screening_id": SCREENING_ID},
        )

    assert db.updated == []
    assert db.committed is False


def test_worker_passes_context_and_persists_summary(monkeypatch):
    from app.services import ai_provider, ai_screening

    db = FakeDB(row=make_screening())
    provider = FakeProvider()
    calls = []

    expected_summary = {
        "summary": "Candidate reported patient care experience.",
        "strengths": ["Patient care reported"],
        "concerns": [],
        "questions_to_probe": [],
        "human_review_required": True,
        "ai_generation_succeeded": True,
        "ai_disclaimer": "HR review required.",
    }

    def fake_generate_summary(*args, **kwargs):
        calls.append((args, kwargs))
        return expected_summary

    monkeypatch.setattr(
        ai_provider,
        "get_ai_provider",
        lambda: provider,
    )

    monkeypatch.setattr(
        ai_screening,
        "generate_screening_summary",
        fake_generate_summary,
    )

    run_generate_ai_screening_summary(
        db,
        {"screening_id": SCREENING_ID},
    )

    assert len(calls) == 1

    args, kwargs = calls[0]

    assert args[0] == "Test Candidate"
    assert args[1] == "Staff Nurse"
    assert args[2] == {"q1": "I supported daily patient care."}
    assert args[3][0]["id"] == "q1"
    assert args[4] is provider

    assert kwargs["db"] is db
    assert kwargs["screening_id"] == SCREENING_ID
    assert kwargs["hospital_id"] == HOSPITAL_ID

    assert len(db.updated) == 1
    assert db.committed is True

    update_sql = next(
        sql for sql, _ in db.statements
        if "UPDATE candidate_screenings" in sql
    )

    assert "updated_at" not in update_sql

    saved_evaluation = json.loads(
        db.updated[0]["evaluation"]
    )

    assert saved_evaluation["objective_rubric_score"] == 4
    assert saved_evaluation["ai_summary"] == expected_summary


def test_worker_persists_deterministic_fallback(monkeypatch):
    from app.services import ai_provider, ai_screening

    db = FakeDB(row=make_screening())
    provider = FakeProvider()

    fallback_summary = {
        "summary": "AI summary unavailable. HR review is required.",
        "strengths": [],
        "concerns": ["Automated summary unavailable"],
        "questions_to_probe": [],
        "human_review_required": True,
        "ai_generation_succeeded": False,
        "ai_disclaimer": "HR review required.",
    }

    monkeypatch.setattr(
        ai_provider,
        "get_ai_provider",
        lambda: provider,
    )

    monkeypatch.setattr(
        ai_screening,
        "generate_screening_summary",
        lambda *args, **kwargs: fallback_summary,
    )

    run_generate_ai_screening_summary(
        db,
        {"screening_id": SCREENING_ID},
    )

    assert db.committed is True
    assert len(db.updated) == 1

    saved_evaluation = json.loads(
        db.updated[0]["evaluation"]
    )

    saved_summary = saved_evaluation["ai_summary"]

    assert saved_summary["ai_generation_succeeded"] is False
    assert saved_summary["human_review_required"] is True
    assert saved_summary["summary"]
