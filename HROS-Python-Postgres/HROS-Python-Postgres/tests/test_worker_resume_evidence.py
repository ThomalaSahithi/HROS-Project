from app.workers.runner import _merge_resume_evidence


def test_reparse_removes_only_current_resume_evidence_when_excerpt_disappears():
    current = {
        "excerpt": "Old excerpt",
        "resume_id": "resume-a",
        "sources": [
            {"resume_id": "resume-a", "excerpt": "Old excerpt"},
            {"resume_id": "resume-b", "excerpt": "Other resume evidence"},
        ],
    }
    entry = {"resume_id": "resume-a", "excerpt": "", "source": "resume"}

    result = _merge_resume_evidence(current, entry, "resume-a", "")

    assert result["sources"] == [
        {"resume_id": "resume-b", "excerpt": "Other resume evidence"}
    ]
    assert result["excerpt"] == "Other resume evidence"
    assert result["resume_id"] == "resume-b"


def test_reparse_replaces_current_resume_evidence_and_preserves_other_resume():
    current = {
        "excerpt": "Old A",
        "resume_id": "resume-a",
        "sources": [
            {"resume_id": "resume-a", "excerpt": "Old A"},
            {"resume_id": "resume-b", "excerpt": "B evidence"},
        ],
    }
    entry = {"resume_id": "resume-a", "excerpt": "New A", "source": "resume"}

    result = _merge_resume_evidence(current, entry, "resume-a", "New A")

    assert result["sources"] == [
        {"resume_id": "resume-b", "excerpt": "B evidence"},
        entry,
    ]
    assert result["excerpt"] == "New A"


def test_legacy_evidence_without_resume_id_is_preserved():
    current = {"excerpt": "Legacy excerpt", "source": "resume"}
    entry = {"resume_id": "resume-a", "excerpt": "", "source": "resume"}

    result = _merge_resume_evidence(current, entry, "resume-a", "")

    assert result["sources"] == [
        {"excerpt": "Legacy excerpt", "source": "resume"}
    ]
    assert result["excerpt"] == "Legacy excerpt"
