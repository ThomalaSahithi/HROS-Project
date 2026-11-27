
from app.services.resume_parser import extract_skills
from app.services.ai_resume_parser import _merge_skills
from app.services.healthcare_skill_taxonomy import get_all_skill_entries


def test_healthcare_taxonomy_has_all_categories():
    entries = get_all_skill_entries()

    categories = {entry["category"] for entry in entries}

    assert len(entries) >= 150
    assert len(categories) == 9


def test_resume_parser_recognizes_healthcare_aliases():
    resume_text = """
    Worked as a General Surgeon performing Laparoscopic Surgery.
    Experienced in OT Nursing and patient care.
    Used EHR systems for clinical documentation.
    """

    skills = extract_skills(resume_text)

    names = {skill["name"] for skill in skills}

    assert "General Surgery" in names
    assert "Laparoscopic Surgery" in names
    assert "Operation Theatre Nursing" in names
    assert "Electronic Medical Records" in names

    assert all(skill["evidence"] for skill in skills)


def test_ai_merge_maps_aliases_and_prevents_duplicates():
    resume_text = """
    Worked as a General Surgeon performing Laparoscopic Surgery.
    Experienced in OT Nursing and patient care.
    Used EHR systems for clinical documentation.
    """

    basic_skills = extract_skills(resume_text)

    ai_result = {
        "skills": [
            {"name": "General Surgeon"},
            {"name": "General Surgery"},
            {"name": "OT Nursing"},
            {"name": "EHR"},
            {"name": "Electronic Medical Records"},
        ]
    }

    merged = _merge_skills(ai_result, {"skills": basic_skills})

    names = [skill["name"] for skill in merged]

    assert len(names) == len(set(names))

    assert "General Surgery" in names
    assert "Operation Theatre Nursing" in names
    assert "Electronic Medical Records" in names

    assert all(skill.get("evidence") for skill in merged)


def test_ai_only_skills_do_not_receive_fabricated_evidence():
    ai_result = {
        "skills": [
            {
                "name": "Ventilator Care",
                "evidence": "AI-generated unsupported evidence",
            }
        ]
    }

    merged = _merge_skills(ai_result, {"skills": []})

    assert len(merged) == 1
    assert merged[0]["name"] == "Ventilator Care"
    assert not merged[0].get("evidence")
    assert merged[0]["verification_status"] == "unverified"


def test_all_merged_skills_remain_unverified():
    resume_text = """
    Experienced in General Surgery, Patient Care,
    ICU Nursing and Electronic Medical Records.
    """

    basic_skills = extract_skills(resume_text)

    ai_result = {
        "skills": [
            {"name": "General Surgery"},
            {"name": "Patient Care"},
        ]
    }

    merged = _merge_skills(ai_result, {"skills": basic_skills})

    assert merged
    assert all(
        skill["verification_status"] == "unverified"
        for skill in merged
    )
