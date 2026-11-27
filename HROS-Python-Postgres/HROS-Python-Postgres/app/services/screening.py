from typing import Any


def _excerpt(answer: Any, max_len: int = 240) -> str:
    text_val = str(answer).strip()
    if len(text_val) <= max_len:
        return text_val
    return text_val[: max_len - 3].rstrip() + "..."


def _resolve_points(question: dict[str, Any], answer: Any, maximum: float) -> float | None:
    rubric = question.get("rubric") or {}
    choice_scores = rubric.get("choice_scores") or rubric.get("scores") or {}
    answer_type = str(question.get("answer_type") or "").strip().lower()
    ans_str = str(answer).strip()

    if ans_str in choice_scores:
        return float(choice_scores[ans_str])

    # Case-insensitive lookup for yes_no / multiple_choice rubrics
    lower_map = {str(k).strip().lower(): v for k, v in choice_scores.items()}
    if ans_str.lower() in lower_map:
        return float(lower_map[ans_str.lower()])

    # Deterministic numeric threshold rubric support
    if answer_type == "numeric":
        try:
            numeric_val = float(ans_str)
        except (TypeError, ValueError):
            return None
        min_val = rubric.get("min_value", rubric.get("target"))
        if min_val is not None:
            try:
                threshold = float(min_val)
                if threshold <= 0:
                    return maximum if numeric_val >= threshold else 0.0
                if numeric_val >= threshold:
                    return maximum
                if numeric_val >= threshold * 0.5:
                    return round(maximum * 0.5, 2)
                return 0.0
            except (TypeError, ValueError):
                return None

    return None


def evaluate_answers(
    questions: list[dict[str, Any]],
    answers: dict[str, Any],
) -> dict[str, Any]:
    """Produce an evidence-based screening report for HR review.

    Objective rubric scores are calculated deterministically for yes/no,
    multiple-choice, and numeric rubric questions. Free-text and unconfigured
    answers are preserved verbatim with cited excerpts for HR review.
    This function never makes hiring decisions and never scores incomplete
    screenings as zero.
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
        maximum = float(question.get("max_score", 5))
        excerpt = _excerpt(answer)

        if maximum <= 0:
            review_items.append({
                "question_id": qid,
                "reason": "Invalid maximum score configuration.",
                "evidence_excerpt": excerpt,
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
                "evidence_excerpt": excerpt,
            })
            continue

        try:
            raw_points = _resolve_points(question, answer, maximum)
        except (TypeError, ValueError):
            review_items.append({
                "question_id": qid,
                "reason": "Rubric score is not numeric.",
                "evidence_excerpt": excerpt,
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
                "evidence_excerpt": excerpt,
            })
            continue

        if raw_points is None:
            review_items.append({
                "question_id": qid,
                "reason": "Answer requires HR assessment.",
                "evidence_excerpt": excerpt,
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
                "evidence_excerpt": excerpt,
            })
            continue

        if raw_points < 0 or raw_points > maximum:
            review_items.append({
                "question_id": qid,
                "reason": "Rubric score is outside the configured range.",
                "evidence_excerpt": excerpt,
            })
            scored.append({
                "question_id": qid,
                "status": "human_review_required",
                "answer_preserved": True,
                "evidence_excerpt": excerpt,
            })
            continue

        total += raw_points
        max_total += maximum

        item = {
            "question_id": qid,
            "score": round(raw_points, 2),
            "max_score": round(maximum, 2),
            "status": "deterministic_rubric",
            "answer_preserved": True,
            "evidence_excerpt": excerpt,
        }
        scored.append(item)

        if raw_points >= maximum * 0.8:
            strengths.append({
                "question_id": qid,
                "message": "Strong result under the configured objective rubric.",
                "evidence_excerpt": excerpt,
            })
        elif raw_points < maximum * 0.5:
            concerns.append({
                "question_id": qid,
                "type": "low_rubric_score",
                "message": "This answer received a low score under the configured rubric and needs HR review.",
                "evidence_excerpt": excerpt,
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