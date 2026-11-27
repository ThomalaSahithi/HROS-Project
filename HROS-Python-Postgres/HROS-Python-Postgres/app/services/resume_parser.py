
from pathlib import Path
import io
import re
from datetime import date
from typing import Any

import fitz
from docx import Document

from app.services.normalization import normalize_skill
from app.services.healthcare_skill_taxonomy import get_all_skill_entries


PARSER_VERSION = "hros-resume-1.5"


HEALTHCARE_SKILL_ENTRIES = get_all_skill_entries()

# Keep this name for compatibility with any existing parser code.
KNOWN_SKILLS = [
    entry["name"]
    for entry in HEALTHCARE_SKILL_ENTRIES
]


SECTION_ALIASES = {
    "summary": [
        "summary",
        "professional summary",
        "profile",
        "career objective",
        "objective",
        "about me",
        "professional profile",
    ],
    "education": [
        "education",
        "educational qualifications",
        "academic background",
        "academic qualifications",
        "qualifications",
        "education and qualifications",
        "academic details",
    ],
    "experience": [
        "experience",
        "work experience",
        "professional experience",
        "employment history",
        "clinical experience",
        "work history",
        "professional employment",
    ],
    "certifications": [
        "certifications",
        "certificates",
        "licenses and certifications",
        "licences and certifications",
        "professional certifications",
        "licenses",
        "licences",
        "training and certifications",
    ],
    "projects": [
        "projects",
        "academic projects",
        "key projects",
        "professional projects",
    ],
    "skills": [
        "skills",
        "technical skills",
        "key skills",
        "core competencies",
        "clinical skills",
        "areas of expertise",
    ],
}


def normalize_heading(value: str) -> str:
    """Normalize a possible resume section heading."""

    value = value.strip().lower()
    value = re.sub(r"[\s:_&-]+", " ", value)
    value = re.sub(r"[^a-z ]", "", value)

    return re.sub(r"\s+", " ", value).strip()


ALL_HEADINGS = {
    normalize_heading(alias): section
    for section, aliases in SECTION_ALIASES.items()
    for alias in aliases
}


def _add_warning(warnings: list[str], message: str) -> None:
    """Add a warning only once."""

    if message not in warnings:
        warnings.append(message)


def _add_hr_flag(
    flags: list[dict[str, str]],
    code: str,
    severity: str,
    field: str,
    message: str,
) -> None:
    """Add a structured HR review flag."""

    if not any(flag["code"] == code for flag in flags):
        flags.append({
            "code": code,
            "severity": severity,
            "field": field,
            "message": message,
        })


# ---------------------------------------------------------
# PDF and DOCX text extraction
# ---------------------------------------------------------

def extract_text(path: Path) -> tuple[str, str, list[str]]:
    """
    Extract text from PDF or DOCX.

    PDF extraction attempts OCR on individual pages with
    little or no selectable text.

    OCR requires:
      - pytesseract
      - Pillow
      - Tesseract OCR executable
    """

    path = Path(path)
    ext = path.suffix.lower()
    warnings: list[str] = []

    if ext == ".pdf":
        page_texts = []
        ocr_used = False
        ocr_unavailable = False

        with fitz.open(path) as doc:
            if len(doc) == 0:
                warnings.append("PDF contains no pages")
                return "", "pymupdf", warnings

            for page_number, page in enumerate(doc, start=1):
                page_text = page.get_text("text").strip()

                # Attempt OCR only when the page has very little
                # selectable text.
                if len(page_text) < 40:
                    try:
                        import pytesseract
                        from PIL import Image

                        pix = page.get_pixmap(
                            matrix=fitz.Matrix(2, 2),
                            alpha=False,
                        )

                        image = Image.open(
                            io.BytesIO(pix.tobytes("png"))
                        )

                        ocr_text = pytesseract.image_to_string(
                            image
                        ).strip()

                        if ocr_text:
                            if page_text:
                                page_text = (
                                    page_text + "\n" + ocr_text
                                )
                            else:
                                page_text = ocr_text

                            ocr_used = True

                        elif not page_text:
                            _add_warning(
                                warnings,
                                f"OCR produced no text on PDF page "
                                f"{page_number}",
                            )

                    except ImportError:
                        ocr_unavailable = True

                    except Exception as exc:
                        # TesseractNotFoundError and OCR errors
                        # should not prevent basic PDF extraction.
                        ocr_unavailable = True

                        _add_warning(
                            warnings,
                            f"OCR could not process PDF page "
                            f"{page_number}: {type(exc).__name__}",
                        )

                page_texts.append(page_text)

        if ocr_unavailable:
            _add_warning(
                warnings,
                "OCR is unavailable or could not run. Install "
                "Tesseract OCR and the Python OCR dependencies "
                "to process scanned PDF pages.",
            )

        text = "\n\n".join(page_texts)

        method = (
            "pymupdf+tesseract"
            if ocr_used
            else "pymupdf"
        )

        return text, method, warnings

    if ext == ".docx":
        doc = Document(path)

        parts = [
            paragraph.text
            for paragraph in doc.paragraphs
            if paragraph.text.strip()
        ]

        for table in doc.tables:
            for row in table.rows:
                parts.append(
                    " | ".join(
                        cell.text.strip()
                        for cell in row.cells
                    )
                )

        return "\n".join(parts), "python-docx", warnings

    raise ValueError(
        "Only PDF and DOCX resumes are supported"
    )


