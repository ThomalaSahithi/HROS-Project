
import pytest

from app.services.ai_resume_parser import (
    _validate_ai_response,
    _merge_results,
    ai_parse_resume,
)


# ---------------------------------------------------------
# Valid AI response fixture
# ---------------------------------------------------------

def valid_ai_response():
    return {
        "full_name": "Rahul Sharma",
        "email": "rahul@example.com",
        "phone": "+91 98765 43210",
        "location": "Hyderabad",
        "summary": "Registered nurse with clinical experience.",
        "education": [
            {
                "institution": "ABC Nursing College",
                "degree": "BSc Nursing",
                "field": "Nursing",
                "year": "2022",
            }
        ],
        "experience": [
            {
                "company": "City Hospital",
                "title": "Staff Nurse",
                "start_date": "2022",
                "end_date": "Present",
                "description": "Patient care and clinical support.",
            }
        ],
        "skills": [
            {
                "name": "Patient Care",
                "category": "Clinical",
                "level": "Advanced",
            }
        ],
        "certifications": ["BLS"],
        "total_experience_years": 3,
        "languages": ["English", "Hindi"],
    }


# ---------------------------------------------------------
# Basic parser fixture
# ---------------------------------------------------------

def valid_basic_parse():
    return {
        "parser_version": "hros-resume-1.2",
        "extraction_method": "pdf",
        "source_text_length": 500,
        "warnings": [],
        "profile": {
            "full_name": "Rahul Sharma",
            "email": "rahul@example.com",
            "phone": "+91 98765 43210",
            "location": "Hyderabad",
            "summary": "Nursing professional",
            "education": [],
            "experience": [],
            "skills": [
                {
                    "name": "Patient Care",
                    "source": "basic_parser",
                }
            ],
            "certifications": ["BLS"],
            "experience_years": 3,
            "qualifications": ["BSc Nursing"],
            "projects": [],
        },
    }


# ---------------------------------------------------------
# 1. Valid response
# ---------------------------------------------------------

def test_valid_ai_response_is_accepted():
    result, error = _validate_ai_response(valid_ai_response())

    assert error is None
    assert result is not None
    assert result["full_name"] == "Rahul Sharma"


# ---------------------------------------------------------
# 2. Empty response
# ---------------------------------------------------------

def test_empty_ai_response_is_rejected():
    result, error = _validate_ai_response({})

    assert result is None
    assert error is not None
    assert "Missing fields" in error


# ---------------------------------------------------------
# 3. Missing required field
# ---------------------------------------------------------

def test_missing_required_field_is_rejected():
    response = valid_ai_response()
    del response["email"]

    result, error = _validate_ai_response(response)

    assert result is None
    assert "email" in error


# ---------------------------------------------------------
# 4. Invalid skills structure
# ---------------------------------------------------------

def test_invalid_skills_structure_is_rejected():
    response = valid_ai_response()
    response["skills"] = "Python"

    result, error = _validate_ai_response(response)

    assert result is None
    assert "skills must be a list" in error


# ---------------------------------------------------------
# 5. Invalid education structure
# ---------------------------------------------------------

def test_invalid_education_structure_is_rejected():
    response = valid_ai_response()
    response["education"] = "BSc Nursing"

    result, error = _validate_ai_response(response)

    assert result is None
    assert "education must be a list" in error


# ---------------------------------------------------------
# 6. Invalid experience structure
# ---------------------------------------------------------

def test_invalid_experience_structure_is_rejected():
    response = valid_ai_response()
    response["experience"] = [
        {
            "company": "City Hospital",
            "title": "Staff Nurse",
        }
    ]

    result, error = _validate_ai_response(response)

    assert result is None
    assert "experience[0] is missing fields" in error


# ---------------------------------------------------------
# 7. Negative experience duration
# ---------------------------------------------------------

def test_negative_experience_years_are_rejected():
    response = valid_ai_response()
    response["total_experience_years"] = -2

    result, error = _validate_ai_response(response)

    assert result is None
    assert "non-negative number" in error


# ---------------------------------------------------------
# 8. Boolean experience duration
# ---------------------------------------------------------

def test_boolean_experience_years_are_rejected():
    response = valid_ai_response()
    response["total_experience_years"] = True

    result, error = _validate_ai_response(response)

    assert result is None
    assert "non-negative number" in error


# ---------------------------------------------------------
# 9. JSON string response
# ---------------------------------------------------------

def test_valid_json_string_response_is_accepted():
    import json

    response = valid_ai_response()

    result, error = _validate_ai_response(
        json.dumps(response)
    )

    assert error is None
    assert result is not None
    assert result["full_name"] == "Rahul Sharma"


