import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  uid: text("uid").unique(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull().default(""),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull().default(""),
  role: text("role").notNull().default("candidate"),
  jobTitle: text("job_title"),
  department: text("department"),
  qualifications: text("qualifications"),
  experienceYears: doublePrecision("experience_years"),
  location: text("location"),
  linkedinUrl: text("linkedin_url"),
  summary: text("summary"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const jobs = pgTable("jobs", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  department: text("department"),
  description: text("description"),
  qualifications: text("qualifications"),
  experienceRequired: text("experience_required"),
  employmentType: text("employment_type"),
  salaryRange: text("salary_range"),
  status: text("status").notNull().default("draft"),
  applicationDeadline: text("application_deadline"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const requirementVersions = pgTable("requirement_versions", {
  id: text("id").primaryKey(),
  vacancyId: text("vacancy_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull().default(1),
  status: text("status").notNull().default("draft"),
  mandatorySkills: jsonb("mandatory_skills").$type<string[]>().notNull().default([]),
  preferredSkills: jsonb("preferred_skills").$type<string[]>().notNull().default([]),
  minExperienceYears: doublePrecision("min_experience_years").notNull().default(0),
  qualifications: jsonb("qualifications").$type<string[]>().notNull().default([]),
  certifications: jsonb("certifications").$type<string[]>().notNull().default([]),
  weights: jsonb("weights").$type<Record<string, number>>().notNull().default({}),
  approvedBy: text("approved_by"),
  approvedAt: text("approved_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const applications = pgTable("applications", {
  id: text("id").primaryKey(),
  jobId: text("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  candidateId: text("candidate_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("submitted"),
  appliedAt: text("applied_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  matchScore: doublePrecision("match_score"),
  matchStale: boolean("match_stale").notNull().default(false),
  requirementVersionId: text("requirement_version_id"),
  algorithmVersion: text("algorithm_version"),
  matchCalculatedAt: text("match_calculated_at"),
  componentScores: jsonb("component_scores").$type<Record<string, unknown>>().notNull().default({}),
  gaps: jsonb("gaps").$type<Record<string, unknown>>().notNull().default({}),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  fieldProvenance: jsonb("field_provenance").$type<Record<string, unknown>>(),
  humanDecision: jsonb("human_decision").$type<Record<string, unknown> | null>(),
});

export const resumes = pgTable("resumes", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  status: text("status").notNull().default("uploaded"),
  sizeBytes: integer("size_bytes").notNull().default(0),
  mimeType: text("mime_type"),
  sha256Hash: text("sha256_hash"),
  parserVersion: text("parser_version"),
  extractionMethod: text("extraction_method"),
  duplicateOf: text("duplicate_of"),
  uploadedAt: text("uploaded_at").notNull(),
  processedAt: text("processed_at"),
  extractedJson: jsonb("extracted_json").$type<Record<string, unknown>>().notNull().default({}),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
});

export const screeningTemplates = pgTable("screening_templates", {
  id: text("id").primaryKey(),
  vacancyId: text("vacancy_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("draft"),
  questions: jsonb("questions").$type<unknown[]>().notNull().default([]),
  rubric: jsonb("rubric").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: text("created_at").notNull(),
});

export const screenings = pgTable("screenings", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id, { onDelete: "cascade" }),
  templateId: text("template_id").notNull(),
  status: text("status").notNull().default("invited"),
  invitedAt: text("invited_at").notNull(),
  submittedAt: text("submitted_at"),
  questions: jsonb("questions").$type<unknown[]>().notNull().default([]),
  answers: jsonb("answers").$type<Record<string, string>>().notNull().default({}),
  evaluation: jsonb("evaluation").$type<Record<string, unknown> | null>(),
  hrOverride: jsonb("hr_override").$type<Record<string, unknown> | null>(),
});

export const interviews = pgTable("interviews", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id, { onDelete: "cascade" }),
  interviewRound: text("interview_round").notNull(),
  scheduledAt: text("scheduled_at").notNull(),
  durationMinutes: integer("duration_minutes").notNull().default(30),
  timezone: text("timezone"),
  interviewMode: text("interview_mode").notNull().default("online"),
  meetingLink: text("meeting_link"),
  location: text("location"),
  candidateMessage: text("candidate_message"),
  interviewStatus: text("interview_status").notNull().default("scheduled"),
  createdAt: text("created_at"),
});

export const interviewReminders = pgTable("interview_reminders", {
  id: text("id").primaryKey(),
  interviewId: text("interview_id")
    .notNull()
    .references(() => interviews.id, { onDelete: "cascade" }),
  applicationId: text("application_id").notNull(),
  reminderType: text("reminder_type").notNull(),
  scheduledFor: text("scheduled_for").notNull(),
  status: text("status").notNull().default("scheduled"),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: text("created_at").notNull(),
});

export const interviewHistory = pgTable("interview_history", {
  id: text("id").primaryKey(),
  interviewId: text("interview_id")
    .notNull()
    .references(() => interviews.id, { onDelete: "cascade" }),
  applicationId: text("application_id").notNull(),
  eventType: text("event_type").notNull(),
  actorName: text("actor_name").notNull(),
  details: text("details").notNull(),
  scheduledAt: text("scheduled_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const interviewFeedback = pgTable("interview_feedback", {
  id: text("id").primaryKey(),
  interviewId: text("interview_id")
    .notNull()
    .references(() => interviews.id, { onDelete: "cascade" }),
  applicationId: text("application_id").notNull(),
  interviewerName: text("interviewer_name").notNull(),
  overallRating: integer("overall_rating").notNull(),
  technicalScore: doublePrecision("technical_score"),
  communicationScore: doublePrecision("communication_score"),
  jobReadinessScore: doublePrecision("job_readiness_score"),
  strengths: text("strengths"),
  concerns: text("concerns"),
  recommendation: text("recommendation").notNull(),
  detailedNotes: text("detailed_notes"),
  submittedAt: text("submitted_at").notNull(),
});

export const interviewSlots = pgTable("interview_slots", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id, { onDelete: "cascade" }),
  interviewRound: text("interview_round").notNull(),
  scheduledAt: text("scheduled_at").notNull(),
  durationMinutes: integer("duration_minutes").notNull().default(30),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  interviewMode: text("interview_mode").notNull().default("online"),
  meetingLink: text("meeting_link"),
  location: text("location"),
  candidateMessage: text("candidate_message"),
  status: text("status").notNull().default("available"),
  bookedInterviewId: text("booked_interview_id"),
  createdAt: text("created_at").notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: text("id").primaryKey(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  applicationId: text("application_id"),
  action: text("action").notNull(),
  actorName: text("actor_name").notNull(),
  actorRole: text("actor_role").notNull(),
  reason: text("reason").notNull(),
  beforeState: jsonb("before_state").$type<Record<string, unknown>>(),
  afterState: jsonb("after_state").$type<Record<string, unknown>>(),
  createdAt: text("created_at").notNull(),
});

export const candidateSkills = pgTable("candidate_skills", {
  id: text("id").primaryKey(),
  candidateId: text("candidate_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  evidence: jsonb("evidence").$type<Array<{ source?: string; excerpt?: string }>>().notNull().default([]),
  verificationStatus: text("verification_status").notNull().default("unverified"),
  verifiedBy: text("verified_by"),
  verifiedAt: text("verified_at"),
  sourceCount: integer("source_count").notNull().default(1),
});

export const hrNotes = pgTable("hr_notes", {
  id: text("id").primaryKey(),
  candidateId: text("candidate_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  afterState: jsonb("after_state").$type<Record<string, unknown>>().notNull().default({}),
  reason: text("reason"),
  createdAt: text("created_at").notNull(),
});

export const faqs = pgTable("faqs", {
  id: text("id").primaryKey(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  category: text("category"),
});

export const supportRequests = pgTable("support_requests", {
  id: text("id").primaryKey(),
  category: text("category").notNull(),
  subject: text("subject").notNull(),
  description: text("description").notNull(),
  priority: text("priority").notNull().default("normal"),
  status: text("status").notNull().default("open"),
  requesterRole: text("requester_role").notNull(),
  requesterId: text("requester_id").notNull(),
  assignedTo: text("assigned_to"),
  resolutionNote: text("resolution_note"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  resolvedAt: text("resolved_at"),
});

export const supportHistory = pgTable("support_history", {
  id: text("id").primaryKey(),
  supportRequestId: text("support_request_id")
    .notNull()
    .references(() => supportRequests.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  oldStatus: text("old_status").notNull(),
  newStatus: text("new_status").notNull(),
  oldAssigneeName: text("old_assignee_name"),
  newAssigneeName: text("new_assignee_name"),
  changedByName: text("changed_by_name").notNull(),
  changedByRole: text("changed_by_role"),
  resolutionNoteChanged: boolean("resolution_note_changed").notNull().default(false),
  changedAt: text("changed_at").notNull(),
});

export const notifications = pgTable("notifications", {
  id: text("id").primaryKey(),
  supportRequestId: text("support_request_id").notNull(),
  notificationType: text("notification_type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const conversations = pgTable("conversations", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: text("title"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  lastMessageAt: text("last_message_at"),
  isPinned: boolean("is_pinned").notNull().default(false),
  archivedAt: text("archived_at"),
  messages: jsonb("messages")
    .$type<Array<{ id: string; role: "user" | "assistant"; content: string; created_at: string }>>()
    .notNull()
    .default([]),
});

export const resetTokens = pgTable("reset_tokens", {
  token: text("token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  applications: many(applications),
  skills: many(candidateSkills),
  hrNotes: many(hrNotes),
  conversations: many(conversations),
}));

export const jobsRelations = relations(jobs, ({ many }) => ({
  requirementVersions: many(requirementVersions),
  applications: many(applications),
  screeningTemplates: many(screeningTemplates),
}));

export const applicationsRelations = relations(applications, ({ one, many }) => ({
  job: one(jobs, { fields: [applications.jobId], references: [jobs.id] }),
  candidate: one(users, { fields: [applications.candidateId], references: [users.id] }),
  resumes: many(resumes),
  screenings: many(screenings),
  interviews: many(interviews),
  interviewSlots: many(interviewSlots),
}));

export const interviewsRelations = relations(interviews, ({ one, many }) => ({
  application: one(applications, {
    fields: [interviews.applicationId],
    references: [applications.id],
  }),
  reminders: many(interviewReminders),
  history: many(interviewHistory),
  feedback: many(interviewFeedback),
}));