# ---------------------------------------------------------
# Resume section extraction
# ---------------------------------------------------------

def extract_sections(
    text: str,
) -> dict[str, str | None]:
    """Extract recognized resume sections."""

    sections: dict[str, str | None] = {
        key: None
        for key in SECTION_ALIASES
    }

    lines = (
        text.replace("\r\n", "\n")
        .replace("\r", "\n")
        .split("\n")
    )

    collected: dict[str, list[str]] = {
        key: []
        for key in sections
    }

    active_section = None

    for raw_line in lines:
        line = raw_line.strip()

        if not line:
            continue

        heading = normalize_heading(line)

        inline_heading = re.match(
            r"^([A-Za-z][A-Za-z /&-]{2,45})\s*:\s*(.*)$",
            line,
        )

        if heading in ALL_HEADINGS:
            active_section = ALL_HEADINGS[heading]
            continue

        if inline_heading:
            possible_heading = normalize_heading(
                inline_heading.group(1)
            )

            if possible_heading in ALL_HEADINGS:
                active_section = ALL_HEADINGS[
                    possible_heading
                ]

                remainder = inline_heading.group(2).strip()

                if remainder:
                    collected[active_section].append(
                        remainder
                    )

                continue

        # Stop collecting when a different recognized
        # section heading appears.
        if active_section:
            if heading in ALL_HEADINGS:
                active_section = ALL_HEADINGS[heading]
                continue

        if active_section:
            collected[active_section].append(line)

    for key, values in collected.items():
        content = "\n".join(values).strip()

        sections[key] = (
            content[:5000]
            if content
            else None
        )

    return sections


# ---------------------------------------------------------
# Candidate contact information
# ---------------------------------------------------------

EMAIL_PATTERN = re.compile(
    r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}",
    re.IGNORECASE,
)


PHONE_PATTERN = re.compile(
    # Optional international country code and area code.
    # The extractor below also validates the total digit count.
    r"(?<!\d)"
    r"(?:\+\d{1,3}[\s.-]?)?"
    r"(?:\(?\d{2,5}\)?[\s.-]?)?"
    r"\d(?:[\s.-]?\d){7,13}"
    r"(?!\d)"
)


def extract_email(text: str) -> tuple[str | None, list[str]]:
    """Extract email addresses."""

    matches = EMAIL_PATTERN.findall(text)

    # Remove duplicates while preserving order.
    emails = list(dict.fromkeys(
        email.lower() for email in matches
    ))

    return (
        emails[0] if emails else None,
        emails,
    )


def extract_phone(text: str) -> str | None:
    """Extract a plausible phone number."""

    for match in PHONE_PATTERN.finditer(text):
        candidate = match.group(0).strip()
        digits = re.sub(r"\D", "", candidate)

        if 10 <= len(digits) <= 15:
            return candidate

    return None


