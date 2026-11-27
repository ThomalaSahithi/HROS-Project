
from app.workers.runner import _add_candidate_identity_review_flags


def test_email_mismatch_is_flagged_without_overwriting_profile():
    result = {
        "profile": {
            "email": "resume@example.com",
            "phone": "7680836613",
            "full_name": "SAHITHI THOMALA",
        },
        "warnings": [],
        "hr_review_flags": [],
    }

    candidate = {
        "email": "registered@example.com",
        "phone": "7680836613",
        "full_name": "Sahithi Thomala",
    }

    _add_candidate_identity_review_flags(result, candidate)

    assert any(
        flag["code"] == "candidate_email_mismatch"
        for flag in result["hr_review_flags"]
    )
    assert result["profile"]["email"] == "resume@example.com"
    assert result["human_review_required"] is True


def test_matching_phone_formats_are_not_flagged():
    result = {
        "profile": {"phone": "+91 7680836613"},
        "warnings": [],
        "hr_review_flags": [],
    }

    candidate = {
        "phone": "7680836613",
    }

    _add_candidate_identity_review_flags(result, candidate)

    assert not any(
        flag["code"] == "candidate_phone_mismatch"
        for flag in result["hr_review_flags"]
    )


def test_name_mismatch_is_flagged():
    result = {
        "profile": {"full_name": "SAHITHI THOMALA"},
        "warnings": [],
        "hr_review_flags": [],
    }

    candidate = {
        "full_name": "Sahithi-Test",
    }

    _add_candidate_identity_review_flags(result, candidate)

    assert any(
        flag["code"] == "candidate_name_mismatch"
        for flag in result["hr_review_flags"]
    )


def test_name_word_order_does_not_cause_mismatch():
    result = {
        "profile": {"full_name": "THOMALA SAHITHI"},
        "warnings": [],
        "hr_review_flags": [],
    }

    candidate = {
        "full_name": "Sahithi Thomala",
    }

    _add_candidate_identity_review_flags(result, candidate)

    assert not any(
        flag["code"] == "candidate_name_mismatch"
        for flag in result["hr_review_flags"]
    )
