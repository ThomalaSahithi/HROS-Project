import crypto from "crypto";
import { eq } from "drizzle-orm";
import { db } from "./index.ts";
import {
  applications,
  auditLogs,
  candidateSkills,
  conversations,
  faqs,
  hrNotes,
  interviewFeedback,
  interviewHistory,
  interviewReminders,
  interviews,
  interviewSlots,
  jobs,
  notifications,
  requirementVersions,
  resetTokens,
  resumes,
  screenings,
  screeningTemplates,
  supportHistory,
  supportRequests,
  users,
} from "./schema.ts";

export interface PgStoreSnapshot {
  users: Array<{
    id: string;
    uid?: string | null;
    email: string;
    password: string;
    fullName: string;
    phone: string;
    role: "candidate" | "hr_manager" | "recruiter" | "admin";
    jobTitle?: string;
    department?: string;
    qualifications?: string;
    experienceYears?: number | null;
    location?: string;
    linkedinUrl?: string;
    summary?: string;
    createdAt: string;
  }>;
  jobs: Array<{
    id: string;
    title: string;
    department: string | null;
    description: string | null;
    qualifications: string | null;
    experience_required: string | null;
    employment_type: string | null;
    salary_range: string | null;
    status: "draft" | "published" | "closed";
    application_deadline: string | null;
    created_at: string;
  }>;
  requirementVersions: Array<{
    id: string;
    vacancy_id: string;
    version_number: number;
    status: "draft" | "approved" | "archived";
    mandatory_skills: string[];
    preferred_skills: string[];
    min_experience_years: number;
    qualifications: string[];
    certifications: string[];
    weights: {
      mandatory_skills: number;
      preferred_skills: number;
      experience: number;
      qualifications: number;
      certifications: number;
    };
    approved_by: string | null;
    approved_at: string | null;
    created_at: string;
    updated_at: string;
  }>;
  applications: Array<{
    id: string;
    job_id: string;
    candidate_id: string;
    status: string;
    applied_at: string;
    updated_at: string;
    match_score: number | null;
    match_stale?: boolean;
    requirement_version_id?: string | null;
    algorithm_version?: string | null;
    match_calculated_at?: string | null;
    component_scores: Record<string, unknown>;
    gaps: Record<string, unknown>;
    warnings: string[];
    field_provenance?: Record<string, unknown>;
    human_decision?: {
      decision: string;
      reason: string;
      decided_at: string;
      decided_by: string;
    };
  }>;
  resumes: Array<{
    id: string;
    application_id: string;
    filename: string;
    status: "uploaded" | "processing" | "parsed" | "failed";
    size_bytes: number;
    mime_type?: string;
    sha256_hash?: string;
    parser_version?: string;
    extraction_method?: string;
    duplicate_of?: string | null;
    uploaded_at: string;
    processed_at: string | null;
    extracted_json: Record<string, unknown>;
    warnings: string[];
  }>;
  templates: Array<{
    id: string;
    vacancy_id: string;
    status: "draft" | "published";
    questions: unknown[];
    rubric: Record<string, unknown>;
    created_at: string;
  }>;
  screenings: Array<{
    id: string;
    application_id: string;
    template_id: string;
    status:
      | "invited"
      | "in_progress"
      | "incomplete"
      | "submitted"
      | "completed"
      | "needs_hr_review";
    invited_at: string;
    submitted_at: string | null;
    questions: unknown[];
    answers: Record<string, string>;
    evaluation: Record<string, unknown> | null;
    hr_override?: Record<string, unknown> | null;
  }>;
  interviews: Array<{
    id: string;
    application_id: string;
    interview_round: string;
    scheduled_at: string;
    duration_minutes: number;
    timezone?: string;
    interview_mode: "online" | "onsite" | "phone";
    meeting_link: string | null;
    location: string | null;
    candidate_message: string | null;
    interview_status: "scheduled" | "completed" | "cancelled" | "no_show";
    created_at?: string;
  }>;
  interviewReminders: Array<{
    id: string;
    interview_id: string;
    application_id: string;
    reminder_type: "24h_before" | "1h_before";
    scheduled_for: string;
    status: "scheduled" | "sent" | "cancelled";
    idempotency_key: string;
    created_at: string;
  }>;
  interviewHistory: Array<{
    id: string;
    interview_id: string;
    application_id: string;
    event_type: "booked" | "rescheduled" | "cancelled" | "completed" | "no_show";
    actor_name: string;
    details: string;
    scheduled_at: string;
    created_at: string;
  }>;
  interviewFeedback: Array<{
    id: string;
    interview_id: string;
    application_id: string;
    interviewer_name: string;
    overall_rating: number;
    technical_score: number | null;
    communication_score: number | null;
    job_readiness_score: number | null;
    strengths: string | null;
    concerns: string | null;
    recommendation: string;
    detailed_notes: string | null;
    submitted_at: string;
  }>;
  interviewSlots: Array<{
    id: string;
    application_id: string;
    interview_round: string;
    scheduled_at: string;
    duration_minutes: number;
    timezone: string;
    interview_mode: "online" | "onsite" | "phone";
    meeting_link: string | null;
    location: string | null;
    candidate_message: string | null;
    status: "available" | "booked" | "expired";
    booked_interview_id: string | null;
    created_at: string;
  }>;
  auditLogs: Array<{
    id: string;
    entity_type:
      | "application"
      | "profile"
      | "screening"
      | "interview"
      | "vacancy_requirements"
      | "ranking";
    entity_id: string;
    application_id?: string;
    action: string;
    actor_name: string;
    actor_role: string;
    reason: string;
    before_state?: Record<string, unknown>;
    after_state?: Record<string, unknown>;
    created_at: string;
  }>;
  skillsByCandidate: Record<
    string,
    Array<{
      display_name: string;
      evidence: Array<{ source?: string; excerpt?: string }>;
      verification_status: "unverified" | "verified" | "rejected";
      verified_by: string | null;
      verified_at: string | null;
      source_count: number;
    }>
  >;
  hrNotes: Array<{
    id: string;
    candidate_id: string;
    action: string;
    after_state: Record<string, unknown>;
    reason: string | null;
    created_at: string;
  }>;
  faqs: Array<{
    id: string;
    question: string;
    answer: string;
    category: string | null;
  }>;
  supportRequests: Array<{
    id: string;
    category: string;
    subject: string;
    description: string;
    priority: "low" | "normal" | "high" | "urgent";
    status: "open" | "in_progress" | "waiting_for_information" | "resolved" | "closed";
    requester_role: string;
    requester_id: string;
    assigned_to: string | null;
    resolution_note: string | null;
    created_at: string;
    updated_at: string;
    resolved_at: string | null;
  }>;
  supportHistory: Record<
    string,
    Array<{
      action:
        | "status_updated"
        | "assignment_updated"
        | "status_and_assignment_updated"
        | "resolution_note_updated";
      old_status: string;
      new_status: string;
      old_assignee_name: string | null;
      new_assignee_name: string | null;
      changed_by_name: string;
      changed_by_role: string | null;
      resolution_note_changed: boolean;
      changed_at: string;
    }>
  >;
  notifications: Array<{
    id: string;
    support_request_id: string;
    notification_type: string;
    title: string;
    message: string;
    is_read: boolean;
    created_at: string;
  }>;
  conversations: Array<{
    id: string;
    user_id: string;
    title: string | null;
    created_at: string;
    updated_at: string;
    last_message_at: string | null;
    is_pinned: boolean;
    archived_at: string | null;
    messages: Array<{
      id: string;
      role: "user" | "assistant";
      content: string;
      created_at: string;
    }>;
  }>;
  resetTokens: Record<string, string>;
}