def extract_name(text: str) -> str | None:
    """
    Heuristically identify a possible candidate name
    near the beginning of the resume.

    The result is unverified and must be checked by HR.
    """

    excluded_words = {
        "resume",
        "curriculum vitae",
        "curriculum",
        "vitae",
        "cv",
        "profile",
        "personal details",
        "contact details",
        "contact information",
        "professional summary",
        "summary",
        "objective",
        "experience",
        "education",
        "skills",
        "certifications",
        "projects",
    }

    lines = [
        line.strip()
        for line in text.splitlines()
        if line.strip()
    ]

    for line in lines[:12]:
        cleaned = re.sub(
            r"^(name|candidate name)\s*:\s*",
            "",
            line,
            flags=re.IGNORECASE,
        ).strip()

        if not cleaned:
            continue

        lower = cleaned.lower()

        if lower in excluded_words:
            continue

        if "@" in cleaned or "://" in cleaned:
            continue

        if re.search(
            r"\b(phone|mobile|email|address|linkedin)\b",
            lower,
        ):
            continue

        # Avoid treating long sentences as names.
        if len(cleaned) > 60:
            continue

        words = cleaned.split()

        if not 2 <= len(words) <= 5:
            continue

        # Names may contain letters, spaces, apostrophes,
        # periods and hyphens.
        if not re.fullmatch(
            r"[A-Za-z][A-Za-z .'-]*",
            cleaned,
        ):
            continue

        # Reject common headings and sentences.
        if any(
            word.lower() in excluded_words
            for word in words
        ):
            continue

        return cleaned.strip(" .-")

    return None


def extract_location(text: str) -> str | None:
    """Extract location only when explicitly labelled."""

    pattern = re.compile(
        r"(?im)^\s*"
        r"(?:location|current location|city|address)"
        r"\s*[:\-]\s*(.{2,100})$"
    )

    match = pattern.search(text)

    if not match:
        return None

    value = match.group(1).strip()

    # Avoid including an entire contact-information line.
    value = re.split(
        r"\s+(?:email|phone|mobile)\s*:",
        value,
        maxsplit=1,
        flags=re.IGNORECASE,
    )[0]

    return value.strip(" ,;") or None


# ---------------------------------------------------------
# Experience date extraction
# ---------------------------------------------------------

MONTH_PATTERN = (
    r"(?:January|February|March|April|May|June|July|"
    r"August|September|October|November|December|"
    r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)"
)

DATE_TOKEN = (
    rf"(?:{MONTH_PATTERN}\s+\d{{4}}"
    rf"|\d{{1,2}}[/-]\d{{4}}"
    rf"|\d{{4}})"
)

END_DATE_TOKEN = (
    rf"(?:{DATE_TOKEN}|Present|Current|Now)"
)

DATE_RANGE_PATTERN = re.compile(
    rf"(?<!\w)"
    rf"({DATE_TOKEN})"
    rf"\s*(?:-|–|—|to|until)\s*"
    rf"({END_DATE_TOKEN})"
    rf"(?!\w)",
    re.IGNORECASE,
)


MONTH_NUMBERS = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}


def _parse_date_token(
    value: str,
    is_end: bool = False,
) -> tuple[int, int] | None:
    """Convert a resume date token to (year, month)."""

    value = value.strip()

    if value.lower() in {
        "present",
        "current",
        "now",
    }:
        today = date.today()
        return today.year, today.month

    month_match = re.fullmatch(
        rf"({MONTH_PATTERN})\s+(\d{{4}})",
        value,
        re.IGNORECASE,
    )

    if month_match:
        month = MONTH_NUMBERS[
            month_match.group(1).lower()
        ]

        year = int(month_match.group(2))
        return year, month

    numeric_match = re.fullmatch(
        r"(\d{1,2})[/-](\d{4})",
        value,
    )

    if numeric_match:
        month = int(numeric_match.group(1))
        year = int(numeric_match.group(2))

        if 1 <= month <= 12:
            return year, month

        return None

    year_match = re.fullmatch(
        r"\d{4}",
        value,
    )

    if year_match:
        year = int(value)

        if 1900 <= year <= date.today().year + 1:
            # Year-only dates use January for a start
            # and December for an end.
            return year, 12 if is_end else 1

    return None


