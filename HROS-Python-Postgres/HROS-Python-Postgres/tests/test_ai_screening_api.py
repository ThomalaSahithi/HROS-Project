
import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.api.routes import ai_tools
from app.core.db import get_db
from app.core.security import Principal, require_hr
from app.services import ai_screening


HOSPITAL_ID = uuid4()
OTHER_HOSPITAL_ID = uuid4()
USER_ID = uuid4()
APPLICATION_ID = uuid4()
SCREENING_ID = uuid4()
CANDIDATE_ID = uuid4()


class FakeResult:
    def __init__(self, row=None, scalar=None):
        self.row = row
        self.scalar_value = scalar

    def mappings(self):
        return self

    def first(self):
        return self.row

    def scalar(self):
        return self.scalar_value


class FakeDB:
    def __init__(self, hospital_id=HOSPITAL_ID):
        self.hospital_id = hospital_id
        self.audit_actions = []
        self.commits = 0

    def execute(self, statement, params=None):
        sql = str(statement)
        params = params or {}

        if "SELECT a.id application_id" in sql:
            return FakeResult(row={
                "application_id": APPLICATION_ID,
                "job_id": uuid4(),
                "hospital_id": self.hospital_id,
                "title": "Staff Nurse",
                "candidate_id": CANDIDATE_ID,
                "candidate_user_id": uuid4(),
            })

        if "FROM candidate_screenings s" in sql:
            if self.hospital_id != params.get("hid"):
                return FakeResult()

            return FakeResult(row={
                "id": SCREENING_ID,
                "answers": {"q1": "I supported patient care."},
                "evaluation": {},
                "status": "submitted",
                "questions": [
                    {
                        "id": "q1",
                        "text": "Describe your patient care experience.",
                    }
                ],
                "job_id": uuid4(),
                "hospital_id": self.hospital_id,
                "job_title": "Staff Nurse",
                "candidate_name": "Test Candidate",
            })

        if "FROM candidate_resumes cr" in sql:
            return FakeResult(scalar={
                "profile": {
                    "education": ["BSc Nursing"],
                    "experience": ["Hospital experience"],
                }
            })

        if "FROM candidate_job_matches" in sql:
            return FakeResult()

        if "SELECT c.id AS candidate_id" in sql:
            return FakeResult(row={
                "candidate_id": CANDIDATE_ID,
                "full_name": "Test Candidate",
                "job_title": "Staff Nurse",
            })

        if "INSERT INTO recruitment_audit_logs" in sql:
            self.audit_actions.append({
                "action": (
                    "ai_candidate_summary"
                    if "ai_candidate_summary" in sql
                    else "ai_summary"
                ),
                "params": params,
            })
            return FakeResult()

        raise AssertionError(f"Unexpected SQL in API test: {sql}")

    def commit(self):
        self.commits += 1

    def rollback(self):
        pass


class FakeProvider:
    provider_name = "test"
    model_name = "test-model"

    def complete(self, prompt, system="", response_format="json"):
        return {
            "summary": "Candidate described patient care experience.",
            "strengths": ["Patient care experience reported"],
            "concerns": [],
            "questions_to_probe": [],
            "overall_summary": "Candidate reports hospital experience.",
            "key_strengths": ["Patient care reported"],
            "experience_highlights": ["Hospital experience reported"],
            "qualification_summary": "BSc Nursing reported; verification required.",
            "areas_for_verification": ["Verify nursing qualification"],
        }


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
        ai_tools,
        "get_ai_provider",
        lambda: FakeProvider(),
    )

    # Keep AI logging isolated from PostgreSQL.
    monkeypatch.setattr(
        ai_screening,
        "ai_log_to_db",
        lambda *args, **kwargs: None,
    )

    with TestClient(app) as client:
        yield client, db

    app.dependency_overrides.clear()


def test_screening_summary_api_success_and_audit(api_setup):
    client, db = api_setup

    response = client.post(
        f"/api/v1/ai/screening-summary/{SCREENING_ID}"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["screening_id"] == str(SCREENING_ID)
    assert data["summary"]
    assert data["human_review_required"] is True
    assert data["details"]["ai_generation_succeeded"] is True
    assert "recommendation" not in data["details"]

    assert len(db.audit_actions) == 1
    assert db.commits == 1


def test_candidate_summary_api_success_and_audit(api_setup):
    client, db = api_setup

    response = client.post(
        f"/api/v1/ai/candidate-summary/{APPLICATION_ID}"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["application_id"] == str(APPLICATION_ID)
    assert data["summary"]
    assert data["human_review_required"] is True
    assert data["details"]["ai_generation_succeeded"] is True
    assert "recommendation" not in data["details"]

    assert len(db.audit_actions) == 1
    assert db.commits == 1


def test_screening_summary_rejects_other_hospital(api_setup):
    client, db = api_setup

    # The endpoint's hospital-scoped query must not return another
    # hospital's screening.
    db.hospital_id = OTHER_HOSPITAL_ID

    response = client.post(
        f"/api/v1/ai/screening-summary/{SCREENING_ID}"
    )

    assert response.status_code == 404
    assert db.audit_actions == []
    assert db.commits == 0


def test_candidate_summary_rejects_other_hospital(api_setup):
    client, db = api_setup

    db.hospital_id = OTHER_HOSPITAL_ID

    response = client.post(
        f"/api/v1/ai/candidate-summary/{APPLICATION_ID}"
    )

    assert response.status_code == 403
    assert db.audit_actions == []
    assert db.commits == 0


def test_summary_endpoints_require_authentication(api_setup):
    client, db = api_setup

    app.dependency_overrides.pop(require_hr, None)

    response = client.post(
        f"/api/v1/ai/screening-summary/{SCREENING_ID}"
    )

    assert response.status_code == 401
    assert db.audit_actions == []
    assert db.commits == 0
