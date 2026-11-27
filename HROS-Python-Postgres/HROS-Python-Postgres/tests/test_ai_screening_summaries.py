
from app.services.ai_screening import (
    generate_screening_summary,
    generate_candidate_summary,
)


class FakeProvider:
    provider_name = "test"
    model_name = "test-model"

    def __init__(self, response):
        self.response = response
        self.last_prompt = ""
        self.last_system = ""

    def complete(self, prompt, system="", response_format="json"):
        self.last_prompt = prompt
        self.last_system = system
        return self.response


def test_screening_summary_removes_hiring_recommendation():
    provider = FakeProvider({
        "summary": "Candidate described patient intake duties.",
        "strengths": ["Described patient intake experience"],
        "concerns": [],
        "questions_to_probe": [],
        "recommendation": "Advance to next stage",
    })

    result = generate_screening_summary(
        "Test Candidate",
        "Staff Nurse",
        {"q1": "I supported patient intake."},
        [{"id": "q1", "text": "Describe your experience."}],
        provider,
    )

    assert "recommendation" not in result
    assert result["human_review_required"] is True
    assert result["ai_generation_succeeded"] is True
    assert "must not" in provider.last_system.lower()


def test_screening_summary_has_safe_fallback():
    provider = FakeProvider({
        "_parse_error": "Invalid JSON",
    })

    result = generate_screening_summary(
        "Test Candidate",
        "Staff Nurse",
        {},
        [],
        provider,
    )

    assert result["ai_generation_succeeded"] is False
    assert result["human_review_required"] is True
    assert "recommendation" not in result
    assert result["concerns"]


def test_candidate_summary_labels_qualifications_unverified():
    provider = FakeProvider({
        "overall_summary": "Candidate reports nursing experience.",
        "key_strengths": ["Patient care reported"],
        "experience_highlights": ["Hospital experience reported"],
        "qualification_summary": "BSc Nursing reported; verification required.",
        "areas_for_verification": ["Verify nursing qualification"],
        "recommendation": "Hire",
    })

    result = generate_candidate_summary(
        {
            "education": ["BSc Nursing"],
            "experience": ["Hospital experience"],
        },
        "Staff Nurse",
        provider,
    )

    assert "recommendation" not in result
    assert result["human_review_required"] is True
    assert result["ai_generation_succeeded"] is True
    assert "unverified" in provider.last_system.lower()


def test_candidate_summary_prompt_does_not_request_verified_qualifications():
    provider = FakeProvider({})

    generate_candidate_summary(
        {"education": ["BSc Nursing"]},
        "Staff Nurse",
        provider,
    )

    assert "clearly labelled unverified" in provider.last_prompt
    assert "Do not make hiring recommendations" in provider.last_prompt

def test_screening_summary_deterministic_provider_uses_fallback():
    provider = FakeProvider({
        "_provider": "deterministic",
        "_note": "No AI API key configured",
    })

    result = generate_screening_summary(
        "Test Candidate",
        "Staff Nurse",
        {"q1": "I supported patient care."},
        [{"id": "q1", "text": "Describe your experience."}],
        provider,
    )

    assert result["ai_generation_succeeded"] is False
    assert result["human_review_required"] is True
    assert result["ai_disclaimer"]
    assert result["summary"]
    assert "recommendation" not in result


def test_candidate_summary_deterministic_provider_uses_fallback():
    provider = FakeProvider({
        "_provider": "deterministic",
        "_note": "No AI API key configured",
    })

    result = generate_candidate_summary(
        {
            "education": ["BSc Nursing"],
            "experience": ["Hospital experience"],
        },
        "Staff Nurse",
        provider,
    )

    assert result["ai_generation_succeeded"] is False
    assert result["human_review_required"] is True
    assert result["ai_disclaimer"]
    assert result["overall_summary"]
    assert "recommendation" not in result