def extract_experience_date_ranges(
    text: str,
) -> tuple[list[dict[str, Any]], list[str]]:
    """
    Extract employment date ranges from experience text.

    Overlapping ranges are merged when calculating total
    experience to avoid double-counting months.
    """

    ranges: list[dict[str, Any]] = []
    warnings: list[str] = []

    for match in DATE_RANGE_PATTERN.finditer(text):
        start_value = match.group(1)
        end_value = match.group(2)

        start = _parse_date_token(start_value)
        end = _parse_date_token(
            end_value,
            is_end=True,
        )

        if not start or not end:
            continue

        start_year, start_month = start
        end_year, end_month = end

        start_index = start_year * 12 + start_month
        end_index = end_year * 12 + end_month

        if end_index < start_index:
            _add_warning(
                warnings,
                f"Invalid experience date range: "
                f"{start_value} - {end_value}",
            )
            continue

        total_months = end_index - start_index + 1

        if total_months > 600:
            _add_warning(
                warnings,
                f"Unusually long experience date range: "
                f"{start_value} - {end_value}",
            )
            continue

        ranges.append({
            "start": start_value,
            "end": end_value,
            "start_index": start_index,
            "end_index": end_index,
            "months": total_months,
        })

    return ranges, warnings


def _calculate_unique_experience_months(
    ranges: list[dict[str, Any]],
) -> int:
    """Calculate total months without double-counting overlap."""

    if not ranges:
        return 0

    intervals = sorted(
        (
            item["start_index"],
            item["end_index"],
        )
        for item in ranges
    )

    merged = []

    current_start, current_end = intervals[0]

    for start, end in intervals[1:]:
        if start <= current_end + 1:
            current_end = max(current_end, end)
        else:
            merged.append(
                (current_start, current_end)
            )

            current_start, current_end = start, end

    merged.append(
        (current_start, current_end)
    )

    return sum(
        end - start + 1
        for start, end in merged
    )


def extract_experience_years(
    text: str,
) -> float | None:
    """
    Extract total experience.

    Explicitly stated experience duration takes priority.
    Otherwise, calculate from date ranges in the experience
    section.
    """

    explicit_patterns = [
        r"\b(\d+(?:\.\d+)?)\s*\+?\s*years?\s+of\s+"
        r"(?:professional\s+|clinical\s+|work\s+)?experience\b",

        r"\bexperience\s*:\s*(\d+(?:\.\d+)?)\s*\+?\s*years?\b",

        r"\b(\d+(?:\.\d+)?)\s*\+?\s*years?\s+"
        r"(?:of\s+)?(?:clinical|professional|work)\s+experience\b",
    ]

    for pattern in explicit_patterns:
        match = re.search(
            pattern,
            text,
            re.IGNORECASE,
        )

        if match:
            try:
                return float(match.group(1))
            except ValueError:
                pass

    sections = extract_sections(text)

    experience_text = (
        sections.get("experience")
        or ""
    )

    if not experience_text:
        return None

    ranges, _ = extract_experience_date_ranges(
        experience_text
    )

    if not ranges:
        return None

    total_months = _calculate_unique_experience_months(
        ranges
    )

    return round(total_months / 12, 1)


# ---------------------------------------------------------
# Skill extraction and evidence
# ---------------------------------------------------------

def _skill_term_pattern(terms: list[str]) -> re.Pattern[str] | None:
    """Build a case-insensitive whole-term matcher for skill names/aliases."""

    unique_terms = list(dict.fromkeys(
        term.strip()
        for term in terms
        if isinstance(term, str) and term.strip()
    ))
    if not unique_terms:
        return None

    # Longest-first prevents a short alias from taking precedence over a
    # more specific phrase (for example, a specialty containing a base term).
    unique_terms.sort(key=len, reverse=True)
    alternatives = "|".join(re.escape(term) for term in unique_terms)
    return re.compile(
        r"(?<![A-Za-z0-9])(?:" + alternatives + r")(?![A-Za-z0-9])",
        re.IGNORECASE,
    )


# Activity phrases are explicit resume evidence for the named skill.
# They indicate that the resume mentions an activity; they do not verify competence.
SKILL_EVIDENCE_TERMS = {
    "Vital Signs Monitoring": [
        "recorded vital signs",
        "monitored vital signs",
        "measured vital signs",
        "checked vital signs",
        "took vital signs",
        "documented vital signs",
    ],
    "Clinical Documentation": [
        "maintained patient records",
        "documented patient care",
        "recorded patient information",
        "completed clinical documentation",
        "updated patient records",
        "assisted with clinical documentation",
    ],
    "Patient Care": [
        "supported daily patient care",
        "provided patient care",
        "assisted with patient care",
        "delivered patient care",
    ],
    "Infection Prevention": [
        "followed infection prevention procedures",
        "followed infection control procedures",
        "implemented infection control measures",
    ],
    "Patient Education": [
        "supported patient education",
        "educated patients",
        "provided patient education",
        "counselled patients",
        "counseled patients",
    ],
}


