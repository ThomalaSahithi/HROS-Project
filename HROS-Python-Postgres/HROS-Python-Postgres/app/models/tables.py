from sqlalchemy import Column, String, Text, DateTime, Boolean, Integer, ForeignKey, Numeric, JSON, UniqueConstraint, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from pgvector.sqlalchemy import Vector
from app.core.db import Base

class UserProfile(Base):
    __tablename__ = "user_profiles"
    user_id = Column(UUID(as_uuid=True), primary_key=True)
    role = Column(String(32), nullable=False)
    hospital_id = Column(UUID(as_uuid=True), ForeignKey("hospitals.id"))
    is_active = Column(Boolean, nullable=False, server_default="true")

class Resume(Base):
    __tablename__ = "candidate_resumes"
    id = Column(UUID(as_uuid=True), primary_key=True)
    application_id = Column(UUID(as_uuid=True), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False)
    candidate_id = Column(UUID(as_uuid=True), ForeignKey("candidates.id"), nullable=False)
    hospital_id = Column(UUID(as_uuid=True), ForeignKey("hospitals.id"), nullable=False)
    storage_path = Column(Text, nullable=False)
    filename = Column(Text, nullable=False)
    mime_type = Column(String(120), nullable=False)
    size_bytes = Column(Integer, nullable=False)
    sha256 = Column(String(64), nullable=False)
    status = Column(String(30), nullable=False, server_default="uploaded")
    uploaded_at = Column(DateTime(timezone=True), server_default=func.now())

class ParseResult(Base):
    __tablename__ = "resume_parsing_results"
    id = Column(UUID(as_uuid=True), primary_key=True)
    resume_id = Column(UUID(as_uuid=True), ForeignKey("candidate_resumes.id", ondelete="CASCADE"), nullable=False)
    extracted_json = Column(JSON, nullable=False)
    extraction_method = Column(String(40), nullable=False)
    warnings = Column(JSON, nullable=False, server_default="[]")
    confidence = Column(Numeric(5,4))
    parser_version = Column(String(40), nullable=False)
    processed_at = Column(DateTime(timezone=True), server_default=func.now())

class CandidateSkill(Base):
    __tablename__ = "candidate_skills"
    id = Column(UUID(as_uuid=True), primary_key=True)
    candidate_id = Column(UUID(as_uuid=True), ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False)
    skill_key = Column(String(160), nullable=False)
    display_name = Column(String(160), nullable=False)
    evidence = Column(JSON, nullable=False, server_default="{}")
    verification_status = Column(String(24), nullable=False, server_default="unverified")

class RequirementVersion(Base):
    __tablename__ = "job_requirement_versions"
    id = Column(UUID(as_uuid=True), primary_key=True)
    vacancy_id = Column(UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False)
    hospital_id = Column(UUID(as_uuid=True), ForeignKey("hospitals.id"), nullable=False)
    version_no = Column(Integer, nullable=False)
    status = Column(String(20), nullable=False, server_default="draft")
    criteria = Column(JSON, nullable=False)
    approved_by = Column(UUID(as_uuid=True))
    approved_at = Column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("vacancy_id", "version_no"),)

class MatchResult(Base):
    __tablename__ = "candidate_job_matches"
    id = Column(UUID(as_uuid=True), primary_key=True)
    application_id = Column(UUID(as_uuid=True), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False)
    vacancy_id = Column(UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False)
    requirement_version_id = Column(UUID(as_uuid=True), ForeignKey("job_requirement_versions.id"), nullable=False)
    algorithm_version = Column(String(40), nullable=False)
    total_score = Column(Numeric(6,2), nullable=False)
    component_scores = Column(JSON, nullable=False)
    gaps = Column(JSON, nullable=False)
    warnings = Column(JSON, nullable=False)
    status = Column(String(24), nullable=False, server_default="calculated")

class ScreeningTemplate(Base):
    __tablename__ = "screening_templates"
    id = Column(UUID(as_uuid=True), primary_key=True)
    vacancy_id = Column(UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False)
    version_no = Column(Integer, nullable=False)
    status = Column(String(20), nullable=False, server_default="draft")
    created_by = Column(UUID(as_uuid=True), nullable=False)
    questions = Column(JSON, nullable=False)
    rubric = Column(JSON, nullable=False)
    __table_args__ = (UniqueConstraint("vacancy_id", "version_no"),)

class CandidateScreening(Base):
    __tablename__ = "candidate_screenings"
    id = Column(UUID(as_uuid=True), primary_key=True)
    application_id = Column(UUID(as_uuid=True), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False)
    template_id = Column(UUID(as_uuid=True), ForeignKey("screening_templates.id"), nullable=False)
    status = Column(String(24), nullable=False, server_default="invited")
    answers = Column(JSON, nullable=False, server_default="{}")
    evaluation = Column(JSON)
    submitted_at = Column(DateTime(timezone=True))

class Ranking(Base):
    __tablename__ = "candidate_rankings"
    id = Column(UUID(as_uuid=True), primary_key=True)
    vacancy_id = Column(UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False)
    application_id = Column(UUID(as_uuid=True), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False)
    score = Column(Numeric(6,2), nullable=False)
    position = Column(Integer, nullable=False)
    explanation = Column(JSON, nullable=False)
    model_version = Column(String(50), nullable=False)

class Reminder(Base):
    __tablename__ = "interview_reminders"
    id = Column(UUID(as_uuid=True), primary_key=True)
    interview_id = Column(UUID(as_uuid=True), ForeignKey("hros_interviews.id", ondelete="CASCADE"), nullable=False)
    reminder_type = Column(String(20), nullable=False)
    scheduled_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(20), nullable=False, server_default="pending")
    idempotency_key = Column(String(200), nullable=False, unique=True)

class QueueJob(Base):
    __tablename__ = "background_jobs"
    id = Column(UUID(as_uuid=True), primary_key=True)
    job_type = Column(String(50), nullable=False)
    payload_json = Column(JSON, nullable=False)
    status = Column(String(24), nullable=False, server_default="queued")
    attempt_count = Column(Integer, nullable=False, server_default="0")
    max_attempts = Column(Integer, nullable=False, server_default="4")
    available_at = Column(DateTime(timezone=True), server_default=func.now())
    locked_at = Column(DateTime(timezone=True))
    locked_by = Column(String(120))
    idempotency_key = Column(String(200), unique=True)
    last_error_code = Column(String(80))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now())
