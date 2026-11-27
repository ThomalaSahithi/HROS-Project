
from app.services.resume_parser import (
    extract_sections,
    extract_name,
    extract_email,
    extract_phone,
    extract_experience_date_ranges,
    extract_experience_years,
    _calculate_unique_experience_months,
)


def test_extract_candidate_name():
    text = "John Doe\nRegistered Nurse\nHyderabad"
    assert extract_name(text) == "John Doe"


def test_extract_email():
    text = "Contact: john.doe@example.com"
    email, emails = extract_email(text)

    assert email == "john.doe@example.com"
    assert len(emails) == 1


def test_extract_phone():
    text = "Mobile: +91 98765 43210"
    phone = extract_phone(text)

    assert phone is not None
    assert "98765" in phone


def test_extract_resume_sections():
    text = """
Professional Summary
Experienced registered nurse.

Education
BSc Nursing

Clinical Experience
Registered Nurse, City Hospital

Certifications
BLS
ACLS
"""

    sections = extract_sections(text)

    assert "Experienced registered nurse." in sections["summary"]
    assert "BSc Nursing" in sections["education"]
    assert "Registered Nurse" in sections["experience"]
    assert "BLS" in sections["certifications"]


def test_extract_year_only_experience_dates():
    ranges, warnings = extract_experience_date_ranges(
        "Registered Nurse\n2019 - 2023"
    )

    assert len(ranges) == 1
    assert ranges[0]["months"] == 60
    assert warnings == []


def test_extract_present_experience_date():
    ranges, warnings = extract_experience_date_ranges(
        "Registered Nurse\nJan 2020 - Present"
    )

    assert len(ranges) == 1
    assert ranges[0]["months"] > 0
    assert warnings == []


def test_overlapping_experience_is_not_double_counted():
    ranges, warnings = extract_experience_date_ranges(
        """
        Job A: Jan 2020 - Dec 2021
        Job B: Jan 2021 - Dec 2022
        """
    )

    assert len(ranges) == 2

    total_months = _calculate_unique_experience_months(
        ranges
    )

    assert total_months == 36
    assert warnings == []


def test_explicit_experience_duration():
    text = "Professional experience: 5 years"

    assert extract_experience_years(text) == 5.0


def test_experience_calculated_from_resume_section():
    text = """
Experience
Registered Nurse
2019 - 2023

Education
BSc Nursing
"""

    assert extract_experience_years(text) == 5.0
