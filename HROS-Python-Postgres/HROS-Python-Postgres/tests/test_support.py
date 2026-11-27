from app.services.support_escalation import classify_support

def test_urgent_security_escalation_precedence():
    result=classify_support("chatbot_issue","Security breach","Chatbot is not working")
    assert result["level"]=="urgent"
    assert result["assigned_queue"]=="IT and Security Response"

def test_high_application_failure():
    result=classify_support("applicant_management","Cannot submit application","Application submission failed")
    assert result["level"]=="high"
    assert result["assigned_queue"]=="Recruitment Operations"

def test_normal_support():
    result=classify_support("other","How do I update my profile?","Please share instructions")
    assert result["level"]=="normal"
