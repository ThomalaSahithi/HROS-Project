from typing import Any


def evaluate_answers(
    questions: list[dict[str, Any]],
    answers: dict[str, Any],
) -> dict[str, Any]:
    """Produce an evidence-based screening report for HR review.

    Objective rubric scores are calculated deterministically.
    Free-text and unconfigured answers are never judged automatically.
    This function never makes hiring decisions.
    """
    required_missing = []
    scored = []
    strengths = []
    concerns = []
    review_items = []
    total = 0.0
    max_total = 0.0
    answered_count = 0

    for question in questions:
        qid = str(question["id"])
        answer = answers.get(qid)
        required = question.get("required", True)

        is_missing = (
            answer is None
            or answer == ""
            or answer == []
        )

        if is_missing:
            if required:
                required_missing.append(qid)
                concerns.append({
                    "question_id": qid,
                    "type": "missing_required_answer",
                    "message": "A required answer has not been provided.",
                })
            continue

        answered_count += 1
        rubric = question.get("rubric") or {}
        choice_scores = rubric.get("choice_scores") or {}
        points = choice_scores.get(str(answer))
        maximum = float(question.get("max_score", 5))

        if maximum <= 0:
            review_items.append({
                "question_id": qid,
                "reason": "Invalid maximum score configuration.",
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
            })
            continue

        if points is None:
            review_items.append({
                "question_id": qid,
                "reason": "Answer requires HR assessment.",
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
            })
            continue

        try:
            raw_points = float(points)
        except (TypeError, ValueError):
            review_items.append({
                "question_id": qid,
                "reason": "Rubric score is not numeric.",
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
            })
            continue

        if raw_points < 0 or raw_points > maximum:
            review_items.append({
                "question_id": qid,
                "reason": "Rubric score is outside the configured range.",
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
            })
            continue

        total += raw_points
        max_total += maximum

        item = {
            "question_id": qid,
            "score": round(raw_points, 2),
            "max_score": round(maximum, 2),
            "status": "deterministic_rubric",
        }
        scored.append(item)

        if raw_points >= maximum * 0.8:
            strengths.append({
                "question_id": qid,
                "message": "Strong result under the configured objective rubric.",
            })
        elif raw_points < maximum * 0.5:
            concerns.append({
                "question_id": qid,
                "type": "low_rubric_score",
                "message": "This answer received a low score under the configured rubric and needs HR review.",
            })

    if required_missing:
        status = "incomplete"
    elif review_items:
        status = "needs_hr_review"
    else:
        status = "completed"

    score = round(total / max_total * 100, 2) if max_total else None

    return {
        "status": status,
        "score": score if status == "completed" else None,
        "objective_rubric_score": score,
        "items": scored,
        "answered_count": answered_count,
        "question_count": len(questions),
        "missing_required_question_ids": required_missing,
        "strengths": strengths,
        "concerns": concerns,
        "review_items": review_items,
        "human_review_required": status != "completed" or bool(concerns),
        "decision": "HR_REVIEW_REQUIRED",
        "decision_notice": (
            "This report is advisory screening support only. "
            "It does not make or recommend an automatic hiring decision. "
            "HR must review the evidence and make the decision."
        ),
    }