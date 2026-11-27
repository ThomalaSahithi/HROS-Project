
import json
from datetime import datetime, timezone

import pytest

from app.workers.runner import run_compute_candidate_match


class FakeResult:
    def __init__(self, rows=None):
        self.rows = rows or []

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None

    def all(self):
        return self.rows


class FakeDB:
    def __init__(self, applications=None, requirement=None, existing=None):
        self.applications = applications or []
        self.requirement = requirement
        self.existing = existing
        self.inserted = []
        self.updated = []
        self.committed = False
        self.rolled_back = False
        self.statements = []

    def execute(self, statement, parameters=None):
        sql = str(statement)
        parameters = parameters or {}
        self.statements.append((sql, parameters))

        if "pg_advisory_xact_lock" in sql:
            return FakeResult()

        if "FROM job_requirement_versions" in sql:
            assert "status = 'approved'" in sql
            assert "ORDER BY version_no DESC" in sql
            return FakeResult(
                [self.requirement] if self.requirement else []
            )

        if "FROM applications a" in sql:
            normalized_sql = " ".join(sql.split())
            assert "ORDER BY cr.uploaded_at DESC NULLS LAST" in normalized_sql
            return FakeResult(self.applications)

        if "FROM candidate_job_matches" in sql:
            return FakeResult(
                [self.existing] if self.existing else []
            )

        if "INSERT INTO candidate_job_matches" in sql:
            self.inserted.append(parameters)
            return FakeResult()

        if "UPDATE candidate_job_matches" in sql:
            self.updated.append(parameters)
            return FakeResult()

        raise AssertionError(f"Unexpected SQL statement:\n{sql}")

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True


def fake_match_result():
    return {
        "algorithm_version": "hros-match-1.1",
        "score": 30.0,
        "component_scores": {
            "qualification": 0,
            "experience": 30,
            "skills": 0,
        },
        "matched_requirements": [
            {"type": "experience_years", "matched": True}
        ],
        "missing_mandatory": [
            {"type": "qualification", "requirement": "BSc MLT"},
            {"type": "skill", "requirement": "Specimen handling"},
        ],
        "partial_or_unknown": [],
        "warnings": ["Experience evidence is unverified"],
        "provisional": True,
        "decision": "HR_REVIEW_REQUIRED",
    }


def make_requirement():
    return {
        "id": "requirement-version-1",
        "version_no": 1,
        "criteria": [
            {
                "type": "experience_years",
                "value": "1",
                "mandatory": True,
            }
        ],
    }


def test_worker_persists_match_and_hr_review_flags(monkeypatch):
    from app.services import matching

    calls = []

    def fake_calculate_match(profile, requirements):
        calls.append((profile, requirements))
        return fake_match_result()

    monkeypatch.setattr(
        matching,
        "calculate_match",
        fake_calculate_match,
    )

    processed_at = datetime.now(timezone.utc)

    profile = {
        "full_name": "SAHITHI THOMALA",
        "total_experience_years": 5.5,
    }

    extracted_json = {
        "profile": profile,
        "hr_review_flags": [
            {
                "code": "candidate_email_mismatch",
                "field": "email",
                "severity": "warning",
                "message": "Registered and resume emails differ",
            }
        ],
    }

    applications = [
        {
            "application_id": "application-1",
            "resume_id": "resume-latest",
            "resume_filename": "latest.pdf",
            "resume_status": "needs_review",
            "parser_version": "hros-resume-1.4",
            "processed_at": processed_at,
            "extracted_json": extracted_json,
        },
        {
            "application_id": "application-2",
            "resume_id": None,
            "resume_filename": None,
            "resume_status": None,
            "parser_version": None,
            "processed_at": None,
            "extracted_json": None,
        },
    ]

    db = FakeDB(
        applications=applications,
        requirement=make_requirement(),
    )

    run_compute_candidate_match(
        db,
        {"vacancy_id": "vacancy-1"},
    )

    assert db.committed is True
    assert db.rolled_back is False
    assert len(calls) == 2
    assert len(db.inserted) == 2

    first = db.inserted[0]

    assert first["aid"] == "application-1"
    assert first["vid"] == "vacancy-1"
    assert first["rvid"] == "requirement-version-1"
    assert first["algorithm"] == "hros-match-1.1"
    assert first["score"] == 30.0
    assert first["status"] == "calculated"

    components = json.loads(first["components"])
    gaps = json.loads(first["gaps"])
    warnings = json.loads(first["warnings"])

    assert components["provisional"] is True
    assert components["decision"] == "HR_REVIEW_REQUIRED"
    assert components["source_resume"]["resume_id"] == "resume-latest"
    assert components["source_resume"]["parser_version"] == "hros-resume-1.4"

    assert components["hr_review_flags"][0]["code"] == (
        "candidate_email_mismatch"
    )

    assert len(gaps["missing_mandatory"]) == 2
    assert any("email" in warning.lower() for warning in warnings)
    assert any("marked for HR review" in warning for warning in warnings)

    second = db.inserted[1]
    second_warnings = json.loads(second["warnings"])

    assert any("No resume is available" in w for w in second_warnings)


def test_worker_updates_existing_match_without_duplicate(monkeypatch):
    from app.services import matching

    monkeypatch.setattr(
        matching,
        "calculate_match",
        lambda profile, requirements: fake_match_result(),
    )

    applications = [
        {
            "application_id": "application-1",
            "resume_id": "resume-1",
            "resume_filename": "resume.pdf",
            "resume_status": "needs_review",
            "parser_version": "hros-resume-1.4",
            "processed_at": None,
            "extracted_json": {"profile": {}},
        }
    ]

    db = FakeDB(
        applications=applications,
        requirement=make_requirement(),
        existing={
            "id": "existing-match-id",
            "status": "needs_review",
        },
    )

    run_compute_candidate_match(
        db,
        {"vacancy_id": "vacancy-1"},
    )

    assert db.committed is True
    assert len(db.updated) == 1
    assert len(db.inserted) == 0

    assert db.updated[0]["match_id"] == "existing-match-id"
    assert db.updated[0]["status"] == "needs_review"


def test_worker_refuses_to_match_without_approved_requirements():
    db = FakeDB(
        applications=[],
        requirement=None,
    )

    with pytest.raises(
        ValueError,
        match="No approved requirement version",
    ):
        run_compute_candidate_match(
            db,
            {"vacancy_id": "vacancy-1"},
        )

    assert db.committed is False
    assert db.rolled_back is True


def test_worker_requires_vacancy_id():
    db = FakeDB()

    with pytest.raises(
        ValueError,
        match="requires vacancy_id",
    ):
        run_compute_candidate_match(db, {})

    assert db.committed is False
    assert db.rolled_back is False
