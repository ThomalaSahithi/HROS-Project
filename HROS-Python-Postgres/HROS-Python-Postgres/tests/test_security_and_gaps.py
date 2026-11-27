import json
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.api.deps import assert_application_access, assert_vacancy_access
from app.api.routes.recruitment import (
    _normalize_requirements_payload,
    _safe_download_filename,
)
from app.core.security import Principal
from app.schemas.recruitment import (
    CandidateProfileFieldPatch,
    HumanDecision,
    InterviewSlotPropose,
    ScreeningOverrideRequest,
)
from app.workers.runner import _merge_resume_evidence


class _FakeResult:
    def __init__(self, row):
        self._row = row

    def mappings(self):
        return self

    def first(self):
        return self._row


class _FakeDB:
    def __init__(self, row):
        self._row = row

    def execute(self, *_args, **_kwargs):
        return _FakeResult(self._row)


def test_merge_resume_evidence_preserves_existing_and_adds_new():
    existing = json.dumps(
        {
            "source_resumes": [
                {"resume_id": "r1", "filename": "cv_v1.pdf", "evidence": ["Python experience"]}
            ],
            "latest_resume_id": "r1",
            "latest_evidence": ["Python experience"],
        }
    )
    merged = _merge_resume_evidence(existing, "r2", "cv_v2.pdf", ["FHIR pipelines"])
    assert merged["latest_resume_id"] == "r2"
    assert merged["latest_evidence"] == ["FHIR pipelines"]
    assert len(merged["source_resumes"]) == 2
    assert {item["resume_id"] for item in merged["source_resumes"]} == {"r1", "r2"}


def test_human_decision_accepts_request_info_and_rejects_invalid():
    valid = HumanDecision(decision="request_info", reason="Need nursing registration certificate")
    assert valid.decision == "request_info"

    with pytest.raises(ValidationError):
        HumanDecision(decision="auto_reject", reason="Invalid decision")


def test_screening_override_and_profile_patch_validation():
    override = ScreeningOverrideRequest(
        overridden_score=82.5,
        overridden_outcome="pass",
        reason="Candidate clarified ICU shift readiness during follow-up call.",
    )
    assert override.overridden_score == 82.5

    with pytest.raises(ValidationError):
        ScreeningOverrideRequest(overridden_score=80, overridden_outcome="pass", reason="no")

    patch = CandidateProfileFieldPatch(field="skills", action="correct", value=["Python", "SQL"])
    assert patch.action == "correct"


def test_normalize_requirements_payload_supports_both_shapes():
    raw_criteria = _normalize_requirements_payload(
        {
            "requirements": [
                {"type": "skill", "value": "Python", "mandatory": True, "weight": 30},
                {"type": "experience_years", "value": "3", "mandatory": True, "weight": 20},
            ]
        }
    )
    assert len(raw_criteria) == 2

    structured = _normalize_requirements_payload(
        {
            "mandatory_skills": ["Python", "SQL", "FHIR"],
            "preferred_skills": ["Snowflake"],
            "min_experience_years": 3,
            "qualifications": ["B.Tech"],
            "certifications": ["HIPAA"],
        }
    )
    assert any(item["type"] == "skill" and item["value"] == "FHIR" and item["mandatory"] for item in structured)
    assert any(item["type"] == "skill" and item["value"] == "Snowflake" and not item["mandatory"] for item in structured)
    assert any(item["type"] == "experience_years" and item["value"] == "3.0" for item in structured)


def test_safe_download_filename_strips_traversal_and_header_injection():
    assert _safe_download_filename("../../etc/passwd") == "passwd"
    sanitized = _safe_download_filename('resume\r\nSet-Cookie: bad="1".pdf')
    assert "\r" not in sanitized and "\n" not in sanitized and '"' not in sanitized
    assert _safe_download_filename("") == "resume.pdf"


def test_cross_hospital_vacancy_isolation():
    hospital_a = uuid4()
    hospital_b = uuid4()
    hr_user = Principal(user_id=uuid4(), role="hr", hospital_id=hospital_a, email="hr@a.test")

    db = _FakeDB({"id": str(uuid4()), "hospital_id": str(hospital_b), "status": "open"})
    with pytest.raises(HTTPException) as exc:
        assert_vacancy_access(db, str(uuid4()), hr_user)
    assert exc.value.status_code == 403


def test_cross_candidate_and_cross_hospital_application_isolation():
    hospital_a = uuid4()
    hospital_b = uuid4()
    cand_a = uuid4()
    cand_b = uuid4()

    app_row = {
        "id": str(uuid4()),
        "hospital_id": str(hospital_b),
        "candidate_id": str(cand_b),
        "vacancy_id": str(uuid4()),
    }
    db = _FakeDB(app_row)

    hr_a = Principal(user_id=uuid4(), role="hr", hospital_id=hospital_a, email="hr@a.test")
    with pytest.raises(HTTPException) as exc_hr:
        assert_application_access(db, app_row["id"], hr_a)
    assert exc_hr.value.status_code == 403

    candidate_a = Principal(user_id=cand_a, role="candidate", hospital_id=None, email="a@test.com")
    with pytest.raises(HTTPException) as exc_cand:
        assert_application_access(db, app_row["id"], candidate_a)
    assert exc_cand.value.status_code == 403


def test_interview_slot_propose_schema_bounds():
    with pytest.raises(ValidationError):
        InterviewSlotPropose(application_id=uuid4(), slots=[])
