from app.services.matching import calculate_match

def test_explainable_matching_and_missing_mandatory():
    result=calculate_match({"skills":[{"name":"JS","evidence":"Skills section"}],"experience_years":3,"qualifications":"BSc Nursing"},[
        {"type":"skill","value":"JavaScript","mandatory":True,"weight":2},
        {"type":"skill","value":"Python","mandatory":True,"weight":1},
        {"type":"experience_years","value":"2","mandatory":True,"weight":1},
    ])
    assert result["score"]==75.0
    assert result["matched_requirements"][0]["requirement"]=="JavaScript"
    assert result["missing_mandatory"][0]["requirement"]=="Python"
    assert result["decision"]=="HR_REVIEW_REQUIRED"

def test_unknown_experience_is_not_assumed_zero_or_pass():
    result=calculate_match({},[{"type":"experience_years","value":"2","mandatory":True,"weight":1}])
    assert result["score"]==0.0
    assert result["missing_mandatory"]
    assert any("could not be verified" in x for x in result["warnings"])


def test_healthcare_skill_alias_matching():
    result = calculate_match(
        {
            "skills": [
                {
                    "name": "OT Nursing",
                    "evidence": "Worked in the operation theatre",
                    "verification_status": "unverified",
                }
            ]
        },
        [
            {
                "type": "skill",
                "value": "Operation Theatre Nursing",
                "mandatory": True,
                "weight": 1,
            }
        ],
    )

    assert result["score"] == 100.0
    assert len(result["matched_requirements"]) == 1
    assert result["matched_requirements"][0]["verification_status"] == "unverified"
    assert result["provisional"] is True


def test_structured_education_matching():
    result = calculate_match(
        {
            "education": [
                {
                    "degree": "Bachelor of Science",
                    "field": "Nursing",
                    "institution": "Sample University",
                    "verification_status": "unverified",
                }
            ]
        },
        [
            {
                "type": "qualification",
                "value": "Nursing",
                "mandatory": True,
                "weight": 1,
            }
        ],
    )

    assert result["score"] == 100.0
    assert result["matched_requirements"][0]["verification_status"] == "unverified"


def test_certification_matching_with_structured_record():
    result = calculate_match(
        {
            "certifications": [
                {
                    "value": "Basic Life Support (BLS)",
                    "verification_status": "unverified",
                }
            ]
        },
        [
            {
                "type": "certification",
                "value": "Basic Life Support",
                "mandatory": True,
                "weight": 1,
            }
        ],
    )

    assert result["score"] == 100.0
    assert result["matched_requirements"][0]["verification_status"] == "unverified"
    assert result["provisional"] is True


def test_professional_registration_is_not_assumed_verified():
    result = calculate_match(
        {
            "registrations": [
                {
                    "value": "State Medical Council Registration",
                    "verification_status": "unverified",
                }
            ]
        },
        [
            {
                "type": "registration",
                "value": "State Medical Council Registration",
                "mandatory": True,
                "weight": 1,
            }
        ],
    )

    assert result["score"] == 100.0
    assert result["matched_requirements"][0]["verification_status"] == "unverified"
    assert result["provisional"] is True


def test_skill_evidence_metadata_is_preserved():
    result = calculate_match(
        {
            "skills": [
                {
                    "name": "Patient Care",
                    "evidence": "Supported daily patient care",
                    "evidence_type": "experience",
                    "evidence_source": "work_experience",
                    "verification_status": "unverified",
                }
            ]
        },
        [
            {
                "type": "skill",
                "value": "Patient Care",
                "mandatory": True,
                "weight": 1,
            }
        ],
    )

    matched = result["matched_requirements"][0]

    assert matched["evidence"] == "Supported daily patient care"
    assert matched["evidence_type"] == "experience"
    assert matched["evidence_source"] == "work_experience"
    assert matched["verification_status"] == "unverified"


def test_structured_qualification_combines_degree_and_field():
    result = calculate_match(
        {
            "education": [
                {
                    "degree": "Bachelor of Science",
                    "field": "Medical Laboratory Technology",
                    "verification_status": "unverified",
                }
            ]
        },
        [
            {
                "type": "qualification",
                "value": "Bachelor of Science in Medical Laboratory Technology",
                "mandatory": True,
                "weight": 1,
            }
        ],
    )

    assert result["score"] == 100.0
    assert result["matched_requirements"][0]["verification_status"] == "unverified"