def _is_resume_disclaimer_line(value: str) -> bool:
    """Identify synthetic-resume and non-employment disclaimer text."""

    if not isinstance(value, str):
        return False

    normalized = re.sub(r"\s+", " ", value).casefold()
    disclaimer_patterns = (
        r"\bsynthetic\s+(?:resume|candidate|profile|example|test data)\b",
        r"\bfictional\s+(?:resume|candidate|profile|experience|institution)\b",
        r"\bmust not be used\b",
        r"\bmust not be treated as\b",
        r"\bnot be used to\b",
        r"\bnot intended for\b",
        r"\bnot for employment\b",
        r"\bno independent professional licen[cs]e\b",
        r"\bexternal certification is claimed\b",
        r"\bverify a real person(?:'s|s) qualifications\b",
        r"\bnot a real (?:person|candidate|resume)\b",
        r"\brecruitment decision\b",
        r"\bfor testing purposes only\b",
        r"\bdeclaration for testing\b",
        r"\bsynthetic test data\b",
        r"\bgenerated for .*\b(?:qa|testing)\b",
        r"\bnot an actual (?:qualification|credential|certification)\b",
        r"\bcandidate, contact details, institution\b",
    )
    return any(re.search(pattern, normalized) for pattern in disclaimer_patterns)


def _extract_skill_evidence_match(
    text: str,
    skill: str,
    aliases: list[str] | None = None,
    evidence_terms: list[str] | None = None,
) -> tuple[str, str]:
    """Return a short evidence excerpt and the exact matched phrase."""

    if not text or not skill:
        return "", ""

    # Exclude explicit synthetic-resume and non-employment disclaimers.
    # Such text is not evidence of a candidate skill or credential.
    searchable_lines = [
        line
        for line in text.splitlines()
        if not _is_resume_disclaimer_line(line)
    ]
    searchable_text = "\n".join(searchable_lines).strip()

    if not searchable_text:
        return "", ""

    text = searchable_text
    terms = [skill, *(aliases or []), *(evidence_terms or [])]
    pattern = _skill_term_pattern(terms)
    if pattern is None:
        return "", ""

    match = pattern.search(text)
    if not match:
        return "", ""

    left_boundary = max(
        text.rfind(".", 0, match.start()),
        text.rfind("!", 0, match.start()),
        text.rfind("?", 0, match.start()),
        text.rfind("\n", 0, match.start()),
    )
    right_candidates = [
        position
        for position in (
            text.find(".", match.end()),
            text.find("!", match.end()),
            text.find("?", match.end()),
            text.find("\n", match.end()),
        )
        if position != -1
    ]

    start = (
        left_boundary + 1
        if left_boundary >= 0
        else max(0, match.start() - 90)
    )
    end = (
        min(right_candidates) + 1
        if right_candidates
        else min(len(text), match.end() + 110)
    )

    if match.start() - start > 110:
        start = max(start, match.start() - 110)
    if end - match.end() > 130:
        end = match.end() + 130

    excerpt = re.sub(r"\s+", " ", text[start:end]).strip()
    return excerpt[:240], match.group(0)


def extract_skill_evidence(
    text: str,
    skill: str,
    aliases: list[str] | None = None,
) -> str:
    """Compatibility wrapper returning only the evidence excerpt."""

    evidence, _matched_term = _extract_skill_evidence_match(
        text=text,
        skill=skill,
        aliases=aliases,
    )
    return evidence