export function hashPassword(password: string): string {
  if (!password) return "";
  if (password.startsWith("scrypt$")) return password;
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !password) return false;
  if (storedHash.startsWith("scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 3) return false;
    const [, salt, hex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hex, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  }
  const a = Buffer.from(password, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const DEFAULT_WEIGHTS = {
  mandatory_skills: 35,
  preferred_skills: 15,
  experience: 20,
  qualifications: 20,
  certifications: 10,
};

function isTransientPgError(error: unknown): boolean {
  const err = error as { code?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  const code = err?.code || err?.cause?.code || "";
  const msg = `${err?.message || ""} ${err?.cause?.message || ""}`.toLowerCase();
  if (["57P03", "57P01", "08001", "08006", "08003", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE"].includes(code)) {
    return true;
  }
  return (
    msg.includes("starting up") ||
    msg.includes("connection terminated") ||
    msg.includes("timeout exceeded when trying to connect") ||
    msg.includes("econnreset") ||
    msg.includes("econnrefused") ||
    msg.includes("etimedout")
  );
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (attempt < maxRetries && isTransientPgError(error)) {
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
        continue;
      }
      throw error;
    }
  }
}

export async function findUserByEmail(
  email: string
): Promise<PgStoreSnapshot["users"][number] | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await withTransientRetry(() =>
    db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1)
  );
  const u = rows[0];
  if (!u) return null;
  return {
    id: u.id,
    uid: u.uid ?? null,
    email: u.email,
    password: u.passwordHash,
    fullName: u.fullName,
    phone: u.phone,
    role: (u.role as "candidate" | "hr_manager" | "recruiter" | "admin") || "candidate",
    jobTitle: u.jobTitle ?? undefined,
    department: u.department ?? undefined,
    qualifications: u.qualifications ?? undefined,
    experienceYears: u.experienceYears ?? null,
    location: u.location ?? undefined,
    linkedinUrl: u.linkedinUrl ?? undefined,
    summary: u.summary ?? undefined,
    createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
  };
}

export async function insertUserRecord(
  user: PgStoreSnapshot["users"][number]
): Promise<PgStoreSnapshot["users"][number]> {
  const normalizedEmail = user.email.trim().toLowerCase();
  const [inserted] = await withTransientRetry(() =>
    db
      .insert(users)
      .values({
        id: user.id,
        uid: user.uid ?? null,
        email: normalizedEmail,
        passwordHash: hashPassword(user.password),
        fullName: user.fullName,
        phone: user.phone ?? "",
        role: user.role,
        jobTitle: user.jobTitle ?? null,
        department: user.department ?? null,
        qualifications: user.qualifications ?? null,
        experienceYears: user.experienceYears ?? null,
        location: user.location ?? null,
        linkedinUrl: user.linkedinUrl ?? null,
        summary: user.summary ?? null,
        createdAt: user.createdAt ? new Date(user.createdAt) : new Date(),
      })
      .returning()
  );
  return {
    id: inserted.id,
    uid: inserted.uid ?? null,
    email: inserted.email,
    password: inserted.passwordHash,
    fullName: inserted.fullName,
    phone: inserted.phone,
    role: (inserted.role as "candidate" | "hr_manager" | "recruiter" | "admin") || "candidate",
    jobTitle: inserted.jobTitle ?? undefined,
    department: inserted.department ?? undefined,
    qualifications: inserted.qualifications ?? undefined,
    experienceYears: inserted.experienceYears ?? null,
    location: inserted.location ?? undefined,
    linkedinUrl: inserted.linkedinUrl ?? undefined,
    summary: inserted.summary ?? undefined,
    createdAt:
      inserted.createdAt instanceof Date
        ? inserted.createdAt.toISOString()
        : String(inserted.createdAt),
  };
}

export async function loadStoreFromPostgres(): Promise<PgStoreSnapshot> {
  try {
    const {
      userRows,
      jobRows,
      reqRows,
      appRows,
      resumeRows,
      templateRows,
      screeningRows,
      interviewRows,
      reminderRows,
      historyRows,
      feedbackRows,
      slotRows,
      auditRows,
      skillRows,
      noteRows,
      faqRows,
      supportRows,
      supportHistRows,
      notifRows,
      convRows,
      resetRows,
    } = await withTransientRetry(() =>
      db.transaction(async (tx) => {
        const userRows = await tx.select().from(users);
        const jobRows = await tx.select().from(jobs);
        const reqRows = await tx.select().from(requirementVersions);
        const appRows = await tx.select().from(applications);
        const resumeRows = await tx.select().from(resumes);
        const templateRows = await tx.select().from(screeningTemplates);
        const screeningRows = await tx.select().from(screenings);
        const interviewRows = await tx.select().from(interviews);
        const reminderRows = await tx.select().from(interviewReminders);
        const historyRows = await tx.select().from(interviewHistory);
        const feedbackRows = await tx.select().from(interviewFeedback);
        const slotRows = await tx.select().from(interviewSlots);
        const auditRows = await tx.select().from(auditLogs);
        const skillRows = await tx.select().from(candidateSkills);
        const noteRows = await tx.select().from(hrNotes);
        const faqRows = await tx.select().from(faqs);
        const supportRows = await tx.select().from(supportRequests);
        const supportHistRows = await tx.select().from(supportHistory);
        const notifRows = await tx.select().from(notifications);
        const convRows = await tx.select().from(conversations);
        const resetRows = await tx.select().from(resetTokens);
        return {
          userRows,
          jobRows,
          reqRows,
          appRows,
          resumeRows,
          templateRows,
          screeningRows,
          interviewRows,
          reminderRows,
          historyRows,
          feedbackRows,
          slotRows,
          auditRows,
          skillRows,
          noteRows,
          faqRows,
          supportRows,
          supportHistRows,
          notifRows,
          convRows,
          resetRows,
        };
      })
    );

    const skillsByCandidate: PgStoreSnapshot["skillsByCandidate"] = {};
    for (const u of userRows) {
      if (u.role === "candidate") skillsByCandidate[u.id] = [];
    }
    for (const s of skillRows) {
      if (!skillsByCandidate[s.candidateId]) skillsByCandidate[s.candidateId] = [];
      skillsByCandidate[s.candidateId].push({
        display_name: s.displayName,
        evidence: Array.isArray(s.evidence) ? s.evidence : [],
        verification_status: (s.verificationStatus as "unverified" | "verified" | "rejected") || "unverified",
        verified_by: s.verifiedBy ?? null,
        verified_at: s.verifiedAt ?? null,
        source_count: s.sourceCount ?? 1,
      });
    }

    const supportHistoryMap: PgStoreSnapshot["supportHistory"] = {};
    for (const h of supportHistRows) {
      if (!supportHistoryMap[h.supportRequestId]) supportHistoryMap[h.supportRequestId] = [];
      supportHistoryMap[h.supportRequestId].push({
        action: h.action as
          | "status_updated"
          | "assignment_updated"
          | "status_and_assignment_updated"
          | "resolution_note_updated",
        old_status: h.oldStatus,
        new_status: h.newStatus,
        old_assignee_name: h.oldAssigneeName ?? null,
        new_assignee_name: h.newAssigneeName ?? null,
        changed_by_name: h.changedByName,
        changed_by_role: h.changedByRole ?? null,
        resolution_note_changed: h.resolutionNoteChanged,
        changed_at: h.changedAt,
      });
    }

    const resetMap: Record<string, string> = {};
    for (const r of resetRows) {
      resetMap[r.token] = r.userId;
    }

    return {
      users: userRows.map((u) => ({
        id: u.id,
        uid: u.uid ?? null,
        email: u.email,
        password: u.passwordHash,
        fullName: u.fullName,
        phone: u.phone,
        role: (u.role as "candidate" | "hr_manager" | "recruiter" | "admin") || "candidate",
        jobTitle: u.jobTitle ?? undefined,
        department: u.department ?? undefined,
        qualifications: u.qualifications ?? undefined,
        experienceYears: u.experienceYears ?? null,
        location: u.location ?? undefined,
        linkedinUrl: u.linkedinUrl ?? undefined,
        summary: u.summary ?? undefined,
        createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
      })),
      jobs: jobRows.map((j) => ({
        id: j.id,
        title: j.title,
        department: j.department ?? null,
        description: j.description ?? null,
        qualifications: j.qualifications ?? null,
        experience_required: j.experienceRequired ?? null,
        employment_type: j.employmentType ?? null,
        salary_range: j.salaryRange ?? null,
        status: (j.status as "draft" | "published" | "closed") || "draft",
        application_deadline: j.applicationDeadline ?? null,
        created_at: j.createdAt instanceof Date ? j.createdAt.toISOString() : String(j.createdAt),
      })),
      requirementVersions: reqRows.map((r) => ({
        id: r.id,
        vacancy_id: r.vacancyId,
        version_number: r.versionNumber,
        status: (r.status as "draft" | "approved" | "archived") || "draft",
        mandatory_skills: Array.isArray(r.mandatorySkills) ? r.mandatorySkills : [],
        preferred_skills: Array.isArray(r.preferredSkills) ? r.preferredSkills : [],
        min_experience_years: r.minExperienceYears ?? 0,
        qualifications: Array.isArray(r.qualifications) ? r.qualifications : [],
        certifications: Array.isArray(r.certifications) ? r.certifications : [],
        weights: {
          ...DEFAULT_WEIGHTS,
          ...(r.weights && typeof r.weights === "object" ? r.weights : {}),
        },
        approved_by: r.approvedBy ?? null,
        approved_at: r.approvedAt ?? null,
        created_at: r.createdAt,
        updated_at: r.updatedAt,
      })),
      applications: appRows.map((a) => ({
        id: a.id,
        job_id: a.jobId,
        candidate_id: a.candidateId,
        status: a.status,
        applied_at: a.appliedAt,
        updated_at: a.updatedAt,
        match_score: a.matchScore ?? null,
        match_stale: a.matchStale,
        requirement_version_id: a.requirementVersionId ?? null,
        algorithm_version: a.algorithmVersion ?? null,
        match_calculated_at: a.matchCalculatedAt ?? null,
        component_scores: a.componentScores ?? {},
        gaps: a.gaps ?? {},
        warnings: Array.isArray(a.warnings) ? a.warnings : [],
        field_provenance: a.fieldProvenance ?? undefined,
        human_decision:
          (a.humanDecision as
            | { decision: string; reason: string; decided_at: string; decided_by: string }
            | undefined) ?? undefined,
      })),
      resumes: resumeRows.map((r) => ({
        id: r.id,
        application_id: r.applicationId,
        filename: r.filename,
        status: (r.status as "uploaded" | "processing" | "parsed" | "failed") || "uploaded",
        size_bytes: r.sizeBytes,
        mime_type: r.mimeType ?? undefined,
        sha256_hash: r.sha256Hash ?? undefined,
        parser_version: r.parserVersion ?? undefined,
        extraction_method: r.extractionMethod ?? undefined,
        duplicate_of: r.duplicateOf ?? null,
        uploaded_at: r.uploadedAt,
        processed_at: r.processedAt ?? null,
        extracted_json: r.extractedJson ?? {},
        warnings: Array.isArray(r.warnings) ? r.warnings : [],
      })),
      templates: templateRows.map((t) => ({
        id: t.id,
        vacancy_id: t.vacancyId,
        status: (t.status as "draft" | "published") || "draft",
        questions: Array.isArray(t.questions) ? t.questions : [],
        rubric: t.rubric ?? {},
        created_at: t.createdAt,
      })),
      screenings: screeningRows.map((s) => ({
        id: s.id,
        application_id: s.applicationId,
        template_id: s.templateId,
        status:
          (s.status as
            | "invited"
            | "in_progress"
            | "incomplete"
            | "submitted"
            | "completed"
            | "needs_hr_review") || "invited",
        invited_at: s.invitedAt,
        submitted_at: s.submittedAt ?? null,
        questions: Array.isArray(s.questions) ? s.questions : [],
        answers: s.answers ?? {},
        evaluation: s.evaluation ?? null,
        hr_override: s.hrOverride ?? null,
      })),
      interviews: interviewRows.map((i) => ({
        id: i.id,
        application_id: i.applicationId,
        interview_round: i.interviewRound,
        scheduled_at: i.scheduledAt,
        duration_minutes: i.durationMinutes,
        timezone: i.timezone ?? undefined,
        interview_mode: (i.interviewMode as "online" | "onsite" | "phone") || "online",
        meeting_link: i.meetingLink ?? null,
        location: i.location ?? null,
        candidate_message: i.candidateMessage ?? null,
        interview_status:
          (i.interviewStatus as "scheduled" | "completed" | "cancelled" | "no_show") ||
          "scheduled",
        created_at: i.createdAt ?? undefined,
      })),
      interviewReminders: reminderRows.map((r) => ({
        id: r.id,
        interview_id: r.interviewId,
        application_id: r.applicationId,
        reminder_type: (r.reminderType as "24h_before" | "1h_before") || "24h_before",
        scheduled_for: r.scheduledFor,
        status: (r.status as "scheduled" | "sent" | "cancelled") || "scheduled",
        idempotency_key: r.idempotencyKey,
        created_at: r.createdAt,
      })),
      interviewHistory: historyRows.map((h) => ({
        id: h.id,
        interview_id: h.interviewId,
        application_id: h.applicationId,
        event_type:
          (h.eventType as "booked" | "rescheduled" | "cancelled" | "completed" | "no_show") ||
          "booked",
        actor_name: h.actorName,
        details: h.details,
        scheduled_at: h.scheduledAt,
        created_at: h.createdAt,
      })),
      interviewFeedback: feedbackRows.map((f) => ({
        id: f.id,
        interview_id: f.interviewId,
        application_id: f.applicationId,
        interviewer_name: f.interviewerName,
        overall_rating: f.overallRating,
        technical_score: f.technicalScore ?? null,
        communication_score: f.communicationScore ?? null,
        job_readiness_score: f.jobReadinessScore ?? null,
        strengths: f.strengths ?? null,
        concerns: f.concerns ?? null,
        recommendation: f.recommendation,
        detailed_notes: f.detailedNotes ?? null,
        submitted_at: f.submittedAt,
      })),
      interviewSlots: slotRows.map((s) => ({
        id: s.id,
        application_id: s.applicationId,
        interview_round: s.interviewRound,
        scheduled_at: s.scheduledAt,
        duration_minutes: s.durationMinutes,
        timezone: s.timezone,
        interview_mode: (s.interviewMode as "online" | "onsite" | "phone") || "online",
        meeting_link: s.meetingLink ?? null,
        location: s.location ?? null,
        candidate_message: s.candidateMessage ?? null,
        status: (s.status as "available" | "booked" | "expired") || "available",
        booked_interview_id: s.bookedInterviewId ?? null,
        created_at: s.createdAt,
      })),
      auditLogs: auditRows.map((a) => ({
        id: a.id,
        entity_type: a.entityType as
          | "application"
          | "profile"
          | "screening"
          | "interview"
          | "vacancy_requirements"
          | "ranking",
        entity_id: a.entityId,
        application_id: a.applicationId ?? undefined,
        action: a.action,
        actor_name: a.actorName,
        actor_role: a.actorRole,
        reason: a.reason,
        before_state: a.beforeState ?? undefined,
        after_state: a.afterState ?? undefined,
        created_at: a.createdAt,
      })),
      skillsByCandidate,
      hrNotes: noteRows.map((n) => ({
        id: n.id,
        candidate_id: n.candidateId,
        action: n.action,
        after_state: n.afterState ?? {},
        reason: n.reason ?? null,
        created_at: n.createdAt,
      })),
      faqs: faqRows.map((f) => ({
        id: f.id,
        question: f.question,
        answer: f.answer,
        category: f.category ?? null,
      })),
      supportRequests: supportRows.map((s) => ({
        id: s.id,
        category: s.category,
        subject: s.subject,
        description: s.description,
        priority: (s.priority as "low" | "normal" | "high" | "urgent") || "normal",
        status:
          (s.status as "open" | "in_progress" | "waiting_for_information" | "resolved" | "closed") ||
          "open",
        requester_role: s.requesterRole,
        requester_id: s.requesterId,
        assigned_to: s.assignedTo ?? null,
        resolution_note: s.resolutionNote ?? null,
        created_at: s.createdAt,
        updated_at: s.updatedAt,
        resolved_at: s.resolvedAt ?? null,
      })),
      supportHistory: supportHistoryMap,
      notifications: notifRows.map((n) => ({
        id: n.id,
        support_request_id: n.supportRequestId,
        notification_type: n.notificationType,
        title: n.title,
        message: n.message,
        is_read: n.isRead,
        created_at: n.createdAt,
      })),
      conversations: convRows.map((c) => ({
        id: c.id,
        user_id: c.userId,
        title: c.title ?? null,
        created_at: c.createdAt,
        updated_at: c.updatedAt,
        last_message_at: c.lastMessageAt ?? null,
        is_pinned: c.isPinned,
        archived_at: c.archivedAt ?? null,
        messages: Array.isArray(c.messages) ? c.messages : [],
      })),
      resetTokens: resetMap,
    };
  } catch (error) {
    console.error("PostgreSQL loadStoreFromPostgres failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function saveStoreToPostgres(store: PgStoreSnapshot): Promise<void> {
  try {
    await withTransientRetry(() =>
      db.transaction(async (tx) => {
      // Clear child tables first (respecting foreign key order)
      await tx.delete(interviewFeedback);
      await tx.delete(interviewHistory);
      await tx.delete(interviewReminders);
      await tx.delete(interviewSlots);
      await tx.delete(interviews);
      await tx.delete(screenings);
      await tx.delete(screeningTemplates);
      await tx.delete(resumes);
      await tx.delete(applications);
      await tx.delete(requirementVersions);
      await tx.delete(supportHistory);
      await tx.delete(supportRequests);
      await tx.delete(notifications);
      await tx.delete(auditLogs);
      await tx.delete(candidateSkills);
      await tx.delete(hrNotes);
      await tx.delete(conversations);
      await tx.delete(resetTokens);
      await tx.delete(faqs);
      await tx.delete(jobs);
      await tx.delete(users);

      if (store.users.length > 0) {
        await tx.insert(users).values(
          store.users.map((u) => ({
            id: u.id,
            uid: u.uid ?? null,
            email: u.email.trim().toLowerCase(),
            passwordHash: hashPassword(u.password),
            fullName: u.fullName,
            phone: u.phone ?? "",
            role: u.role,
            jobTitle: u.jobTitle ?? null,
            department: u.department ?? null,
            qualifications: u.qualifications ?? null,
            experienceYears: u.experienceYears ?? null,
            location: u.location ?? null,
            linkedinUrl: u.linkedinUrl ?? null,
            summary: u.summary ?? null,
            createdAt: u.createdAt ? new Date(u.createdAt) : new Date(),
          }))
        );
      }

      if (store.jobs.length > 0) {
        await tx.insert(jobs).values(
          store.jobs.map((j) => ({
            id: j.id,
            title: j.title,
            department: j.department ?? null,
            description: j.description ?? null,
            qualifications: j.qualifications ?? null,
            experienceRequired: j.experience_required ?? null,
            employmentType: j.employment_type ?? null,
            salaryRange: j.salary_range ?? null,
            status: j.status,
            applicationDeadline: j.application_deadline ?? null,
            createdAt: j.created_at ? new Date(j.created_at) : new Date(),
          }))
        );
      }

      if (store.requirementVersions.length > 0) {
        await tx.insert(requirementVersions).values(
          store.requirementVersions.map((r) => ({
            id: r.id,
            vacancyId: r.vacancy_id,
            versionNumber: r.version_number,
            status: r.status,
            mandatorySkills: r.mandatory_skills,
            preferredSkills: r.preferred_skills,
            minExperienceYears: r.min_experience_years,
            qualifications: r.qualifications,
            certifications: r.certifications,
            weights: r.weights,
            approvedBy: r.approved_by ?? null,
            approvedAt: r.approved_at ?? null,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          }))
        );
      }

      if (store.applications.length > 0) {
        await tx.insert(applications).values(
          store.applications.map((a) => ({
            id: a.id,
            jobId: a.job_id,
            candidateId: a.candidate_id,
            status: a.status,
            appliedAt: a.applied_at,
            updatedAt: a.updated_at,
            matchScore: a.match_score ?? null,
            matchStale: Boolean(a.match_stale),
            requirementVersionId: a.requirement_version_id ?? null,
            algorithmVersion: a.algorithm_version ?? null,
            matchCalculatedAt: a.match_calculated_at ?? null,
            componentScores: a.component_scores ?? {},
            gaps: a.gaps ?? {},
            warnings: a.warnings ?? [],
            fieldProvenance: a.field_provenance ?? null,
            humanDecision: (a.human_decision as Record<string, unknown> | undefined) ?? null,
          }))
        );
      }

      if (store.resumes.length > 0) {
        await tx.insert(resumes).values(
          store.resumes.map((r) => ({
            id: r.id,
            applicationId: r.application_id,
            filename: r.filename,
            status: r.status,
            sizeBytes: r.size_bytes ?? 0,
            mimeType: r.mime_type ?? null,
            sha256Hash: r.sha256_hash ?? null,
            parserVersion: r.parser_version ?? null,
            extractionMethod: r.extraction_method ?? null,
            duplicateOf: r.duplicate_of ?? null,
            uploadedAt: r.uploaded_at,
            processedAt: r.processed_at ?? null,
            extractedJson: r.extracted_json ?? {},
            warnings: r.warnings ?? [],
          }))
        );
      }

      if (store.templates.length > 0) {
        await tx.insert(screeningTemplates).values(
          store.templates.map((t) => ({
            id: t.id,
            vacancyId: t.vacancy_id,
            status: t.status,
            questions: t.questions ?? [],
            rubric: t.rubric ?? {},
            createdAt: t.created_at,
          }))
        );
      }

      if (store.screenings.length > 0) {
        await tx.insert(screenings).values(
          store.screenings.map((s) => ({
            id: s.id,
            applicationId: s.application_id,
            templateId: s.template_id,
            status: s.status,
            invitedAt: s.invited_at,
            submittedAt: s.submitted_at ?? null,
            questions: s.questions ?? [],
            answers: s.answers ?? {},
            evaluation: s.evaluation ?? null,
            hrOverride: s.hr_override ?? null,
          }))
        );
      }

      if (store.interviews.length > 0) {
        await tx.insert(interviews).values(
          store.interviews.map((i) => ({
            id: i.id,
            applicationId: i.application_id,
            interviewRound: i.interview_round,
            scheduledAt: i.scheduled_at,
            durationMinutes: i.duration_minutes,
            timezone: i.timezone ?? null,
            interviewMode: i.interview_mode,
            meetingLink: i.meeting_link ?? null,
            location: i.location ?? null,
            candidateMessage: i.candidate_message ?? null,
            interviewStatus: i.interview_status,
            createdAt: i.created_at ?? null,
          }))
        );
      }

      if (store.interviewReminders.length > 0) {
        await tx.insert(interviewReminders).values(
          store.interviewReminders.map((r) => ({
            id: r.id,
            interviewId: r.interview_id,
            applicationId: r.application_id,
            reminderType: r.reminder_type,
            scheduledFor: r.scheduled_for,
            status: r.status,
            idempotencyKey: r.idempotency_key,
            createdAt: r.created_at,
          }))
        );
      }

      if (store.interviewHistory.length > 0) {
        await tx.insert(interviewHistory).values(
          store.interviewHistory.map((h) => ({
            id: h.id,
            interviewId: h.interview_id,
            applicationId: h.application_id,
            eventType: h.event_type,
            actorName: h.actor_name,
            details: h.details,
            scheduledAt: h.scheduled_at,
            createdAt: h.created_at,
          }))
        );
      }

      if (store.interviewFeedback.length > 0) {
        await tx.insert(interviewFeedback).values(
          store.interviewFeedback.map((f) => ({
            id: f.id,
            interviewId: f.interview_id,
            applicationId: f.application_id,
            interviewerName: f.interviewer_name,
            overallRating: f.overall_rating,
            technicalScore: f.technical_score ?? null,
            communicationScore: f.communication_score ?? null,
            jobReadinessScore: f.job_readiness_score ?? null,
            strengths: f.strengths ?? null,
            concerns: f.concerns ?? null,
            recommendation: f.recommendation,
            detailedNotes: f.detailed_notes ?? null,
            submittedAt: f.submitted_at,
          }))
        );
      }

      if (store.interviewSlots.length > 0) {
        await tx.insert(interviewSlots).values(
          store.interviewSlots.map((s) => ({
            id: s.id,
            applicationId: s.application_id,
            interviewRound: s.interview_round,
            scheduledAt: s.scheduled_at,
            durationMinutes: s.duration_minutes,
            timezone: s.timezone,
            interviewMode: s.interview_mode,
            meetingLink: s.meeting_link ?? null,
            location: s.location ?? null,
            candidateMessage: s.candidate_message ?? null,
            status: s.status,
            bookedInterviewId: s.booked_interview_id ?? null,
            createdAt: s.created_at,
          }))
        );
      }

      if (store.auditLogs.length > 0) {
        await tx.insert(auditLogs).values(
          store.auditLogs.map((a) => ({
            id: a.id,
            entityType: a.entity_type,
            entityId: a.entity_id,
            applicationId: a.application_id ?? null,
            action: a.action,
            actorName: a.actor_name,
            actorRole: a.actor_role,
            reason: a.reason,
            beforeState: a.before_state ?? null,
            afterState: a.after_state ?? null,
            createdAt: a.created_at,
          }))
        );
      }

      const skillEntries: Array<typeof candidateSkills.$inferInsert> = [];
      for (const [candidateId, list] of Object.entries(store.skillsByCandidate)) {
        for (const item of list) {
          skillEntries.push({
            id: crypto.randomUUID(),
            candidateId,
            displayName: item.display_name,
            evidence: item.evidence ?? [],
            verificationStatus: item.verification_status,
            verifiedBy: item.verified_by ?? null,
            verifiedAt: item.verified_at ?? null,
            sourceCount: item.source_count ?? 1,
          });
        }
      }
      if (skillEntries.length > 0) {
        await tx.insert(candidateSkills).values(skillEntries);
      }

      if (store.hrNotes.length > 0) {
        await tx.insert(hrNotes).values(
          store.hrNotes.map((n) => ({
            id: n.id,
            candidateId: n.candidate_id,
            action: n.action,
            afterState: n.after_state ?? {},
            reason: n.reason ?? null,
            createdAt: n.created_at,
          }))
        );
      }

      if (store.faqs.length > 0) {
        await tx.insert(faqs).values(
          store.faqs.map((f) => ({
            id: f.id,
            question: f.question,
            answer: f.answer,
            category: f.category ?? null,
          }))
        );
      }

      if (store.supportRequests.length > 0) {
        await tx.insert(supportRequests).values(
          store.supportRequests.map((s) => ({
            id: s.id,
            category: s.category,
            subject: s.subject,
            description: s.description,
            priority: s.priority,
            status: s.status,
            requesterRole: s.requester_role,
            requesterId: s.requester_id,
            assignedTo: s.assigned_to ?? null,
            resolutionNote: s.resolution_note ?? null,
            createdAt: s.created_at,
            updatedAt: s.updated_at,
            resolvedAt: s.resolved_at ?? null,
          }))
        );
      }

      const supportHistEntries: Array<typeof supportHistory.$inferInsert> = [];
      for (const [reqId, list] of Object.entries(store.supportHistory)) {
        for (const h of list) {
          supportHistEntries.push({
            id: crypto.randomUUID(),
            supportRequestId: reqId,
            action: h.action,
            oldStatus: h.old_status,
            newStatus: h.new_status,
            oldAssigneeName: h.old_assignee_name ?? null,
            newAssigneeName: h.new_assignee_name ?? null,
            changedByName: h.changed_by_name,
            changedByRole: h.changed_by_role ?? null,
            resolutionNoteChanged: Boolean(h.resolution_note_changed),
            changedAt: h.changed_at,
          });
        }
      }
      if (supportHistEntries.length > 0) {
        await tx.insert(supportHistory).values(supportHistEntries);
      }

      if (store.notifications.length > 0) {
        await tx.insert(notifications).values(
          store.notifications.map((n) => ({
            id: n.id,
            supportRequestId: n.support_request_id,
            notificationType: n.notification_type,
            title: n.title,
            message: n.message,
            isRead: Boolean(n.is_read),
            createdAt: n.created_at,
          }))
        );
      }

      if (store.conversations.length > 0) {
        await tx.insert(conversations).values(
          store.conversations.map((c) => ({
            id: c.id,
            userId: c.user_id,
            title: c.title ?? null,
            createdAt: c.created_at,
            updatedAt: c.updated_at,
            lastMessageAt: c.last_message_at ?? null,
            isPinned: Boolean(c.is_pinned),
            archivedAt: c.archived_at ?? null,
            messages: c.messages ?? [],
          }))
        );
      }

      const tokenEntries = Object.entries(store.resetTokens).map(([token, userId]) => ({
        token,
        userId,
      }));
      if (tokenEntries.length > 0) {
        await tx.insert(resetTokens).values(tokenEntries);
      }
      })
    );
  } catch (error) {
    console.error("PostgreSQL saveStoreToPostgres failed:", error);
    throw new Error("Database save failed. Please try again later.", { cause: error });
  }
}
