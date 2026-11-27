from app.services.screening import evaluate_answers

def test_incomplete_is_not_zero_score():
    result=evaluate_answers([{"id":"q1","required":True,"max_score":5}],{})
    assert result["status"]=="incomplete"
    assert result["score"] is None

def test_open_text_requires_human_review_and_preserves_answer():
    result=evaluate_answers([{"id":"q1","required":True,"max_score":5}],{"q1":"I have five years experience"})
    assert result["status"]=="needs_hr_review"
    assert result["items"][0]["answer_preserved"] is True