def extract_skills(
    text: str,
    evidence_text: str | None = None,
    sections: dict[str, str | None] | None = None,
) -> list[dict[str, Any]]:
    """Extract taxonomy skills with section-aware, evidence-backed provenance.

    Evidence priority:
      1. Experience
      2. Projects
      3. Certifications
      4. Education
      5. Skills list
      6. Summary

    If section headings are unavailable, use evidence_text and then the
    complete resume as a fallback. Every extracted skill remains unverified.
    """

    skills: list[dict[str, Any]] = []

    has_recognized_sections = bool(
        sections
        and any(
            isinstance(value, str) and value.strip()
            for value in sections.values()
        )
    )

    section_priority = [
        ("experience", "experience"),
        ("projects", "project"),
        ("certifications", "certification"),
        ("education", "education"),
        ("skills", "skills_list"),
        ("summary", "summary"),
    ]

    for entry in HEALTHCARE_SKILL_ENTRIES:
        skill_name = entry["name"]
        aliases = entry.get("aliases", [])
        activity_terms = SKILL_EVIDENCE_TERMS.get(skill_name, [])

        evidence = ""
        matched_term = ""
        evidence_type = ""
        evidence_source = ""

        # Prefer evidence from the most useful recognized resume section.
        if sections:
            for section_key, source_type in section_priority:
                section_text = sections.get(section_key)
                if not section_text or not section_text.strip():
                    continue

                found_evidence, found_term = _extract_skill_evidence_match(
                    text=section_text,
                    skill=skill_name,
                    aliases=aliases,
                    evidence_terms=activity_terms,
                )
                if found_evidence:
                    evidence = found_evidence
                    matched_term = found_term
                    evidence_type = source_type
                    evidence_source = "resume"
                    break

        # Use combined/full text only when no recognized section content
        # was extracted. This prevents unrelated footer/disclaimer text
        # from being treated as skill evidence.
        if not evidence and not has_recognized_sections:
            fallback_text = (
                evidence_text
                if evidence_text and evidence_text.strip()
                else text
            )
            found_evidence, found_term = _extract_skill_evidence_match(
                text=fallback_text,
                skill=skill_name,
                aliases=aliases,
                evidence_terms=activity_terms,
            )
            if found_evidence:
                evidence = found_evidence
                matched_term = found_term
                evidence_type = "other"
                evidence_source = "resume"

            # Last-resort full-resume fallback for legacy callers whose
            # evidence_text is narrower than the original resume text.
            if not evidence and text and evidence_text != text:
                found_evidence, found_term = _extract_skill_evidence_match(
                    text=text,
                    skill=skill_name,
                    aliases=aliases,
                    evidence_terms=activity_terms,
                )
                if found_evidence:
                    evidence = found_evidence
                    matched_term = found_term
                    evidence_type = "other"
                    evidence_source = "resume"

        if not evidence:
            continue

        skills.append({
            "name": skill_name,
            "normalized": normalize_skill(skill_name),
            "category": entry["category"],
            "source": "resume",
            "verification": "unverified",
            "verification_status": "unverified",
            "evidence": evidence,
            "matched_term": matched_term,
            "evidence_type": evidence_type,
            "evidence_source": evidence_source,
            "page_or_section": evidence_type,
        })

    return skills


# ---------------------------------------------------------
# Certification extraction
# ---------------------------------------------------------

def extract_certifications(
    certification_text: str | None,
) -> list[str]:
    """Convert certification section text into entries."""

    if not certification_text:
        return []

    certifications = []

    for line in certification_text.splitlines():
        value = line.strip()

        if _is_resume_disclaimer_line(value):
            continue

        # Skip continuation fragments from a disclaimer split by PDF layout.
        normalized = re.sub(r"\\s+", " ", value).casefold()
        if any(
            phrase in normalized
            for phrase in (
                "must not be treated as credentials",
                "independent professional licence",
                "independent professional license",
                "declaration for testing",
                "synthetic test data",
                "external certification is claimed",
            )
        ):
            continue

        value = re.sub(
            r"^[\s•*\-–—\d.)]+",
            "",
            value,
        ).strip()

        if value and value not in certifications:
            certifications.append(value[:250])

    return certifications[:50]


# ---------------------------------------------------------
# HR error detection
# ---------------------------------------------------------

