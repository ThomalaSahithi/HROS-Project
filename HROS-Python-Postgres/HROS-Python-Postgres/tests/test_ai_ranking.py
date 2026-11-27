
import pytest

from app.services.ai_ranking import rank_candidates_with_explanations


class FakeProvider:
    provider_name = "test"
    model_name = "test-model"

    def complete(self, prompt, system=None, response_format=None):
        return {
            "summary": "Test explanation",
            "strengths": [],
            "skill_gaps": [],
            "next_steps": ["HR review"],
            "confidence_note": "Test data",
        }


@pytest.fixture
def provider():
    return FakeProvider()


def candidate(
    application_id,
    match_score=80,
    screening_status="not_started",
    screening_score=None,
):
    evaluation = {}
    if screening_score is not None:
        evaluation["score"] = screening_score

    return {
        "application_id": application_id,
        "candidate_id": f"candidate-{application_id}",
        "candidate_name": f"Candidate {application_id}",
        "job_title": "Hospital Technician",
        "match_score": match_score,
        "component_scores": {},
        "gaps": {},
        "screening_status": screening_status,
        "screening_eval": evaluation,
    }


def test_completed_screening_uses_weighted_score(provider):
    results = rank_candidates_with_explanations(
        "vacancy-1",
        [
            candidate(
                "app-1",
                match_score=80,
                screening_status="completed",
                screening_score=90,
            )
        ],
        provider,
    )

    assert len(results) == 1
    assert results[0]["composite_score"] == 84
    assert results[0]["scoring_method"] == "match_60_screening_40"
    assert results[0]["provisional"] is False


def test_missing_screening_uses_match_score_only(provider):
    results = rank_candidates_with_explanations(
        "vacancy-1",
        [candidate("app-1", match_score=80)],
        provider,
    )

    assert results[0]["composite_score"] == 80
    assert results[0]["scoring_method"] == (
        "match_only_screening_unavailable"
    )
    assert results[0]["provisional"] is True


def test_incomplete_screening_score_is_not_used(provider):
    results = rank_candidates_with_explanations(
        "vacancy-1",
        [
            candidate(
                "app-1",
                match_score=80,
                screening_status="incomplete",
                screening_score=10,
            )
        ],
        provider,
    )

    assert results[0]["composite_score"] == 80
    assert results[0]["screening_score"] is None
    assert results[0]["provisional"] is True


def test_needs_hr_review_screening_is_not_used(provider):
    results = rank_candidates_with_explanations(
        "vacancy-1",
        [
            candidate(
                "app-1",
                match_score=80,
                screening_status="needs_hr_review",
                screening_score=100,
            )
        ],
        provider,
    )

    assert results[0]["composite_score"] == 80
    assert results[0]["provisional"] is True


def test_candidates_without_match_score_are_not_ranked(provider):
    results = rank_candidates_with_explanations(
        "vacancy-1",
        [
            candidate("app-1", match_score=None),
            candidate("app-2", match_score=75),
        ],
        provider,
    )

    assert len(results) == 1
    assert results[0]["application_id"] == "app-2"
    assert results[0]["position"] == 1


def test_ranking_order_is_deterministic(provider):
    results = rank_candidates_with_explanations(
        "vacancy-1",
        [
            candidate("app-b", match_score=80),
            candidate("app-a", match_score=80),
            candidate("app-c", match_score=70),
        ],
        provider,
    )

    assert [item["application_id"] for item in results] == [
        "app-a",
        "app-b",
        "app-c",
    ]
    assert [item["position"] for item in results] == [1, 2, 3]


def test_all_results_require_hr_review(provider):
    results = rank_candidates_with_explanations(
        "vacancy-1",
        [candidate("app-1")],
        provider,
    )

    assert results[0]["human_review_required"] is True
    assert results[0]["explanation"]["human_review_required"] is True