# ---------------------------------------------------------
# 10. Invalid JSON string
# ---------------------------------------------------------

def test_invalid_json_string_is_rejected():
    result, error = _validate_ai_response(
        "{invalid json"
    )

    assert result is None
    assert error == "AI response contains invalid JSON"


# ---------------------------------------------------------
# 11. Basic parser fallback
# ---------------------------------------------------------

def test_basic_parser_data_is_preserved_when_ai_fails():
    basic = valid_basic_parse()

    result = _merge_results(
        basic,
        {},
        False,
    )

    profile = result["profile"]

    assert result["ai_extraction_succeeded"] is False

    assert profile["full_name"] == "Rahul Sharma"
    assert profile["email"] == "rahul@example.com"
    assert profile["phone"] == "+91 98765 43210"
    assert profile["location"] == "Hyderabad"
    assert profile["certifications"] == ["BLS"]
    assert profile["total_experience_years"] == 3

    assert result["human_review_required"] is True
    assert result["confidence_score"] == 0.0


# ---------------------------------------------------------
# 12. AI data takes precedence
# ---------------------------------------------------------

def test_ai_data_takes_precedence_over_basic_data():
    basic = valid_basic_parse()
    ai = valid_ai_response()

    result = _merge_results(
        basic,
        ai,
        True,
    )

    profile = result["profile"]

    assert result["ai_extraction_succeeded"] is True

    assert profile["full_name"] == "Rahul Sharma"
    assert profile["location"] == "Hyderabad"

    assert profile["skills"][0]["source"] == "ai_extracted"

    assert (
        profile["skills"][0]["verification_status"]
        == "unverified"
    )


# ---------------------------------------------------------
# 13. AI extraction failure falls back safely
# ---------------------------------------------------------

class InvalidResponseProvider:

    provider_name = "test-provider"
    model_name = "test-model"

    def complete(self, *args, **kwargs):
        return {}


def test_ai_parse_resume_falls_back_on_invalid_response():
    basic = valid_basic_parse()

    result = ai_parse_resume(
        text="Sample resume text",
        provider=InvalidResponseProvider(),
        existing_basic_parse=basic,
    )

    assert result["ai_extraction_succeeded"] is False
    assert result["profile"]["full_name"] == "Rahul Sharma"
    assert result["profile"]["email"] == "rahul@example.com"
    assert result["human_review_required"] is True

    assert any(
        "basic parser results were retained" in warning
        for warning in result["warnings"]
    )


# ---------------------------------------------------------
# 14. AI provider exception fallback
# ---------------------------------------------------------

class ExceptionProvider:

    provider_name = "test-provider"
    model_name = "test-model"

    def complete(self, *args, **kwargs):
        raise RuntimeError("Simulated provider failure")


def test_ai_provider_exception_uses_basic_parser():
    basic = valid_basic_parse()

    result = ai_parse_resume(
        text="Sample resume text",
        provider=ExceptionProvider(),
        existing_basic_parse=basic,
    )

    assert result["ai_extraction_succeeded"] is False
    assert result["profile"]["full_name"] == "Rahul Sharma"
    assert result["profile"]["email"] == "rahul@example.com"
    assert result["confidence_score"] == 0.0



def test_ai_certification_disclaimers_are_filtered_and_real_items_kept():
    from app.services.ai_resume_parser import _get_collection

    values = _get_collection(
        {
            "certifications": [
                "No independent professional licence is claimed.",
                "DECLARATION FOR TESTING",
                "BLS",
            ]
        },
        {},
        "certifications",
    )

    assert [item["value"] for item in values] == ["BLS"]
    assert values[0]["verification_status"] == "unverified"


def test_malformed_multi_skill_ai_label_is_not_merged():
    from app.services.ai_resume_parser import _merge_skills

    merged = _merge_skills(
        {
            "skills": [
                {
                    "name": (
                        "Pre-analytical checks, accessioning, sample trac "
                        "haematology and clinical biochemistry workflow awareness"
                    ),
                    "category": None,
                    "level": None,
                },
                {
                    "name": "Specimen handling",
                    "category": "Laboratory",
                    "level": None,
                },
            ]
        },
        {"skills": []},
    )

    assert [item["name"] for item in merged] == ["Specimen handling"]


def test_concise_compound_skill_phrase_is_retained():
    from app.services.ai_resume_parser import _merge_skills

    merged = _merge_skills(
        {
            "skills": [
                {
                    "name": "Infection prevention and control",
                    "category": "Clinical",
                    "level": None,
                }
            ]
        },
        {"skills": []},
    )

    assert len(merged) == 1
    assert merged[0]["name"] == "Infection prevention and control"
    assert merged[0]["verification_status"] == "unverified"