def detect_hr_review_flags(
    profile: dict[str, Any],
    text: str,
    date_warnings: list[str],
) -> list[dict[str, str]]:
    """
    Detect missing or questionable resume information.

    Flags are review prompts, not automatic rejection
    decisions.
    """

    flags: list[dict[str, str]] = []

    if not profile.get("full_name"):
        _add_hr_flag(
            flags,
            "missing_candidate_name",
            "warning",
            "full_name",
            "Candidate name could not be confidently extracted.",
        )

    if not profile.get("email"):
        _add_hr_flag(
            flags,
            "missing_email",
            "warning",
            "email",
            "No email address was detected.",
        )

    if not profile.get("phone"):
        _add_hr_flag(
            flags,
            "missing_phone",
            "warning",
            "phone",
            "No valid-looking phone number was detected.",
        )

    if not profile.get("education"):
        _add_hr_flag(
            flags,
            "missing_education",
            "warning",
            "education",
            "Education or qualification section was not detected.",
        )

    if not profile.get("experience"):
        _add_hr_flag(
            flags,
            "missing_experience_section",
            "warning",
            "experience",
            "Work or clinical experience section was not detected.",
        )

    if (
        profile.get("total_experience_years") is None
        and profile.get("experience_years") is None
    ):
        _add_hr_flag(
            flags,
            "experience_duration_unavailable",
            "info",
            "experience_years",
            "Total experience could not be calculated reliably.",
        )

    if not profile.get("skills"):
        _add_hr_flag(
            flags,
            "no_recognized_skills",
            "info",
            "skills",
            "No skills from the healthcare workforce taxonomy were detected.",
        )

    if not profile.get("certifications"):
        _add_hr_flag(
            flags,
            "no_certifications_detected",
            "info",
            "certifications",
            "No certification entries were detected. HR should verify whether certifications are required.",
        )

    email, emails = extract_email(text)

    if len(emails) > 1:
        _add_hr_flag(
            flags,
            "multiple_email_addresses",
            "info",
            "email",
            "Multiple email addresses were found. HR should confirm the preferred contact address.",
        )

    for warning in date_warnings:
        _add_hr_flag(
            flags,
            "invalid_experience_date_range",
            "warning",
            "experience",
            warning,
        )

    return flags


# ---------------------------------------------------------
# Main resume parser
# ---------------------------------------------------------

def parse_resume(path: Path) -> dict[str, Any]:
    """
    Parse a candidate resume.

    Extracted information is unverified and must not be
    treated as a final HR eligibility decision.
    """

    text, method, warnings = extract_text(path)

    if not text.strip():
        _add_warning(
            warnings,
            "No selectable text extracted; manual review required.",
        )

    sections = extract_sections(text)

    full_name = extract_name(text)

    email, emails = extract_email(text)

    phone = extract_phone(text)

    location = extract_location(text)

    evidence_sections = [
        sections.get(section)
        for section in ("experience", "skills", "projects", "education", "summary")
        if sections.get(section)
    ]
    evidence_text = "\n".join(evidence_sections)
    skills = extract_skills(
        text,
        evidence_text=evidence_text,
        sections=sections,
    )

    experience_text = sections.get("experience") or ""

    date_ranges, date_warnings = (
        extract_experience_date_ranges(
            experience_text
        )
    )

    for warning in date_warnings:
        _add_warning(warnings, warning)

    experience_years = extract_experience_years(text)

    certifications = extract_certifications(
        sections.get("certifications")
    )

    profile = {
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "location": location,
        "summary": sections.get("summary"),
        "skills": skills,
        "experience_years": experience_years,
        "total_experience_years": experience_years,
        "qualifications": sections.get("education"),
        "education": sections.get("education"),
        "experience": sections.get("experience"),
        "experience_date_ranges": [
            {
                "start": item["start"],
                "end": item["end"],
                "months": item["months"],
            }
            for item in date_ranges
        ],
        "certifications": certifications,
        "certifications_text": sections.get("certifications"),
        "projects": sections.get("projects"),
        "languages": [],
    }

    hr_review_flags = detect_hr_review_flags(
        profile,
        text,
        date_warnings,
    )

    if hr_review_flags:
        _add_warning(
            warnings,
            "HR verification required: review the extracted "
            "information and the structured HR review flags.",
        )

    # Preserve the existing general verification warning.
    _add_warning(
        warnings,
        "Extracted resume information and skills are unverified "
        "and require HR review.",
    )

    return {
        "parser_version": PARSER_VERSION,
        "extraction_method": method,
        "profile": profile,
        "warnings": warnings,
        "hr_review_flags": hr_review_flags,
        "human_review_required": True,
        "source_text_length": len(text),
    }
