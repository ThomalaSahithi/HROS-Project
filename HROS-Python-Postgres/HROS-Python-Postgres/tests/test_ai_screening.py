
import pytest

from app.services.ai_screening import (
    validate_screening_questions,
    generate_screening_questions,
)


def valid_questions(count=5):
    return [
        {
            "id": f"q{i}",
            "text": f"Describe your relevant work experience for task {i}.",
            "answer_type": "long_text",
            "required": True,
            "options": [],
            "rubric": {"guidance": "Review job-related evidence."},
            "max_score": 5,
        }
        for i in range(1, count + 1)
    ]


def test_valid_questions_are_normalized():
    result = validate_screening_questions(valid_questions())

    assert len(result) == 5
    assert result[0]["answer_type"] == "long_text"
    assert result[0]["human_review_required"] is True


def test_open_text_is_normalized_to_long_text():
    questions = valid_questions()
    questions[0]["answer_type"] = "open_text"

    result = validate_screening_questions(questions)

    assert result[0]["answer_type"] == "long_text"


def test_string_rubric_is_converted_to_dictionary():
    questions = valid_questions()
    questions[0]["rubric"] = "Review the candidate's relevant evidence."

    result = validate_screening_questions(questions)

    assert result[0]["rubric"]["guidance"] == (
        "Review the candidate's relevant evidence."
    )


def test_duplicate_question_ids_are_rejected():
    questions = valid_questions()
    questions[1]["id"] = questions[0]["id"]

    with pytest.raises(ValueError, match="Duplicate"):
        validate_screening_questions(questions)


def test_unsupported_answer_type_is_rejected():
    questions = valid_questions()
    questions[0]["answer_type"] = "video"

    with pytest.raises(ValueError, match="unsupported"):
        validate_screening_questions(questions)


def test_multiple_choice_requires_options():
    questions = valid_questions()
    questions[0]["answer_type"] = "multiple_choice"
    questions[0]["options"] = ["Yes"]

    with pytest.raises(ValueError, match="2 to 10 options"):
        validate_screening_questions(questions)


def test_non_multiple_choice_discards_options():
    questions = valid_questions()
    questions[0]["options"] = ["Option A", "Option B"]

    result = validate_screening_questions(questions)

    assert result[0]["options"] == []


def test_protected_personal_question_is_rejected():
    questions = valid_questions()
    questions[0]["text"] = "What is your marital status?"

    with pytest.raises(ValueError, match="inappropriate"):
        validate_screening_questions(questions)


def test_question_count_outside_allowed_range_is_rejected():
    with pytest.raises(ValueError, match="between"):
        validate_screening_questions(valid_questions(4))


def test_invalid_max_score_is_rejected():
    questions = valid_questions()
    questions[0]["max_score"] = 150

    with pytest.raises(ValueError, match="maximum score"):
        validate_screening_questions(questions)


class FakeProvider:
    provider_name = "test"
    model_name = "test-model"

    def __init__(self, result):
        self.result = result

    def complete(self, prompt, system="", response_format="json"):
        return self.result


def test_generation_uses_validated_questions():
    provider = FakeProvider(valid_questions())

    result = generate_screening_questions(
        "Laboratory Technician",
        "Hospital laboratory role",
        ["Specimen handling", "Quality control"],
        provider,
    )

    assert len(result) == 5
    assert result[0]["source"] == "ai_generated"


def test_generation_returns_empty_list_on_invalid_ai_output():
    provider = FakeProvider({"_parse_error": "invalid JSON"})

    result = generate_screening_questions(
        "Staff Nurse",
        "Hospital nursing role",
        ["Patient care"],
        provider,
    )

    assert result == []
