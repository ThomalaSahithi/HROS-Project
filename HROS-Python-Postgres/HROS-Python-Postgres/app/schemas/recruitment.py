from datetime import datetime
from uuid import UUID
from typing import Any, Literal
from pydantic import BaseModel, Field, ConfigDict

class ResumeCreate(BaseModel):
    application_id: UUID
    filename: str = Field(min_length=1, max_length=255)

class Requirement(BaseModel):
    type: Literal["skill", "experience_years", "qualification", "certification"]
    value: str
    mandatory: bool = True
    weight: float = Field(default=1.0, gt=0, le=100)
    minimum_level: str | None = None

class RequirementsDraft(BaseModel):
    requirements: list[Requirement] = Field(min_length=1, max_length=100)

class ScreeningQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=50)
    text: str = Field(min_length=10, max_length=2000)

    answer_type: Literal[
        "short_text",
        "long_text",
        "multiple_choice",
        "yes_no",
        "numeric",
    ]

    required: bool = True
    options: list[str] = Field(default_factory=list)
    rubric: dict[str, Any] = Field(default_factory=dict)
    max_score: float = Field(default=5, ge=0, le=100)

class ScreeningTemplateCreate(BaseModel):
    vacancy_id: UUID
    questions: list[ScreeningQuestion]
    rubric: dict[str, Any] = {}

class ScreeningAnswers(BaseModel):
    answers: dict[str, Any]
    submit: bool = False

class HumanDecision(BaseModel):
    decision: Literal["advance", "hold", "request_info", "not_advanced", "select"]
    reason: str = Field(min_length=10, max_length=2000)


class CandidateProfileFieldPatch(BaseModel):
    field: Literal["qualifications", "experience_years", "skills", "certifications"]
    action: Literal["confirm", "verify", "correct", "reject"]
    value: Any = None
    reason: str = Field(default="HR verification review", min_length=3, max_length=1000)


class ScreeningOverrideRequest(BaseModel):
    overridden_score: float | None = Field(default=None, ge=0, le=100)
    overridden_outcome: str = Field(default="hr_approved", min_length=2, max_length=100)
    reason: str = Field(min_length=5, max_length=2000)


class InterviewSlotItem(BaseModel):
    scheduled_at: datetime
    duration_minutes: int = Field(default=45, ge=15, le=240)
    interview_mode: Literal["online", "onsite", "phone"] = "online"
    meeting_link: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=500)
    interview_round: str = Field(default="Technical & Clinical Interview", min_length=1, max_length=120)
    candidate_message: str | None = Field(default=None, max_length=2000)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)


class InterviewSlotPropose(BaseModel):
    application_id: UUID
    slots: list[InterviewSlotItem] = Field(min_length=1, max_length=10)

class InterviewCreate(BaseModel):
    application_id: UUID
    scheduled_at: datetime
    duration_minutes: int = Field(default=30, ge=15, le=240)
    interview_mode: Literal["online", "onsite", "phone"]
    meeting_link: str | None = None
    location: str | None = None
    interview_round: str = "Initial Interview"
    candidate_message: str | None = Field(default=None, max_length=2000)

class InterviewUpdate(BaseModel):
    interview_status: Literal["scheduled", "completed", "cancelled", "no_show"] | None = None
    interview_round: str | None = Field(default=None, min_length=1, max_length=100)
    scheduled_at: datetime | None = None
    duration_minutes: int | None = Field(default=None, ge=15, le=240)
    interview_mode: Literal["online", "onsite", "phone"] | None = None
    meeting_link: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=500)
    candidate_message: str | None = Field(default=None, max_length=2000)
    reason: str | None = Field(default=None, max_length=1000)

class ChatInput(BaseModel):
    message: str = Field(min_length=1, max_length=12000)
    conversation_id: UUID | None = None


# ── Phase 3 additions ────────────────────────────────────────────────────────

class VacancyUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=10000)
    qualifications: str | None = Field(default=None, max_length=5000)
    department: str | None = Field(default=None, max_length=255)
    employment_type: str | None = Field(default=None, max_length=100)
    experience_required: str | None = Field(default=None, max_length=255)
    application_deadline: datetime | None = None
    status: Literal["draft", "published", "paused", "closed"] | None = None


class ApplicationStatusUpdate(BaseModel):
    status: Literal[
        "applied", "under_review", "shortlisted",
        "interview_scheduled", "selected", "rejected"
    ]
    reason: str | None = Field(default=None, max_length=2000)


class ApplicationFilter(BaseModel):
    status: str | None = None
    job_id: UUID | None = None
    search: str | None = None
    page: int = Field(default=1, ge=1)
    per_page: int = Field(default=20, ge=1, le=100)


class InterviewFeedbackCreate(BaseModel):
    overall_rating: int = Field(ge=1, le=5)
    technical_score: float | None = Field(default=None, ge=0, le=10)
    communication_score: float | None = Field(default=None, ge=0, le=10)
    culture_fit_score: float | None = Field(default=None, ge=0, le=10)
    strengths: str | None = Field(default=None, max_length=3000)
    concerns: str | None = Field(default=None, max_length=3000)
    recommendation: Literal["strong_hire", "hire", "no_hire", "strong_no_hire", "undecided", "strongly_recommend", "recommend", "neutral", "not_recommend", "strongly_not_recommend"] | None = None
    detailed_notes: str | None = Field(default=None, max_length=10000)


class JobOfferCreate(BaseModel):
    offered_salary: float | None = Field(default=None, ge=0)
    employment_type: str = Field(min_length=2, max_length=100)
    start_date: datetime | None = None
    offer_letter_text: str | None = Field(default=None, max_length=50000)
    expiry_date: datetime | None = None


class JobOfferUpdate(BaseModel):
    status: Literal["sent", "accepted", "declined", "withdrawn"]


class SkillDecision(BaseModel):
    skill_name: str = Field(min_length=1, max_length=255)
    status: Literal["verified", "rejected"]
    reason: str | None = Field(default=None, max_length=1000)


class CandidateProfileUpdate(BaseModel):
    notes: str | None = Field(default=None, max_length=5000)
    verified_skills: list[str] | None = None
    skill_decisions: list[SkillDecision] | None = Field(default=None, max_length=100)
    tags: list[str] | None = None
