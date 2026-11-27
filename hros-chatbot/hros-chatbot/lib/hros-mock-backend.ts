// PostgreSQL-backed datastore for HROS via Drizzle ORM (Cloud SQL).

import crypto from "crypto";
import {
  findUserByEmail,
  hashPassword,
  insertUserRecord,
  loadStoreFromPostgres,
  saveStoreToPostgres,
  verifyPassword,
  type PgStoreSnapshot,
} from "../../../src/db/store.ts";
import { generateLlmChatReply } from "./ai-chat-llm";

export type MockRole = "candidate" | "hr_manager" | "recruiter" | "admin";

export interface MockUser {
  id: string;
  email: string;
  password: string;
  fullName: string;
  phone: string;
  role: MockRole;
  jobTitle?: string;
  department?: string;
  qualifications?: string;
  experienceYears?: number | null;
  location?: string;
  linkedinUrl?: string;
  summary?: string;
  createdAt: string;
}

export interface MockJob {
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
}

export type MockProvenanceSource =
  | "candidate_declared"
  | "ai_extracted"
  | "hr_verified"
  | "hr_rejected";

export interface MockFieldProvenance {
  value: unknown;
  source: MockProvenanceSource;
  original_extracted?: unknown;
  verified_by?: string | null;
  verified_at?: string | null;
  notes?: string | null;
}

export interface MockRequirementWeights {
  mandatory_skills: number;
  preferred_skills: number;
  experience: number;
  qualifications: number;
  certifications: number;
}

export interface MockRequirementVersion {
  id: string;
  vacancy_id: string;
  version_number: number;
  status: "draft" | "approved" | "archived";
  mandatory_skills: string[];
  preferred_skills: string[];
  min_experience_years: number;
  qualifications: string[];
  certifications: string[];
  weights: MockRequirementWeights;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MockAuditLogEntry {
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
}

export interface MockInterviewReminder {
  id: string;
  interview_id: string;
  application_id: string;
  reminder_type: "24h_before" | "1h_before";
  scheduled_for: string;
  status: "scheduled" | "sent" | "cancelled";
  idempotency_key: string;
  created_at: string;
}

export interface MockInterviewHistoryEntry {
  id: string;
  interview_id: string;
  application_id: string;
  event_type: "booked" | "rescheduled" | "cancelled" | "completed" | "no_show";
  actor_name: string;
  details: string;
  scheduled_at: string;
  created_at: string;
}

export interface MockResume {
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
}

export interface MockScreeningQuestion {
  id: string;
  text: string;
  answer_type: "short_text" | "long_text" | "multiple_choice" | "yes_no" | "numeric";
  required: boolean;
  options?: string[];
  rubric?: Record<string, unknown>;
  max_score?: number;
}

export interface MockScreeningTemplate {
  id: string;
  vacancy_id: string;
  status: "draft" | "published";
  questions: MockScreeningQuestion[];
  rubric: Record<string, unknown>;
  created_at: string;
}

export interface MockScreeningOverride {
  overridden_score: number | null;
  overridden_outcome: string;
  reason: string;
  overridden_by: string;
  overridden_at: string;
}

export interface MockScreening {
  id: string;
  application_id: string;
  template_id: string;
  status: "invited" | "in_progress" | "incomplete" | "submitted" | "completed" | "needs_hr_review";
  invited_at: string;
  submitted_at: string | null;
  questions: MockScreeningQuestion[];
  answers: Record<string, string>;
  evaluation: Record<string, unknown> | null;
  hr_override?: MockScreeningOverride | null;
}

export interface MockApplication {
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
  field_provenance?: Record<string, MockFieldProvenance>;
  human_decision?: {
    decision: string;
    reason: string;
    decided_at: string;
    decided_by: string;
  };
}

export interface MockInterview {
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
}

export interface MockCandidateSkill {
  display_name: string;
  evidence: Array<{ source?: string; excerpt?: string }>;
  verification_status: "unverified" | "verified" | "rejected";
  verified_by: string | null;
  verified_at: string | null;
  source_count: number;
}

export interface MockHrNote {
  id: string;
  candidate_id: string;
  action: string;
  after_state: Record<string, unknown>;
  reason: string | null;
  created_at: string;
}

export interface MockSupportRequest {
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
}

export interface MockSupportAuditEntry {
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
}

export interface MockSupportNotification {
  id: string;
  support_request_id: string;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface MockConversation {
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
}

export interface MockInterviewFeedback {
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
}

export interface MockInterviewSlot {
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
}

export interface MockStore {
  users: MockUser[];
  jobs: MockJob[];
  requirementVersions: MockRequirementVersion[];
  applications: MockApplication[];
  resumes: MockResume[];
  templates: MockScreeningTemplate[];
  screenings: MockScreening[];
  interviews: MockInterview[];
  interviewReminders: MockInterviewReminder[];
  interviewHistory: MockInterviewHistoryEntry[];
  interviewFeedback: MockInterviewFeedback[];
  interviewSlots: MockInterviewSlot[];
  auditLogs: MockAuditLogEntry[];
  skillsByCandidate: Record<string, MockCandidateSkill[]>;
  hrNotes: MockHrNote[];
  faqs: Array<{ id: string; question: string; answer: string; category: string | null }>;
  supportRequests: MockSupportRequest[];
  supportHistory: Record<string, MockSupportAuditEntry[]>;
  notifications: MockSupportNotification[];
  conversations: MockConversation[];
  resetTokens: Record<string, string>;
}

const HOSPITAL_ID = "11111111-1111-4111-8111-111111111111";

async function loadPgStore(): Promise<MockStore> {
  return (await loadStoreFromPostgres()) as unknown as MockStore;
}

async function savePgStore(store: MockStore): Promise<void> {
  await saveStoreToPostgres(store as unknown as PgStoreSnapshot);
}

function getMockTokenSecret(): string {
  return (
    process.env.JWT_SECRET ||
    process.env.HROS_CAPTCHA_SECRET ||
    "hros-local-session-signing-key"
  );
}

function signMockTokenPayload(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getMockTokenSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createMockToken(user: MockUser): string {
  const claims = {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    department: user.department ?? "",
    jobTitle: user.jobTitle ?? "",
    exp: Date.now() + 8 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = signMockTokenPayload(encoded);
  return `hros-mock.${encoded}.${sig}`;
}

export function resolveMockUser(token: string | null | undefined, store: MockStore): MockUser | null {
  if (!token) return null;
  if (!token.startsWith("hros-mock.")) {
    return null;
  }

  const raw = token.slice("hros-mock.".length);
  const parts = raw.split(".");

  if (parts.length === 2) {
    const [encoded, providedSig] = parts;
    const expectedSig = signMockTokenPayload(encoded);
    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      try {
        const claims = JSON.parse(
          Buffer.from(encoded, "base64url").toString("utf8")
        ) as {
          id: string;
          email: string;
          fullName: string;
          phone: string;
          role: MockRole;
          department?: string;
          jobTitle?: string;
          exp?: number;
        };
        if (claims.exp && Date.now() > claims.exp) {
          return null;
        }
        const user =
          store.users.find((u) => u.id === claims.id) ??
          store.users.find(
            (u) => u.email.toLowerCase() === String(claims.email || "").toLowerCase()
          );
        return user ?? null;
      } catch {
        return null;
      }
    }
    return null;
  }

  return store.users.find((u) => u.id === raw) ?? null;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function isHrRole(role: string): boolean {
  return ["recruiter", "hr_manager", "admin", "hr"].includes(role.toLowerCase());
}

const SKILL_SYNONYM_MAP: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  icu: "intensive care unit",
  "icu stabilization": "intensive care unit stabilization",
  bls: "basic life support",
  acls: "advanced cardiac life support",
  atls: "advanced trauma life support",
  er: "emergency medicine",
  emr: "electronic medical records",
  ehr: "electronic medical records",
  rn: "registered nurse",
  "bsc nursing": "b.sc. nursing",
  "b.sc nursing": "b.sc. nursing",
  "b.sc. nursing": "b.sc. nursing",
  mbbs: "mbbs",
  md: "md",
  ct: "computed tomography",
  mri: "magnetic resonance imaging",
};

function normalizeTerm(term: string): string {
  const cleaned = term.trim().toLowerCase().replace(/\s+/g, " ");
  return SKILL_SYNONYM_MAP[cleaned] ?? cleaned;
}

function classifySkillEvidence(
  candidateTerms: string[],
  target: string
): "exact" | "alias" | "partial" | "missing" {
  const targetRaw = target.trim().toLowerCase();
  const targetNorm = normalizeTerm(target);
  if (!targetRaw) return "missing";

  for (const term of candidateTerms) {
    const raw = term.trim().toLowerCase();
    const norm = normalizeTerm(term);
    if (raw === targetRaw) return "exact";
    if (norm === targetNorm) return "alias";
  }

  for (const term of candidateTerms) {
    const raw = term.trim().toLowerCase();
    const norm = normalizeTerm(term);
    if (
      (raw.length >= 3 && (targetRaw.includes(raw) || raw.includes(targetRaw))) ||
      (norm.length >= 3 && (targetNorm.includes(norm) || norm.includes(targetNorm)))
    ) {
      return "partial";
    }
  }
  return "missing";
}

function suggestCriteriaFromJob(job: MockJob): Omit<
  MockRequirementVersion,
  "id" | "vacancy_id" | "version_number" | "status" | "approved_by" | "approved_at" | "created_at" | "updated_at"
> {
  const combined = `${job.title} ${job.department ?? ""} ${job.description ?? ""} ${job.qualifications ?? ""}`.toLowerCase();
  const mandatory_skills: string[] = [];
  const preferred_skills: string[] = [];
  const qualifications: string[] = [];
  const certifications: string[] = [];

  if (combined.includes("icu") || combined.includes("critical care")) {
    mandatory_skills.push("ICU Stabilization", "Ventilator Management");
    preferred_skills.push("Hemodynamic Monitoring", "Sepsis Protocol");
  }
  if (combined.includes("emergency") || combined.includes("triage")) {
    mandatory_skills.push("Emergency Triage", "Airway Management");
    preferred_skills.push("Multidisciplinary Handoffs");
  }
  if (combined.includes("pharmac")) {
    mandatory_skills.push("Medication Reconciliation", "Antimicrobial Stewardship");
    preferred_skills.push("Clinical Ward Rounds");
    qualifications.push("Pharm.D or M.Pharm");
    certifications.push("Registered Pharmacist License");
  }
  if (combined.includes("mri") || combined.includes("ct") || combined.includes("radiology")) {
    mandatory_skills.push("MRI Scanning", "CT Scanning", "Radiation Safety");
    preferred_skills.push("Contrast Administration");
    qualifications.push("B.Sc. Medical Imaging Technology");
  }
  if (combined.includes("nurs")) {
    qualifications.push("B.Sc. Nursing or GNM");
    certifications.push("State Nursing Registration");
  }
  if (combined.includes("mbbs") || combined.includes("medical officer")) {
    qualifications.push("MBBS");
    certifications.push("Medical Council Registration");
  }
  if (combined.includes("acls")) certifications.push("ACLS");
  if (combined.includes("bls")) certifications.push("BLS");
  if (combined.includes("atls")) certifications.push("ATLS");

  if (mandatory_skills.length === 0) {
    mandatory_skills.push("Patient Care", "Clinical Documentation");
  }
  if (preferred_skills.length === 0) {
    preferred_skills.push("Electronic Medical Records", "Infection Control");
  }
  if (qualifications.length === 0 && job.qualifications) {
    qualifications.push(job.qualifications.slice(0, 120));
  }

  const expMatch = (job.experience_required ?? "").match(/(\d+)/);
  const min_experience_years = expMatch ? Number(expMatch[1]) : 2;

  return {
    mandatory_skills: Array.from(new Set(mandatory_skills)),
    preferred_skills: Array.from(new Set(preferred_skills)),
    min_experience_years,
    qualifications: Array.from(new Set(qualifications)),
    certifications: Array.from(new Set(certifications)),
    weights: {
      mandatory_skills: 35,
      preferred_skills: 15,
      experience: 20,
      qualifications: 20,
      certifications: 10,
    },
  };
}

function getLatestApprovedVersion(
  store: MockStore,
  vacancyId: string
): MockRequirementVersion | undefined {
  return [...store.requirementVersions]
    .filter((v) => v.vacancy_id === vacancyId && v.status === "approved")
    .sort((a, b) => b.version_number - a.version_number)[0];
}

function computeDeterministicMatch(
  store: MockStore,
  app: MockApplication,
  reqVersion: MockRequirementVersion
): void {
  const cand = store.users.find((u) => u.id === app.candidate_id);
  const resume = store.resumes.find((r) => r.application_id === app.id);
  const resumeProfile =
    (resume?.extracted_json?.profile as Record<string, unknown> | undefined) ?? {};

  const provenance = app.field_provenance ?? {};
  const verifiedSkills = (store.skillsByCandidate[app.candidate_id] ?? [])
    .filter((s) => s.verification_status !== "rejected")
    .map((s) => s.display_name);

  const provSkills = Array.isArray(provenance.skills?.value)
    ? (provenance.skills.value as string[])
    : Array.isArray(resumeProfile.skills)
      ? (resumeProfile.skills as string[])
      : [];

  const qualText = String(
    provenance.qualifications?.value ??
      resumeProfile.qualifications ??
      cand?.qualifications ??
      ""
  );
  const certArray = Array.isArray(provenance.certifications?.value)
    ? (provenance.certifications.value as unknown[]).map((c) =>
        typeof c === "string" ? c : String((c as Record<string, unknown>)?.value ?? "")
      )
    : Array.isArray(resumeProfile.certifications)
      ? (resumeProfile.certifications as unknown[]).map((c) =>
          typeof c === "string" ? c : String((c as Record<string, unknown>)?.value ?? "")
        )
      : [];

  const expYearsRaw =
    provenance.experience_years?.value ??
    resumeProfile.experience_years ??
    cand?.experienceYears ??
    0;
  const candidateYears = Number.isFinite(Number(expYearsRaw)) ? Number(expYearsRaw) : 0;

  const candidateSkillPool = Array.from(
    new Set([...verifiedSkills, ...provSkills, ...certArray, qualText, cand?.summary ?? ""])
      .values()
  ).filter(Boolean);

  const matched: Array<Record<string, unknown>> = [];
  const missing_mandatory: Array<Record<string, unknown>> = [];
  const partial_or_unknown: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];

  let earnedWeight = 0;
  const weights = reqVersion.weights;
  const totalWeight =
    weights.mandatory_skills +
    weights.preferred_skills +
    weights.experience +
    weights.qualifications +
    weights.certifications;

  // 1. Mandatory skills
  const mandList = reqVersion.mandatory_skills.length
    ? reqVersion.mandatory_skills
    : ["Clinical Competence"];
  const perMand = weights.mandatory_skills / mandList.length;
  let mandEarned = 0;
  for (const reqSkill of mandList) {
    const kind = classifySkillEvidence(candidateSkillPool, reqSkill);
    if (kind === "exact" || kind === "alias") {
      mandEarned += perMand;
      matched.push({
        requirement: reqSkill,
        type: "mandatory",
        weight: Math.round(perMand * 10) / 10,
        match_type: kind,
        reason:
          kind === "alias"
            ? "Matched via reviewed clinical skill synonym/alias dictionary."
            : "Exact match found in verified or extracted candidate evidence.",
      });
    } else if (kind === "partial") {
      mandEarned += perMand * 0.5;
      partial_or_unknown.push({
        requirement: reqSkill,
        type: "mandatory",
        weight: Math.round(perMand * 10) / 10,
        reason: "Partial text overlap; HR verification recommended.",
      });
    } else {
      missing_mandatory.push({
        requirement: reqSkill,
        type: "mandatory",
        weight: Math.round(perMand * 10) / 10,
        reason: "No parsed evidence found in profile or resume (does not auto-reject).",
      });
    }
  }
  earnedWeight += mandEarned;

  // 2. Preferred skills
  let prefEarned = weights.preferred_skills;
  if (reqVersion.preferred_skills.length > 0) {
    prefEarned = 0;
    const perPref = weights.preferred_skills / reqVersion.preferred_skills.length;
    for (const pref of reqVersion.preferred_skills) {
      const kind = classifySkillEvidence(candidateSkillPool, pref);
      if (kind === "exact" || kind === "alias") {
        prefEarned += perPref;
        matched.push({
          requirement: pref,
          type: "preferred",
          weight: Math.round(perPref * 10) / 10,
          match_type: kind,
          reason: `Matched preferred skill (${kind}).`,
        });
      } else if (kind === "partial") {
        prefEarned += perPref * 0.5;
        partial_or_unknown.push({
          requirement: pref,
          type: "preferred",
          weight: Math.round(perPref * 10) / 10,
          reason: "Partial preferred skill mention.",
        });
      } else {
        partial_or_unknown.push({
          requirement: pref,
          type: "preferred",
          weight: Math.round(perPref * 10) / 10,
          reason: "Preferred skill not evidenced yet.",
        });
      }
    }
  }
  earnedWeight += prefEarned;

  // 3. Experience
  const reqExp = Math.max(0, reqVersion.min_experience_years);
  let expEarned = weights.experience;
  if (reqExp > 0) {
    if (candidateYears >= reqExp) {
      matched.push({
        requirement: `${reqExp}+ years clinical experience`,
        type: "experience",
        weight: weights.experience,
        match_type: "exact",
        reason: `Candidate has ${candidateYears} years of evidenced experience.`,
      });
    } else if (candidateYears > 0) {
      expEarned = weights.experience * (candidateYears / reqExp);
      partial_or_unknown.push({
        requirement: `${reqExp}+ years clinical experience`,
        type: "experience",
        weight: weights.experience,
        reason: `Candidate has ${candidateYears} years (below ${reqExp} years threshold).`,
      });
    } else {
      expEarned = 0;
      missing_mandatory.push({
        requirement: `${reqExp}+ years clinical experience`,
        type: "experience",
        weight: weights.experience,
        reason: "Experience duration not evidenced; verify manually.",
      });
    }
  }
  earnedWeight += expEarned;

  // 4. Qualifications
  let qualEarned = weights.qualifications;
  if (reqVersion.qualifications.length > 0) {
    qualEarned = 0;
    const perQual = weights.qualifications / reqVersion.qualifications.length;
    const qualTokens = [qualText, ...provSkills].filter(Boolean);
    for (const q of reqVersion.qualifications) {
      const kind = classifySkillEvidence(qualTokens, q);
      if (kind === "exact" || kind === "alias" || kind === "partial") {
        qualEarned += kind === "partial" ? perQual * 0.8 : perQual;
        matched.push({
          requirement: q,
          type: "qualification",
          weight: Math.round(perQual * 10) / 10,
          match_type: kind,
          reason: `Qualification matched in candidate credentials (${qualText || "profile"}).`,
        });
      } else {
        missing_mandatory.push({
          requirement: q,
          type: "qualification",
          weight: Math.round(perQual * 10) / 10,
          reason: "Qualification not explicitly detected; verify original certificates.",
        });
      }
    }
  }
  earnedWeight += qualEarned;

  // 5. Certifications
  let certEarned = weights.certifications;
  if (reqVersion.certifications.length > 0) {
    certEarned = 0;
    const perCert = weights.certifications / reqVersion.certifications.length;
    const certPool = [...certArray, qualText, ...verifiedSkills].filter(Boolean);
    for (const cert of reqVersion.certifications) {
      const kind = classifySkillEvidence(certPool, cert);
      if (kind === "exact" || kind === "alias") {
        certEarned += perCert;
        matched.push({
          requirement: cert,
          type: "certification",
          weight: Math.round(perCert * 10) / 10,
          match_type: kind,
          reason: `Certification evidenced (${kind}).`,
        });
      } else {
        partial_or_unknown.push({
          requirement: cert,
          type: "certification",
          weight: Math.round(perCert * 10) / 10,
          reason: "Certification not confirmed yet.",
        });
      }
    }
  }
  earnedWeight += certEarned;

  if (missing_mandatory.length > 0) {
    warnings.push(
      `${missing_mandatory.length} mandatory requirement(s) lacked parsed evidence. Candidate remains eligible for HR review.`
    );
  }
  if (!resume) {
    warnings.push("No uploaded resume attached; match relies on declared profile fields.");
  }

  const totalScore =
    totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 1000) / 10 : 0;
  const nowIso = new Date().toISOString();

  app.match_score = totalScore;
  app.match_stale = false;
  app.requirement_version_id = reqVersion.id;
  app.algorithm_version = "hros-deterministic-matcher-v2.1";
  app.match_calculated_at = nowIso;
  app.component_scores = {
    requirements_covered: matched.length,
    requirements_earned_weight: Math.round(earnedWeight * 10) / 10,
    requirements_total_weight: totalWeight,
    mandatory_skills: Math.round((mandEarned / Math.max(1, weights.mandatory_skills)) * 100),
    preferred_skills: Math.round((prefEarned / Math.max(1, weights.preferred_skills)) * 100),
    experience: Math.round((expEarned / Math.max(1, weights.experience)) * 100),
    qualifications: Math.round((qualEarned / Math.max(1, weights.qualifications)) * 100),
    certifications: Math.round((certEarned / Math.max(1, weights.certifications)) * 100),
  };
  app.gaps = { matched, missing_mandatory, partial_or_unknown };
  app.warnings = warnings;
  app.updated_at = nowIso;
}

function buildApplicationRecommendations(
  app: MockApplication,
  screening: MockScreening | null,
  interview: MockInterview | null
) {
  const missingCount = Array.isArray(app.gaps?.missing_mandatory)
    ? app.gaps.missing_mandatory.length
    : 0;
  const warningsCount = app.warnings?.length ?? 0;

  let recommendationSummary =
    "Review candidate resume provenance and calculated requirement coverage before advancing.";
  let nextReviewAction = "Verify qualifications and mandatory clinical skills.";

  if (app.human_decision) {
    recommendationSummary = `Final HR decision recorded (${app.human_decision.decision.replace(/_/g, " ")}) by ${app.human_decision.decided_by}.`;
    nextReviewAction =
      app.human_decision.decision === "advance" && !interview
        ? "Schedule the next clinical interview round."
        : "Audit trail finalized; monitor next workflow stage.";
  } else if (app.match_stale) {
    recommendationSummary =
      "Vacancy criteria were updated after this score was calculated. Recalculate match to align evidence.";
    nextReviewAction = "Click Calculate / Recalculate Match to refresh against the latest approved criteria.";
  } else if (missingCount > 0) {
    recommendationSummary = `${missingCount} mandatory criterion(a) could not be confirmed automatically from parsed text.`;
    nextReviewAction = "Check original resume / ask candidate to clarify missing credentials before deciding.";
  } else if (screening && screening.status === "needs_hr_review") {
    recommendationSummary = "Screening responses submitted and scored; awaiting HR verification and decision.";
    nextReviewAction = "Inspect candidate answers side-by-side with the rubric, apply an override if needed, and record HR decision.";
  } else if ((app.match_score ?? 0) >= 85 && !screening) {
    recommendationSummary = "Strong provisional requirement alignment; ready for structured screening or panel scheduling.";
    nextReviewAction = "Invite candidate to structured screening or schedule initial panel interview.";
  } else if (warningsCount > 0) {
    recommendationSummary = "Candidate meets core criteria with minor verification flags.";
    nextReviewAction = "Confirm highlighted renewal/registration warnings in HR review.";
  }

  return {
    advisory_label: "AI recommendation (decision support only)",
    summary: recommendationSummary,
    suggested_next_action: nextReviewAction,
    provisional: !app.human_decision,
  };
}

function syncInterviewReminders(
  store: MockStore,
  interview: MockInterview
): MockInterviewReminder[] {
  // Cancel existing pending reminders for this interview first
  for (const rem of store.interviewReminders) {
    if (rem.interview_id === interview.id && rem.status === "scheduled") {
      rem.status = "cancelled";
    }
  }

  if (interview.interview_status !== "scheduled") {
    return [];
  }

  const startMs = new Date(interview.scheduled_at).getTime();
  if (!Number.isFinite(startMs)) return [];
  const nowIso = new Date().toISOString();
  const created: MockInterviewReminder[] = [];

  for (const [type, offsetHours] of [
    ["24h_before", 24],
    ["1h_before", 1],
  ] as const) {
    const key = `${interview.id}:${type}:${interview.scheduled_at.slice(0, 16)}`;
    const existing = store.interviewReminders.find((r) => r.idempotency_key === key);
    if (existing) {
      existing.status = "scheduled";
      created.push(existing);
    } else {
      const rem: MockInterviewReminder = {
        id: crypto.randomUUID(),
        interview_id: interview.id,
        application_id: interview.application_id,
        reminder_type: type,
        scheduled_for: new Date(startMs - offsetHours * 3600_000).toISOString(),
        status: "scheduled",
        idempotency_key: key,
        created_at: nowIso,
      };
      store.interviewReminders.push(rem);
      created.push(rem);
    }
  }
  return created;
}

function hasInterviewOverlap(
  store: MockStore,
  scheduledAtIso: string,
  durationMinutes: number,
  excludeInterviewId?: string
): MockInterview | undefined {
  const startMs = new Date(scheduledAtIso).getTime();
  const endMs = startMs + durationMinutes * 60_000;
  return store.interviews.find((existing) => {
    if (excludeInterviewId && existing.id === excludeInterviewId) return false;
    if (existing.interview_status !== "scheduled") return false;
    const exStart = new Date(existing.scheduled_at).getTime();
    const exEnd = exStart + (existing.duration_minutes || 30) * 60_000;
    return startMs < exEnd && exStart < endMs;
  });
}

function buildDatabaseContextForLlm(store: MockStore, user: MockUser): string {
  const parts: string[] = [];
  if (isHrRole(user.role)) {
    const apps = store.applications;
    const publishedCount = store.jobs.filter((j) => j.status === "published").length;
    const draftCount = store.jobs.filter((j) => j.status === "draft").length;
    const closedCount = store.jobs.filter((j) => j.status === "closed").length;
    const statusCounts = {
      submitted: apps.filter((a) => a.status === "submitted").length,
      under_review: apps.filter((a) => a.status === "under_review").length,
      shortlisted: apps.filter((a) => a.status === "shortlisted").length,
      interview_scheduled: apps.filter((a) => a.status === "interview_scheduled").length,
      selected: apps.filter((a) => a.status === "selected").length,
      rejected: apps.filter((a) => a.status === "rejected").length,
    };
    parts.push(
      `HOSPITAL RECRUITMENT METRICS:\n` +
        `- Vacancies: ${store.jobs.length} total (${publishedCount} published, ${draftCount} draft, ${closedCount} closed)\n` +
        `- Total Applications: ${apps.length}\n` +
        `- Status Breakdown: submitted=${statusCounts.submitted}, under_review=${statusCounts.under_review}, shortlisted=${statusCounts.shortlisted}, interview_scheduled=${statusCounts.interview_scheduled}, selected=${statusCounts.selected}, rejected=${statusCounts.rejected}\n` +
        `- Scheduled Interviews: ${store.interviews.filter((iv) => iv.interview_status === "scheduled").length}`,
    );
    if (store.jobs.length > 0) {
      parts.push(
        "VACANCIES:\n" +
          store.jobs
            .slice(0, 30)
            .map((j) => {
              const count = apps.filter((a) => a.job_id === j.id).length;
              return `- ${j.title} | Dept: ${j.department || "General"} | Status: ${j.status} | Applicants: ${count} | Qualifications: ${j.qualifications || "Not specified"} | Experience: ${j.experience_required || "Not specified"}`;
            })
            .join("\n"),
      );
    }
    if (apps.length > 0) {
      parts.push(
        "APPLICANTS:\n" +
          apps
            .slice(0, 40)
            .map((a) => {
              const cand = store.users.find((u) => u.id === a.candidate_id);
              const job = store.jobs.find((j) => j.id === a.job_id);
              const scoreTxt = a.match_score != null ? ` | Match Score: ${a.match_score}%` : "";
              return `- ${cand?.fullName ?? "Candidate"} (${cand?.email ?? "No email"}) | Vacancy: ${job?.title ?? "Vacancy"} | Status: ${a.status}${scoreTxt} | Applied: ${a.applied_at}`;
            })
            .join("\n"),
      );
    }
    if (store.interviews.length > 0) {
      parts.push(
        "INTERVIEWS:\n" +
          store.interviews
            .slice(0, 20)
            .map((iv) => {
              const app = apps.find((a) => a.id === iv.application_id);
              const cand = store.users.find((u) => u.id === app?.candidate_id);
              const job = store.jobs.find((j) => j.id === app?.job_id);
              return `- ${cand?.fullName ?? "Candidate"} for ${job?.title ?? "Vacancy"} | Round: ${iv.interview_round} | Scheduled: ${iv.scheduled_at} | Mode: ${iv.interview_mode} | Status: ${iv.interview_status}`;
            })
            .join("\n"),
      );
    }
  } else {
    const published = store.jobs.filter((j) => j.status === "published");
    if (published.length > 0) {
      parts.push(
        "PUBLISHED VACANCIES:\n" +
          published
            .slice(0, 25)
            .map(
              (j) =>
                `- ${j.title} | Dept: ${j.department || "General"} | Qualifications: ${j.qualifications || "Not specified"} | Experience: ${j.experience_required || "Not specified"} | Type: ${j.employment_type || "Full-time"}`,
            )
            .join("\n"),
      );
    }
    const myApps = store.applications.filter((a) => a.candidate_id === user.id);
    if (myApps.length > 0) {
      parts.push(
        "YOUR APPLICATIONS:\n" +
          myApps
            .map((a) => {
              const job = store.jobs.find((j) => j.id === a.job_id);
              return `- ${job?.title ?? "Vacancy"} (${job?.department || "Hospital"}) | Status: ${a.status} | Applied: ${a.applied_at}`;
            })
            .join("\n"),
      );
    }
    const myAppIds = new Set(myApps.map((a) => a.id));
    const myInterviews = store.interviews.filter((iv) => myAppIds.has(iv.application_id));
    if (myInterviews.length > 0) {
      parts.push(
        "YOUR INTERVIEWS:\n" +
          myInterviews
            .map((iv) => {
              const app = myApps.find((a) => a.id === iv.application_id);
              const job = store.jobs.find((j) => j.id === app?.job_id);
              return `- ${job?.title ?? "Vacancy"} | Round: ${iv.interview_round} | Scheduled: ${iv.scheduled_at} | Mode: ${iv.interview_mode} | Status: ${iv.interview_status}`;
            })
            .join("\n"),
      );
    }
  }
  return parts.length > 0 ? parts.join("\n\n") : "(No HROS records found for this user yet.)";
}

function buildChatReply(store: MockStore, user: MockUser, message: string): { reply: string; intent: string; suggestions: string[] } {
  const lower = message.toLowerCase();
  const publishedJobs = store.jobs.filter((j) => j.status === "published");

  if (isHrRole(user.role)) {
    const apps = store.applications;
    if (
      lower.includes("stat") ||
      lower.includes("overview") ||
      lower.includes("summar") ||
      lower.includes("trend") ||
      lower.includes("pipeline") ||
      lower.includes("insight")
    ) {
      const submitted = apps.filter((a) => a.status === "submitted").length;
      const underReview = apps.filter((a) => a.status === "under_review").length;
      const shortlisted = apps.filter((a) => a.status === "shortlisted").length;
      const scheduled = apps.filter((a) => a.status === "interview_scheduled").length;
      const selected = apps.filter((a) => a.status === "selected").length;
      const rejected = apps.filter((a) => a.status === "rejected").length;
      return {
        intent: "hr_analytics",
        reply: `**Hospital Recruitment Overview & Status Summary**\n\n- **Vacancies:** ${store.jobs.length} total (${publishedJobs.length} published)\n- **Total Applications:** ${apps.length}\n- **Submitted:** ${submitted}\n- **Under Review:** ${underReview}\n- **Shortlisted:** ${shortlisted}\n- **Interview Scheduled:** ${scheduled}\n- **Selected:** ${selected}\n- **Rejected:** ${rejected}\n\nYou can review individual applicant rankings under **Job Vacancies → View Applicants** or **Applications & Ranking**.`,
        suggestions: ["List all applicants", "List shortlisted applicants", "List applicants under review"],
      };
    }

    if (lower.includes("interview")) {
      const list = store.interviews.map((iv) => {
        const app = apps.find((a) => a.id === iv.application_id);
        const cand = store.users.find((u) => u.id === app?.candidate_id);
        const job = store.jobs.find((j) => j.id === app?.job_id);
        return `- **${cand?.fullName ?? "Candidate"}** — **${job?.title ?? "Vacancy"}** · ${new Date(iv.scheduled_at).toLocaleString()} (${iv.interview_mode}, ${iv.interview_status})`;
      });
      return {
        intent: "interview_info",
        reply: list.length
          ? `**Hospital Interview Schedule (${list.length})**\n\n${list.join("\n")}`
          : "There are currently no interviews scheduled for your hospital.",
        suggestions: ["Show recruitment statistics for my hospital", "List all applicants"],
      };
    }

    const statusFilter =
      lower.includes("shortlist")
        ? { key: "shortlisted", label: "Shortlisted" }
        : lower.includes("under review") || lower.includes("pending review")
          ? { key: "under_review", label: "Under Review" }
          : lower.includes("selected") || lower.includes("hired")
            ? { key: "selected", label: "Selected" }
            : lower.includes("rejected")
              ? { key: "rejected", label: "Rejected" }
              : null;

    if (statusFilter) {
      const list = apps
        .filter((a) => a.status === statusFilter.key)
        .map((a) => {
          const cand = store.users.find((u) => u.id === a.candidate_id);
          const job = store.jobs.find((j) => j.id === a.job_id);
          return `- **${cand?.fullName ?? "Candidate"}** — **${job?.title ?? "Vacancy"}** (Match Score: ${a.match_score != null ? `${a.match_score}%` : "N/A"})`;
        });
      return {
        intent: "hr_applicants",
        reply: list.length
          ? `**${statusFilter.label} Applicants (${list.length})**\n\n${list.join("\n")}`
          : `There are currently no ${statusFilter.label.toLowerCase()} applicants.`,
        suggestions: ["Show recruitment statistics for my hospital", "List all applicants"],
      };
    }

    if (lower.includes("applicant") || lower.includes("candidate") || lower.includes("application")) {
      const list = apps.map((a) => {
        const cand = store.users.find((u) => u.id === a.candidate_id);
        const job = store.jobs.find((j) => j.id === a.job_id);
        const scoreTxt = a.match_score != null ? ` · Match: **${a.match_score}%**` : "";
        return `- **${cand?.fullName ?? "Candidate"}** — **${job?.title ?? "Vacancy"}** · Status: **${a.status.replace(/_/g, " ")}**${scoreTxt}`;
      });
      return {
        intent: "hr_applicants",
        reply: list.length
          ? `**All Hospital Applicants (${list.length})**\n\n${list.join("\n")}`
          : "No applications have been submitted yet.",
        suggestions: ["Show recruitment statistics for my hospital", "List shortlisted applicants", "List applicants under review"],
      };
    }

    if (lower.includes("vacanc") || lower.includes("job") || lower.includes("opening")) {
      const list = store.jobs.map((j, i) => {
        const count = apps.filter((a) => a.job_id === j.id).length;
        return `${i + 1}. **${j.title}** (${j.status} · ${count} applicant${count === 1 ? "" : "s"}) — ${j.department ?? "Hospital"}`;
      });
      return {
        intent: "job_search",
        reply: list.length
          ? `**Hospital Vacancies (${list.length})**\n\n${list.join("\n")}`
          : "No vacancies have been created yet.",
        suggestions: ["Show recruitment statistics for my hospital", "List all applicants"],
      };
    }

    return {
      intent: "hr_general",
      reply: `I can help you inspect your hospital's **${publishedJobs.length} published vacancies** and **${apps.length} applications**. Try asking to list all applicants, shortlisted candidates, applicants under review, interview schedules, or recruitment statistics.`,
      suggestions: ["Show recruitment statistics for my hospital", "List all applicants", "List shortlisted applicants", "List applicants under review"],
    };
  }

  // Candidate responses
  const myApps = store.applications.filter((a) => a.candidate_id === user.id);

  if (
    lower.includes("selected") ||
    lower.includes("shortlisted") ||
    lower.includes("hired") ||
    lower.includes("offer") ||
    lower.includes("rejected") ||
    lower.includes("how many application") ||
    lower.includes("track") ||
    lower.includes("status") ||
    lower.includes("my application") ||
    lower.includes("did i apply")
  ) {
    if (myApps.length === 0) {
      return {
        intent: "application_tracking",
        reply:
          lower.includes("selected") || lower.includes("shortlisted")
            ? "You have not been selected for any vacancy yet because you have no submitted applications. Open **Browse Jobs** in your Candidate Workspace to apply."
            : "You have not submitted any applications yet. Open **Browse Jobs** in your Candidate Workspace to explore current hospital openings.",
        suggestions: ["Recommend published hospital jobs", "What qualifications are required?"],
      };
    }
    const lines = myApps.map((a) => {
      const job = store.jobs.find((j) => j.id === a.job_id);
      return `- **${job?.title ?? "Vacancy"}** (${job?.department ?? "Hospital"}) — Status: **${a.status.replace(/_/g, " ")}**`;
    });
    const selectedApps = myApps.filter((a) => a.status === "selected");
    const shortlistedApps = myApps.filter((a) => a.status === "shortlisted");
    let heading = `**Your Applications (${myApps.length})**`;
    if (lower.includes("selected") || lower.includes("hired") || lower.includes("offer")) {
      if (selectedApps.length > 0) {
        const names = selectedApps
          .map((a) => `**${store.jobs.find((j) => j.id === a.job_id)?.title ?? "Vacancy"}**`)
          .join(", ");
        heading = `Congratulations! You have been **selected** for: ${names}.\n\n**All Your Applications (${myApps.length})**`;
      } else {
        heading = `You have **not been selected** for any vacancy yet. Here is the current status of your applications:`;
      }
    } else if (lower.includes("shortlist")) {
      if (shortlistedApps.length > 0) {
        const names = shortlistedApps
          .map((a) => `**${store.jobs.find((j) => j.id === a.job_id)?.title ?? "Vacancy"}**`)
          .join(", ");
        heading = `You have been **shortlisted** for: ${names}.\n\n**All Your Applications (${myApps.length})**`;
      } else {
        heading = `You have not been shortlisted for a vacancy yet. Here is the current status of your applications:`;
      }
    }
    return {
      intent: "application_tracking",
      reply: `${heading}\n\n${lines.join("\n")}`,
      suggestions: ["Do I have any interviews scheduled?", "Recommend published hospital jobs"],
    };
  }

  if (lower.includes("interview") && !lower.includes("prepare") && !lower.includes("prep")) {
    const myAppIds = new Set(myApps.map((a) => a.id));
    const myInterviews = store.interviews.filter((iv) => myAppIds.has(iv.application_id));
    if (myInterviews.length > 0) {
      const ivLines = myInterviews.map((iv) => {
        const app = myApps.find((a) => a.id === iv.application_id);
        const job = store.jobs.find((j) => j.id === app?.job_id);
        const dt = new Date(iv.scheduled_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
        return `- **${job?.title ?? "Vacancy"}** — ${dt} (${iv.interview_mode}, ${iv.interview_status})`;
      });
      return {
        intent: "interview_info",
        reply: `**Your Interview Schedule (${myInterviews.length})**\n\n${ivLines.join("\n")}\n\nFull details are in the **Interviews** section.`,
        suggestions: ["Help me prepare for a hospital recruitment interview", "Track my applications"],
      };
    }
    return {
      intent: "interview_info",
      reply: "You do not have any scheduled interviews yet. Check the **Interviews** section for proposed slots or updates.",
      suggestions: ["Track my applications", "Help me prepare for a hospital recruitment interview"],
    };
  }

  if (lower.includes("interview") || lower.includes("prepare")) {
    return {
      intent: "interview_prep",
      reply: "**Hospital Interview Preparation Checklist**\n\n- **Clinical Scenarios:** Review acute triage, patient safety, and infection-control protocols relevant to your department.\n- **Credentials:** Keep your medical/nursing registration and BLS/ACLS certificates ready.\n- **Team Communication:** Prepare examples of multidisciplinary handoffs and high-pressure clinical teamwork.",
      suggestions: ["Track my applications", "Recommend published hospital jobs"],
    };
  }

  if (lower.includes("how") && lower.includes("apply")) {
    return {
      intent: "application_guidance",
      reply: "**How to Apply in HROS**\n\n1. Open **Browse Jobs** in your Candidate Workspace.\n2. Review qualifications and experience requirements.\n3. Select **Apply Now** on your preferred role.\n4. Upload your **PDF or DOCX resume** under **My Profile** or your application card.\n5. Complete any invited **Screening Assessment**.",
      suggestions: ["Recommend published hospital jobs", "Track my applications"],
    };
  }

  const jobLines = publishedJobs.map(
    (j) =>
      `- **${j.title}** (${j.department ?? "Hospital"}) — ${j.experience_required ?? "Experience varies"}\n  *Qualifications:* ${j.qualifications ?? "See listing"}`
  );
  return {
    intent: "job_search",
    reply: jobLines.length
      ? `**Published Hospital Vacancies (${publishedJobs.length})**\n\n${jobLines.join("\n")}\n\nLet me know which department or role matches your background!`
      : "There are currently no published vacancies.",
    suggestions: ["Track my applications", "Help me prepare for a hospital recruitment interview"],
  };
}

function pushAppNotification(
  store: MockStore,
  target: "hr" | { candidateUserId: string },
  kind: string,
  title: string,
  message: string,
  entityId: string
) {
  const encodedType =
    target === "hr" ? `hr:${kind}` : `candidate:${target.candidateUserId}:${kind}`;
  store.notifications.unshift({
    id: crypto.randomUUID(),
    support_request_id: entityId,
    notification_type: encodedType,
    title,
    message,
    is_read: false,
    created_at: new Date().toISOString(),
  });
}

function filterUserNotifications(store: MockStore, user: MockUser) {
  const hr = isHrRole(user.role);
  return store.notifications
    .filter((n) => {
      const t = n.notification_type || "";
      if (t.startsWith("candidate:")) {
        const parts = t.split(":");
        return !hr && parts[1] === user.id;
      }
      if (t.startsWith("hr:")) {
        return hr;
      }
      return hr;
    })
    .map((n) => {
      const t = n.notification_type || "general";
      let cleanType = t;
      if (t.startsWith("candidate:")) {
        cleanType = t.split(":").slice(2).join(":") || "general";
      } else if (t.startsWith("hr:")) {
        cleanType = t.slice(3) || "general";
      }
      const entityType = cleanType.includes("interview") || cleanType.includes("slot")
        ? "interview"
        : cleanType.includes("screening")
          ? "screening"
          : cleanType.includes("support")
            ? "support"
            : "application";
      return {
        id: n.id,
        support_request_id: n.support_request_id,
        entity_id: n.support_request_id,
        entity_type: entityType,
        notification_type: cleanType,
        title: n.title,
        body: n.message,
        message: n.message,
        is_read: n.is_read,
        created_at: n.created_at,
      };
    });
}

export async function handleMockAuthLogin(
  email: string,
  password: string,
  roleHint?: string
): Promise<{
  ok: boolean;
  token?: string;
  role?: MockRole;
  redirectTo?: string;
  error?: string;
}> {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await findUserByEmail(normalizedEmail);
    if (!user || !verifyPassword(password, user.password)) {
      return { ok: false, error: "Email or password is incorrect." };
    }

    const normalizedHint = (roleHint || "").trim().toLowerCase();
    if (normalizedHint === "admin" && !isHrRole(user.role)) {
      return {
        ok: false,
        error:
          "This account is registered as a Candidate. Switch to the Candidate tab or create an Admin / HR account under Register Now.",
      };
    }
    if (normalizedHint === "candidate" && isHrRole(user.role)) {
      return {
        ok: false,
        error:
          "This account is registered as an Admin / HR user. Please switch to the Admin / HR tab to sign in.",
      };
    }

    return {
      ok: true,
      token: createMockToken(user),
      role: user.role,
      redirectTo: isHrRole(user.role) ? "/recruiter" : "/candidate",
    };
  } catch (error) {
    console.error("Login database error:", error);
    return { ok: false, error: "Unable to sign in right now. Please try again." };
  }
}

export async function handleMockAuthRegister(body: {
  email: string;
  password: string;
  full_name: string;
  phone: string;
  role?: string;
  department?: string;
}): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const normalizedEmail = body.email.trim().toLowerCase();
    const existing = await findUserByEmail(normalizedEmail);
    if (existing) {
      return { status: 409, data: { detail: "An account with this email already exists." } };
    }
    const normalizedRole: MockRole =
      String(body.role || "").trim().toLowerCase() === "admin"
        ? "admin"
        : "candidate";
    const newUser: MockUser = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      password: hashPassword(body.password),
      fullName: body.full_name.trim(),
      phone: body.phone.trim(),
      role: normalizedRole,
      jobTitle: normalizedRole === "admin" ? "Hospital Admin" : undefined,
      department:
        normalizedRole === "admin"
          ? (body.department?.trim() || "Hospital Administration")
          : undefined,
      createdAt: new Date().toISOString(),
    };
    const saved = await insertUserRecord(newUser);
    return {
      status: 201,
      data: {
        success: true,
        message: `${normalizedRole === "admin" ? "Admin / HR" : "Candidate"} account created successfully.`,
        user: {
          id: saved.id,
          email: saved.email,
          full_name: saved.fullName,
          role: saved.role,
        },
      },
    };
  } catch (error: unknown) {
    const err = error as { code?: string; cause?: { code?: string } } | null;
    if (err?.code === "23505" || err?.cause?.code === "23505") {
      return { status: 409, data: { detail: "An account with this email already exists." } };
    }
    console.error("Registration database error:", error);
    return { status: 500, data: { detail: "Unable to create account right now. Please try again." } };
  }
}

export async function handleMockForgotPassword(email: string): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const store = await loadPgStore();
    const user = store.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (user) {
      const token = crypto.randomUUID();
      store.resetTokens[token] = user.id;
      await savePgStore(store);
    }
    return {
      status: 200,
      data: { success: true, message: "If an account exists for that email, reset instructions have been prepared." },
    };
  } catch (error) {
    console.error("Forgot password database error:", error);
    return { status: 500, data: { detail: "Unable to process password reset request." } };
  }
}

export async function handleMockResetPassword(token: string, password: string): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const store = await loadPgStore();
    const userId = store.resetTokens[token];
    if (!userId) {
      return { status: 400, data: { detail: "Reset token is invalid or has expired." } };
    }
    const user = store.users.find((u) => u.id === userId);
    if (!user) {
      return { status: 404, data: { detail: "User account not found." } };
    }
    user.password = hashPassword(password);
    delete store.resetTokens[token];
    await savePgStore(store);
    return { status: 200, data: { success: true, message: "Password updated successfully." } };
  } catch (error) {
    console.error("Reset password database error:", error);
    return { status: 500, data: { detail: "Unable to reset password right now." } };
  }
}

export async function handleMockApiRequest(
  path: string,
  init: RequestInit,
  token: string,
): Promise<Response> {
  try {
    const store = await loadPgStore();
    const method = (init.method || "GET").toUpperCase();
    const response = await dispatchMockApiRequest(store, path, init, token, method);
    if (method !== "GET" && response.status < 500) {
      await savePgStore(store);
    }
    return response;
  } catch (error) {
    console.error("PostgreSQL API request failed:", error);
    return json(
      { success: false, detail: "Database request failed. Please try again later.", error: "Database request failed." },
      500
    );
  }
}

async function dispatchMockApiRequest(
  store: MockStore,
  path: string,
  init: RequestInit,
  token: string,
  method: string,
): Promise<Response> {
  const user = resolveMockUser(token, store);
  if (!user) {
    return json({ success: false, detail: "Invalid or expired session.", error: "Authentication required." }, 401);
  }

  const normalized = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`http://mock.local${normalized}`);
  const pathname = url.pathname;

  let body: Record<string, unknown> = {};
  if (typeof init.body === "string" && init.body.trim()) {
    try {
      body = JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }

  // 1. /chat/me
  if (pathname === "/chat/me" && method === "GET") {
    return json({
      success: true,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      profile: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        roleLabel: isHrRole(user.role) ? "HR Workspace" : "Candidate",
        hasCandidateProfile: user.role === "candidate",
      },
    });
  }

  // 2. /profile/me
  if (pathname === "/profile/me") {
    if (method === "GET") {
      return json({
        success: true,
        profile: {
          full_name: user.fullName,
          email: user.email,
          phone: user.phone,
          qualifications: user.qualifications ?? "",
          experience_years: user.experienceYears ?? null,
          location: user.location ?? "",
          linkedin_url: user.linkedinUrl ?? "",
          summary: user.summary ?? "",
          job_title: user.jobTitle ?? "",
          department: user.department ?? "",
        },
      });
    }
    if (method === "PATCH") {
      if (typeof body.full_name === "string" && body.full_name.trim()) user.fullName = body.full_name.trim();
      if (typeof body.phone === "string") user.phone = body.phone.trim();
      if (typeof body.qualifications === "string") user.qualifications = body.qualifications;
      if (body.experience_years === null || typeof body.experience_years === "number") {
        user.experienceYears = body.experience_years;
      }
      if (typeof body.location === "string") user.location = body.location;
      if (typeof body.linkedin_url === "string") user.linkedinUrl = body.linkedin_url;
      if (typeof body.summary === "string") user.summary = body.summary;
      if (typeof body.job_title === "string") user.jobTitle = body.job_title;
      if (typeof body.department === "string") user.department = body.department;
      return json({ success: true, profile: user });
    }
  }

  // 3. /jobs/published & /vacancies
  if (pathname === "/jobs/published" && method === "GET") {
    return json({ jobs: store.jobs.filter((j) => j.status === "published") });
  }

  if (pathname === "/vacancies") {
    if (method === "GET") {
      return json({ jobs: store.jobs });
    }
    if (method === "POST") {
      const job: MockJob = {
        id: crypto.randomUUID(),
        title: String(body.title ?? "Untitled Vacancy").trim(),
        department: typeof body.department === "string" ? body.department : null,
        description: typeof body.description === "string" ? body.description : null,
        qualifications: typeof body.qualifications === "string" ? body.qualifications : null,
        experience_required: typeof body.experience_required === "string" ? body.experience_required : null,
        employment_type: typeof body.employment_type === "string" ? body.employment_type : null,
        salary_range: typeof body.salary_range === "string" ? body.salary_range : null,
        status: body.status === "published" ? "published" : "draft",
        application_deadline: typeof body.application_deadline === "string" ? body.application_deadline : null,
        created_at: new Date().toISOString(),
      };
      store.jobs.unshift(job);
      return json({ success: true, job }, 201);
    }
  }

  const vacancyRankingsGenMatch = pathname.match(/^\/vacancies\/([^/]+)\/rankings\/generate$/);
  if (vacancyRankingsGenMatch && method === "POST") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const jobId = vacancyRankingsGenMatch[1];
    const reqVersion = getLatestApprovedVersion(store, jobId);
    const apps = store.applications.filter((a) => a.job_id === jobId);
    for (const app of apps) {
      if (reqVersion && (app.match_score === null || app.match_stale)) {
        computeDeterministicMatch(store, app, reqVersion);
      }
    }
    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "ranking",
      entity_id: jobId,
      action: "rankings_generated",
      actor_name: user.fullName,
      actor_role: user.role,
      reason: `Recomputed vacancy rankings for ${apps.length} application(s).`,
      created_at: new Date().toISOString(),
    });
    return json({ success: true, vacancy_id: jobId, count: apps.length });
  }

  const vacancyRankingsMatch = pathname.match(/^\/vacancies\/([^/]+)\/rankings$/);
  if (vacancyRankingsMatch && method === "GET") {
    const jobId = vacancyRankingsMatch[1];
    const approvedReq = getLatestApprovedVersion(store, jobId);
    const computed = store.applications
      .filter((a) => a.job_id === jobId)
      .map((app) => {
        const cand = store.users.find((u) => u.id === app.candidate_id);
        const screening = store.screenings.find((s) => s.application_id === app.id);
        const interview = store.interviews.find((i) => i.application_id === app.id);
        const resume = store.resumes.find((r) => r.application_id === app.id);

        const matchScore = app.match_score;
        const evalObj = (screening?.evaluation as Record<string, unknown> | null) ?? null;
        const screeningNumeric =
          screening?.hr_override?.overridden_score != null
            ? screening.hr_override.overridden_score
            : typeof evalObj?.overall_score === "number"
              ? evalObj.overall_score
              : null;

        const screeningCompleted = screeningNumeric !== null;
        // Incomplete screening must NEVER be assigned zero; remain provisional.
        const compositeScore =
          matchScore === null
            ? null
            : screeningCompleted
              ? Math.round((matchScore * 0.65 + screeningNumeric * 0.35) * 10) / 10
              : matchScore;

        const provisional =
          !screeningCompleted || Boolean(app.match_stale) || !app.human_decision;
        const provisionalReason = !screeningCompleted
          ? "Screening pending or not yet evaluated; composite score reflects requirements match only (pending screening is not penalized as zero)."
          : app.match_stale
            ? "Vacancy requirements updated since last match calculation."
            : !app.human_decision
              ? "Awaiting final HR review and human decision."
              : null;

        return {
          app,
          cand,
          screening,
          interview,
          resume,
          matchScore,
          screeningNumeric,
          screeningCompleted,
          compositeScore,
          provisional,
          provisionalReason,
        };
      })
      .sort((a, b) => (b.compositeScore ?? -1) - (a.compositeScore ?? -1));

    const rankings = computed.map((item, index) => ({
      application_id: item.app.id,
      candidate_name: item.cand?.fullName ?? "Candidate",
      position: index + 1,
      ranking_score: item.compositeScore,
      match_score: item.matchScore,
      match_stale: Boolean(item.app.match_stale),
      requirement_version: approvedReq ? `v${approvedReq.version_number}` : null,
      screening_status: item.screening?.status ?? "pending",
      screening_score: item.screeningNumeric,
      screening_evaluation: item.screening?.evaluation ?? null,
      hr_override: item.screening?.hr_override ?? null,
      interview_status: item.interview?.interview_status ?? "not_scheduled",
      provisional: item.provisional,
      provisional_reason: item.provisionalReason,
      human_review_required: true,
      human_decision_required: !item.app.human_decision,
      human_decision: item.app.human_decision ?? null,
      warnings: item.app.warnings,
      gaps: item.app.gaps,
      component_scores: {
        ...item.app.component_scores,
        resume_status: item.resume?.status ?? "not_uploaded",
        source_resume: item.resume
          ? {
              filename: item.resume.filename,
              parser_version: item.resume.parser_version ?? "hros-parser-v1.2",
            }
          : null,
      },
      explanation: {
        summary: item.provisionalReason ?? "All match and screening evidence available for HR comparison.",
        scoring_method: item.screeningCompleted
          ? "weighted_deterministic_match_plus_screening"
          : "provisional_requirements_match_pending_screening",
        confidence_note:
          "Advisory decision support only. Missing or pending screening is never penalized as zero.",
        next_steps: [
          ...(item.app.warnings ?? []),
          ...(!item.screeningCompleted ? ["Complete and evaluate candidate screening assessment."] : []),
          ...(!item.app.human_decision ? ["Record explicit HR human decision with audit reason."] : []),
        ],
      },
      model_version: item.app.algorithm_version ?? "hros-deterministic-matcher-v2.1",
      generated_at: item.app.match_calculated_at ?? item.app.updated_at,
    }));

    return json({
      vacancy_id: jobId,
      approved_requirement_version: approvedReq ?? null,
      rankings,
    });
  }

  // Vacancy Requirements Versioning & Suggest Criteria
  const reqSuggestMatch = pathname.match(/^\/vacancies\/([^/]+)\/requirements\/suggest$/);
  if (reqSuggestMatch && method === "POST") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const job = store.jobs.find((j) => j.id === reqSuggestMatch[1]);
    if (!job) return json({ detail: "Vacancy not found." }, 404);
    const suggestion = suggestCriteriaFromJob(job);
    return json({
      success: true,
      advisory: true,
      message: "Suggested criteria extracted from JD as a draft. Explicit HR approval is required before matching.",
      suggestion,
    });
  }

  const reqApproveMatch = pathname.match(/^\/vacancies\/([^/]+)\/requirements\/([^/]+)\/approve$/);
  if (reqApproveMatch && method === "POST") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const vacancyId = reqApproveMatch[1];
    const versionId = reqApproveMatch[2];
    const target = store.requirementVersions.find(
      (v) => v.vacancy_id === vacancyId && v.id === versionId
    );
    if (!target) return json({ detail: "Requirement version not found." }, 404);

    for (const v of store.requirementVersions) {
      if (v.vacancy_id === vacancyId && v.status === "approved" && v.id !== target.id) {
        v.status = "archived";
      }
    }
    const nowIso = new Date().toISOString();
    target.status = "approved";
    target.approved_by = user.fullName;
    target.approved_at = nowIso;
    target.updated_at = nowIso;

    // Mark existing application matches for this vacancy as stale
    for (const app of store.applications) {
      if (app.job_id === vacancyId && app.requirement_version_id !== target.id) {
        app.match_stale = true;
      }
    }

    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "vacancy_requirements",
      entity_id: target.id,
      action: "requirement_version_approved",
      actor_name: user.fullName,
      actor_role: user.role,
      reason: `Approved criteria version v${target.version_number} for vacancy.`,
      after_state: { version_number: target.version_number },
      created_at: nowIso,
    });

    return json({ success: true, version: target });
  }

  const reqDraftMatch = pathname.match(/^\/vacancies\/([^/]+)\/requirements\/draft$/);
  if (reqDraftMatch && method === "PUT") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const vacancyId = reqDraftMatch[1];
    const job = store.jobs.find((j) => j.id === vacancyId);
    if (!job) return json({ detail: "Vacancy not found." }, 404);

    const existingVersions = store.requirementVersions.filter((v) => v.vacancy_id === vacancyId);
    let draft = existingVersions.find((v) => v.status === "draft");
    const maxVersionNum = existingVersions.reduce((max, v) => Math.max(max, v.version_number), 0);
    const nowIso = new Date().toISOString();

    const weightsInput = (body.weights as Partial<MockRequirementWeights> | undefined) ?? {};
    const weights: MockRequirementWeights = {
      mandatory_skills: Number(weightsInput.mandatory_skills ?? 35),
      preferred_skills: Number(weightsInput.preferred_skills ?? 15),
      experience: Number(weightsInput.experience ?? 20),
      qualifications: Number(weightsInput.qualifications ?? 20),
      certifications: Number(weightsInput.certifications ?? 10),
    };

    const toStringArray = (val: unknown): string[] =>
      Array.isArray(val)
        ? val.map((item) => String(item).trim()).filter(Boolean)
        : typeof val === "string"
          ? val.split(",").map((item) => item.trim()).filter(Boolean)
          : [];

    if (!draft) {
      draft = {
        id: crypto.randomUUID(),
        vacancy_id: vacancyId,
        version_number: maxVersionNum + 1,
        status: "draft",
        mandatory_skills: toStringArray(body.mandatory_skills),
        preferred_skills: toStringArray(body.preferred_skills),
        min_experience_years: Math.max(0, Number(body.min_experience_years ?? 0)),
        qualifications: toStringArray(body.qualifications),
        certifications: toStringArray(body.certifications),
        weights,
        approved_by: null,
        approved_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      store.requirementVersions.push(draft);
    } else {
      draft.mandatory_skills = toStringArray(body.mandatory_skills);
      draft.preferred_skills = toStringArray(body.preferred_skills);
      draft.min_experience_years = Math.max(0, Number(body.min_experience_years ?? 0));
      draft.qualifications = toStringArray(body.qualifications);
      draft.certifications = toStringArray(body.certifications);
      draft.weights = weights;
      draft.updated_at = nowIso;
    }

    for (const app of store.applications) {
      if (app.job_id === vacancyId) {
        app.match_stale = true;
      }
    }

    return json({ success: true, draft });
  }

  const reqGetMatch = pathname.match(/^\/vacancies\/([^/]+)\/requirements$/);
  if (reqGetMatch && method === "GET") {
    const vacancyId = reqGetMatch[1];
    const job = store.jobs.find((j) => j.id === vacancyId);
    if (!job) return json({ detail: "Vacancy not found." }, 404);
    const versions = store.requirementVersions
      .filter((v) => v.vacancy_id === vacancyId)
      .sort((a, b) => b.version_number - a.version_number);
    const approved = versions.find((v) => v.status === "approved") ?? null;
    const draft = versions.find((v) => v.status === "draft") ?? null;
    return json({ vacancy_id: vacancyId, approved, draft, versions });
  }

  const vacancyMatch = pathname.match(/^\/vacancies\/([^/]+)$/);
  if (vacancyMatch && method === "PATCH") {
    const job = store.jobs.find((j) => j.id === vacancyMatch[1]);
    if (!job) return json({ detail: "Vacancy not found." }, 404);
    const fields = [
      "title",
      "department",
      "description",
      "qualifications",
      "experience_required",
      "employment_type",
      "salary_range",
      "application_deadline",
      "status",
    ] as const;
    for (const f of fields) {
      if (f in body) {
        (job as unknown as Record<string, unknown>)[f] = body[f];
      }
    }
    return json({ success: true, job });
  }

  // 4. /faqs
  if (pathname === "/faqs" && method === "GET") {
    return json({ faqs: store.faqs });
  }

  // 5. /hr/summary
  if (pathname === "/hr/summary" && method === "GET") {
    const apps = store.applications;
    const byJob = store.jobs
      .filter((j) => j.status !== "draft" || apps.some((a) => a.job_id === j.id))
      .map((j) => {
        const jobApps = apps.filter((a) => a.job_id === j.id);
        return {
          job_id: j.id,
          job_title: j.title,
          department: j.department,
          total_applications: jobApps.length,
          pending_review: jobApps.filter((a) => ["submitted", "applied", "under_review"].includes(a.status)).length,
          shortlisted: jobApps.filter((a) => a.status === "shortlisted").length,
          selected: jobApps.filter((a) => a.status === "selected").length,
          rejected: jobApps.filter((a) => a.status === "rejected").length,
        };
      });

    return json({
      total_applications: apps.length,
      submitted: apps.filter((a) => a.status === "submitted").length,
      under_review: apps.filter((a) => a.status === "under_review").length,
      pending_review: apps.filter((a) => ["submitted", "applied", "under_review"].includes(a.status)).length,
      shortlisted: apps.filter((a) => a.status === "shortlisted").length,
      interview_scheduled: apps.filter((a) => a.status === "interview_scheduled").length,
      selected: apps.filter((a) => a.status === "selected").length,
      rejected: apps.filter((a) => a.status === "rejected").length,
      withdrawn: apps.filter((a) => a.status === "withdrawn").length,
      by_job: byJob,
    });
  }

  // 6. /applications
  if (pathname === "/applications") {
    if (method === "GET") {
      const jobIdFilter = url.searchParams.get("job_id");
      const filtered = store.applications.filter((app) => {
        if (!isHrRole(user.role) && app.candidate_id !== user.id) return false;
        if (jobIdFilter && app.job_id !== jobIdFilter) return false;
        return true;
      });
      const data = filtered.map((app) => {
        const job = store.jobs.find((j) => j.id === app.job_id);
        const cand = store.users.find((u) => u.id === app.candidate_id);
        const screening = store.screenings.find((s) => s.application_id === app.id);
        const interview = store.interviews.find((i) => i.application_id === app.id);
        const resume = store.resumes.find((r) => r.application_id === app.id);
        const missingMand = Array.isArray(app.gaps?.missing_mandatory)
          ? app.gaps.missing_mandatory.length
          : 0;
        return {
          id: app.id,
          job_id: app.job_id,
          status: app.status,
          applied_at: app.applied_at,
          updated_at: app.updated_at,
          candidate_id: app.candidate_id,
          candidate_name: cand?.fullName ?? "Candidate",
          candidate_email: cand?.email ?? null,
          qualifications: cand?.qualifications ?? null,
          experience_years: cand?.experienceYears ?? null,
          job_title: job?.title ?? "Hospital Role",
          department: job?.department ?? null,
          match_score: app.match_score,
          match_stale: Boolean(app.match_stale),
          missing_mandatory_count: missingMand,
          resume_status: resume?.status ?? "not_uploaded",
          interview_status: interview?.interview_status ?? "not_scheduled",
          has_human_decision: Boolean(app.human_decision),
          screening_id: screening?.id ?? null,
          screening_status: screening?.status ?? null,
          screening_invited_at: screening?.invited_at ?? null,
          screening_submitted_at: screening?.submitted_at ?? null,
          skills: Array.from(
            new Set([
              ...(store.skillsByCandidate[app.candidate_id] ?? []).map((s) => s.display_name),
              ...(() => {
                const profile = resume?.extracted_json?.profile as { skills?: unknown } | undefined;
                return Array.isArray(profile?.skills) ? (profile.skills as string[]) : [];
              })(),
              ...(Array.isArray(app.field_provenance?.skills?.value)
                ? (app.field_provenance.skills.value as string[])
                : []),
            ])
          ),
        };
      });
      return json({ data, total: data.length, page: 1, per_page: 100 });
    }
    if (method === "POST") {
      const jobId = String(body.jobId ?? "");
      const job = store.jobs.find((j) => j.id === jobId && j.status === "published");
      if (!job) return json({ detail: "Vacancy not found or not published." }, 404);
      const existing = store.applications.find((a) => a.job_id === jobId && a.candidate_id === user.id);
      if (existing) {
        return json({ detail: "You have already applied for this vacancy." }, 409);
      }
      const nowIso = new Date().toISOString();
      const newApp: MockApplication = {
        id: crypto.randomUUID(),
        job_id: jobId,
        candidate_id: user.id,
        status: "submitted",
        applied_at: nowIso,
        updated_at: nowIso,
        match_score: null,
        match_stale: false,
        requirement_version_id: null,
        algorithm_version: null,
        match_calculated_at: null,
        component_scores: {},
        gaps: { matched: [], missing_mandatory: [], partial_or_unknown: [] },
        warnings: [],
        field_provenance: {
          qualifications: {
            value: user.qualifications ?? "",
            source: "candidate_declared",
          },
          experience_years: {
            value: user.experienceYears ?? 0,
            source: "candidate_declared",
          },
          skills: {
            value: (store.skillsByCandidate[user.id] ?? []).map((s) => s.display_name),
            source: "candidate_declared",
          },
          certifications: {
            value: [],
            source: "candidate_declared",
          },
        },
      };
      const approvedReq = getLatestApprovedVersion(store, jobId);
      if (approvedReq) {
        computeDeterministicMatch(store, newApp, approvedReq);
      }
      store.applications.unshift(newApp);
      pushAppNotification(
        store,
        "hr",
        "new_application",
        `New application: ${user.fullName} for ${job.title}`,
        `${user.fullName} applied for ${job.title}. Review their profile and resume in Applications.`,
        newApp.id
      );
      return json(
        {
          success: true,
          message: "Your application has been submitted successfully!",
          application: newApp,
        },
        201,
      );
    }
  }

  // /applications/:id/resumes (magic-byte + MIME + size validation & SHA-256 duplicate detection)
  const appResumeMatch = pathname.match(/^\/applications\/([^/]+)\/resumes$/);
  if (appResumeMatch && method === "POST") {
    const applicationId = appResumeMatch[1];
    const app = store.applications.find((a) => a.id === applicationId);
    if (!app) return json({ detail: "Application not found." }, 404);

    let filename = "resume.pdf";
    let sizeBytes = 102400;
    let mimeType = "application/pdf";
    let sha256Hash = crypto.createHash("sha256").update(`${applicationId}-${Date.now()}`).digest("hex");
    const parserWarnings: string[] = [];

    if (init.body instanceof FormData) {
      const file = init.body.get("file");
      if (file instanceof File) {
        filename = file.name || filename;
        sizeBytes = file.size;
        mimeType = file.type || mimeType;
        if (sizeBytes <= 0 || sizeBytes > 10 * 1024 * 1024) {
          return json({ detail: "Resume must be between 1 byte and 10 MB." }, 413);
        }
        const bytes = Buffer.from(await file.arrayBuffer());
        const ext = filename.toLowerCase().split(".").pop();
        const isPdfMagic = bytes.subarray(0, 5).toString("utf8") === "%PDF-";
        const isDocxMagic =
          bytes.length >= 4 &&
          bytes[0] === 0x50 &&
          bytes[1] === 0x4b &&
          bytes[2] === 0x03 &&
          bytes[3] === 0x04;

        if (ext === "pdf" && !isPdfMagic) {
          return json(
            { detail: "File signature validation failed: invalid PDF magic header (%PDF- expected)." },
            415
          );
        }
        if (ext === "docx" && !isDocxMagic) {
          return json(
            { detail: "File signature validation failed: invalid DOCX ZIP signature." },
            415
          );
        }
        sha256Hash = crypto.createHash("sha256").update(bytes).digest("hex");
      }
    }

    const candAppIds = new Set(
      store.applications.filter((a) => a.candidate_id === app.candidate_id).map((a) => a.id)
    );
    const existingDuplicate = store.resumes.find(
      (r) => candAppIds.has(r.application_id) && r.sha256_hash === sha256Hash
    );
    if (existingDuplicate) {
      parserWarnings.push(
        `Duplicate upload detected (SHA-256 matches ${existingDuplicate.filename}); linked existing verified extraction.`
      );
    }

    const ext = filename.toLowerCase().split(".").pop();
    const extractionMethod = ext === "docx" ? "docx_xml_extractor_v2" : "pdf_text_stream_v2";
    const extractedSkills = ["Patient Care", "Clinical Documentation", "BLS"];
    const extractedQualifications = user.qualifications ?? "Healthcare Graduate";
    const extractedYears = user.experienceYears ?? 2;

    const nowIso = new Date().toISOString();
    const resume: MockResume = {
      id: crypto.randomUUID(),
      application_id: applicationId,
      filename,
      status: existingDuplicate ? "parsed" : "uploaded",
      size_bytes: sizeBytes,
      mime_type: mimeType,
      sha256_hash: sha256Hash,
      parser_version: "hros-parser-v1.2",
      extraction_method: extractionMethod,
      duplicate_of: existingDuplicate ? existingDuplicate.id : null,
      uploaded_at: nowIso,
      processed_at: existingDuplicate ? nowIso : null,
      extracted_json: existingDuplicate
        ? existingDuplicate.extracted_json
        : {
            profile: {
              email: user.email,
              phone: user.phone,
              qualifications: extractedQualifications,
              experience_years: extractedYears,
              skills: extractedSkills,
              education: [],
              experience: [],
              certifications: [],
              projects: [],
            },
          },
      warnings: parserWarnings,
    };
    store.resumes.unshift(resume);

    app.field_provenance = {
      ...(app.field_provenance ?? {}),
      qualifications: {
        value: extractedQualifications,
        source: "ai_extracted",
        original_extracted: extractedQualifications,
      },
      experience_years: {
        value: extractedYears,
        source: "ai_extracted",
        original_extracted: extractedYears,
      },
      skills: {
        value: extractedSkills,
        source: "ai_extracted",
        original_extracted: extractedSkills,
      },
    };
    app.match_stale = true;

    return json(
      {
        success: true,
        resume_id: resume.id,
        duplicate_existing: Boolean(existingDuplicate),
        resume,
      },
      existingDuplicate ? 200 : 201
    );
  }

  // /resumes/:id/download (authorized resume metadata + extraction summary download)
  const resumeDownloadMatch = pathname.match(/^\/resumes\/([^/]+)\/download$/);
  if (resumeDownloadMatch && method === "GET") {
    const resume = store.resumes.find((r) => r.id === resumeDownloadMatch[1]);
    if (!resume) return json({ detail: "Resume not found." }, 404);
    const app = store.applications.find((a) => a.id === resume.application_id);
    if (!app) return json({ detail: "Application not found." }, 404);
    if (!isHrRole(user.role) && app.candidate_id !== user.id) {
      return json({ detail: "Not authorized to access this resume." }, 403);
    }
    const cand = store.users.find((u) => u.id === app.candidate_id);
    const summaryText = [
      `HROS Authorized Resume Summary`,
      `Candidate: ${cand?.fullName ?? "Candidate"} (${cand?.email ?? ""})`,
      `Filename: ${resume.filename}`,
      `Uploaded: ${resume.uploaded_at}`,
      `Parser Version: ${resume.parser_version ?? "hros-parser-v1.2"}`,
      `Extraction Method: ${resume.extraction_method ?? "pdf_text_stream_v2"}`,
      `SHA-256: ${resume.sha256_hash ?? "N/A"}`,
      ``,
      `Extracted Profile:`,
      JSON.stringify(resume.extracted_json, null, 2),
    ].join("\n");

    return new Response(summaryText, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${resume.filename.replace(/[^a-z0-9._-]/gi, "_")}.txt"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  // /resumes/:id/complete-upload & /resumes/:id/status
  const resumeCompleteMatch = pathname.match(/^\/resumes\/([^/]+)\/complete-upload$/);
  if (resumeCompleteMatch && method === "POST") {
    const resume = store.resumes.find((r) => r.id === resumeCompleteMatch[1]);
    if (!resume) return json({ detail: "Resume not found." }, 404);
    resume.status = "parsed";
    resume.processed_at = new Date().toISOString();
    return json({ success: true, resume_id: resume.id, status: "parsed" });
  }

  const resumeStatusMatch = pathname.match(/^\/resumes\/([^/]+)\/status$/);
  if (resumeStatusMatch && method === "GET") {
    const resume = store.resumes.find((r) => r.id === resumeStatusMatch[1]);
    if (!resume) return json({ detail: "Resume not found." }, 404);
    return json({ success: true, resume_id: resume.id, status: resume.status, warnings: resume.warnings });
  }

  // /applications/:id/match (explicit deterministic match calculation)
  const appCalcMatch = pathname.match(/^\/applications\/([^/]+)\/match$/);
  if (appCalcMatch && method === "POST") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const app = store.applications.find((a) => a.id === appCalcMatch[1]);
    if (!app) return json({ detail: "Application not found." }, 404);
    const reqVersion = getLatestApprovedVersion(store, app.job_id);
    if (!reqVersion) {
      return json(
        {
          detail: "No approved requirement criteria version exists for this vacancy. Approve criteria under Job Vacancies first.",
        },
        409
      );
    }
    computeDeterministicMatch(store, app, reqVersion);
    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "application",
      entity_id: app.id,
      application_id: app.id,
      action: "match_recalculated",
      actor_name: user.fullName,
      actor_role: user.role,
      reason: `Calculated deterministic match against criteria v${reqVersion.version_number}.`,
      after_state: { match_score: app.match_score, algorithm_version: app.algorithm_version },
      created_at: new Date().toISOString(),
    });
    return json({
      success: true,
      match_score: {
        total_score: app.match_score,
        stale: app.match_stale,
        requirement_version_id: app.requirement_version_id,
        algorithm_version: app.algorithm_version,
        calculated_at: app.match_calculated_at,
        component_scores: app.component_scores,
        gaps: app.gaps,
        warnings: app.warnings,
      },
    });
  }

  // /applications/:id/candidate-profile (HR confirm/correct/reject extracted profile with provenance + audit)
  const appProfilePatchMatch = pathname.match(/^\/applications\/([^/]+)\/candidate-profile$/);
  if (appProfilePatchMatch && method === "PATCH") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const app = store.applications.find((a) => a.id === appProfilePatchMatch[1]);
    if (!app) return json({ detail: "Application not found." }, 404);
    const field = String(body.field ?? "");
    const actionType = String(body.action ?? "verify");
    const reason = String(body.reason ?? "").trim() || "HR profile review update";
    if (!["qualifications", "experience_years", "skills", "certifications"].includes(field)) {
      return json({ detail: "Unsupported profile field." }, 400);
    }

    const nowIso = new Date().toISOString();
    app.field_provenance = app.field_provenance ?? {};
    const current = app.field_provenance[field] ?? {
      value: null,
      source: "ai_extracted" as MockProvenanceSource,
    };
    const beforeState = { ...current };

    const nextSource: MockProvenanceSource =
      actionType === "reject" ? "hr_rejected" : "hr_verified";

    let nextValue = current.value;
    if ("value" in body && body.value !== undefined) {
      if (field === "experience_years") {
        nextValue = Number(body.value);
      } else if (field === "skills" || field === "certifications") {
        nextValue = Array.isArray(body.value)
          ? body.value.map((v) => String(v).trim()).filter(Boolean)
          : String(body.value)
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean);
      } else {
        nextValue = String(body.value).trim();
      }
    }

    app.field_provenance[field] = {
      value: actionType === "reject" ? (field === "skills" || field === "certifications" ? [] : "") : nextValue,
      source: nextSource,
      original_extracted: current.original_extracted ?? current.value,
      verified_by: user.fullName,
      verified_at: nowIso,
      notes: reason,
    };

    const cand = store.users.find((u) => u.id === app.candidate_id);
    if (cand && nextSource === "hr_verified") {
      if (field === "qualifications" && typeof nextValue === "string") cand.qualifications = nextValue;
      if (field === "experience_years" && typeof nextValue === "number") cand.experienceYears = nextValue;
    }

    app.match_stale = true;
    app.updated_at = nowIso;

    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "profile",
      entity_id: app.candidate_id,
      application_id: app.id,
      action: actionType === "reject" ? `profile_${field}_rejected` : `profile_${field}_verified`,
      actor_name: user.fullName,
      actor_role: user.role,
      reason,
      before_state: beforeState,
      after_state: { ...app.field_provenance[field] },
      created_at: nowIso,
    });

    return json({
      success: true,
      field,
      provenance: app.field_provenance[field],
      match_stale: app.match_stale,
    });
  }

  // /applications/:id/human-decision
  const appDecisionMatch = pathname.match(/^\/applications\/([^/]+)\/human-decision$/);
  if (appDecisionMatch && method === "POST") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const app = store.applications.find((a) => a.id === appDecisionMatch[1]);
    if (!app) return json({ detail: "Application not found." }, 404);
    const decision = String(body.decision ?? "hold");
    const reason = String(body.reason ?? "").trim();
    const nowIso = new Date().toISOString();
    const previousStatus = app.status;

    app.human_decision = {
      decision,
      reason,
      decided_at: nowIso,
      decided_by: user.fullName,
    };
    if (decision === "advance") app.status = "shortlisted";
    if (decision === "select") app.status = "selected";
    if (decision === "not_advanced") app.status = "rejected";
    if (decision === "hold") app.status = "under_review";
    if (decision === "request_info") app.status = "needs_hr_review";
    app.updated_at = nowIso;

    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "application",
      entity_id: app.id,
      application_id: app.id,
      action: `human_decision_${decision}`,
      actor_name: user.fullName,
      actor_role: user.role,
      reason,
      before_state: { status: previousStatus },
      after_state: { status: app.status, decision },
      created_at: nowIso,
    });

    return json({ success: true, application: app });
  }

  // /applications/:id/screenings
  const appScreeningMatch = pathname.match(/^\/applications\/([^/]+)\/screenings$/);
  if (appScreeningMatch && method === "POST") {
    const applicationId = appScreeningMatch[1];
    const templateId = url.searchParams.get("template_id") || store.templates[0]?.id;
    const template = store.templates.find((t) => t.id === templateId);
    if (!template) return json({ detail: "Screening template not found." }, 404);
    const screening: MockScreening = {
      id: crypto.randomUUID(),
      application_id: applicationId,
      template_id: template.id,
      status: "invited",
      invited_at: new Date().toISOString(),
      submitted_at: null,
      questions: template.questions,
      answers: {},
      evaluation: null,
      hr_override: null,
    };
    store.screenings.push(screening);
    return json({ success: true, screening_id: screening.id, screening }, 201);
  }

  // /applications/:id
  const appDetailMatch = pathname.match(/^\/applications\/([^/]+)$/);
  if (appDetailMatch) {
    const app = store.applications.find((a) => a.id === appDetailMatch[1]);
    if (!app) return json({ detail: "Application not found." }, 404);

    if (method === "GET") {
      const job = store.jobs.find((j) => j.id === app.job_id);
      const cand = store.users.find((u) => u.id === app.candidate_id);
      const resume = store.resumes.find((r) => r.application_id === app.id) ?? null;
      const screening = store.screenings.find((s) => s.application_id === app.id) ?? null;
      const interview = store.interviews.find((i) => i.application_id === app.id) ?? null;
      const approvedReq = getLatestApprovedVersion(store, app.job_id) ?? null;
      const reminders = interview
        ? store.interviewReminders.filter((r) => r.interview_id === interview.id)
        : [];
      const interviewHistory = store.interviewHistory.filter(
        (h) => h.application_id === app.id
      );
      const auditLogs = store.auditLogs.filter(
        (l) => l.application_id === app.id || l.entity_id === app.id
      );

      return json({
        id: app.id,
        job_id: app.job_id,
        status: app.status,
        applied_at: app.applied_at,
        updated_at: app.updated_at,
        job_title: job?.title ?? "Hospital Vacancy",
        department: job?.department ?? null,
        hospital_id: HOSPITAL_ID,
        candidate_id: app.candidate_id,
        candidate_name: cand?.fullName ?? "Candidate",
        candidate_email: cand?.email ?? "",
        resume: resume
          ? {
              id: resume.id,
              filename: resume.filename,
              status: resume.status,
              size_bytes: resume.size_bytes,
              mime_type: resume.mime_type ?? "application/pdf",
              sha256_hash: resume.sha256_hash ?? null,
              parser_version: resume.parser_version ?? "hros-parser-v1.2",
              extraction_method: resume.extraction_method ?? "pdf_text_stream_v2",
              duplicate_of: resume.duplicate_of ?? null,
              warnings: resume.warnings,
              uploaded_at: resume.uploaded_at,
              processed_at: resume.processed_at,
              extracted_json: resume.extracted_json,
            }
          : null,
        field_provenance: app.field_provenance ?? {
          qualifications: {
            value: cand?.qualifications ?? "",
            source: "candidate_declared",
          },
          experience_years: {
            value: cand?.experienceYears ?? 0,
            source: "candidate_declared",
          },
          skills: {
            value: (store.skillsByCandidate[app.candidate_id] ?? []).map((s) => s.display_name),
            source: "candidate_declared",
          },
          certifications: {
            value: [],
            source: "candidate_declared",
          },
        },
        requirement_status: {
          approved_version: approvedReq
            ? {
                id: approvedReq.id,
                version_number: approvedReq.version_number,
                approved_by: approvedReq.approved_by,
                approved_at: approvedReq.approved_at,
              }
            : null,
          match_stale: Boolean(app.match_stale),
          matched_version_id: app.requirement_version_id ?? null,
        },
        match_score: app.match_score !== null
          ? {
              total_score: app.match_score,
              stale: Boolean(app.match_stale),
              requirement_version_id: app.requirement_version_id ?? null,
              algorithm_version: app.algorithm_version ?? "hros-deterministic-matcher-v2.1",
              calculated_at: app.match_calculated_at ?? app.updated_at,
              component_scores: app.component_scores,
              gaps: app.gaps,
              warnings: app.warnings,
            }
          : null,
        recommendation: buildApplicationRecommendations(app, screening, interview),
        human_decision: app.human_decision ?? null,
        screening: screening
          ? {
              id: screening.id,
              status: screening.status,
              invited_at: screening.invited_at,
              submitted_at: screening.submitted_at,
              questions: screening.questions,
              answers: screening.answers,
              evaluation: screening.evaluation,
              hr_override: screening.hr_override ?? null,
            }
          : null,
        interview: interview
          ? {
              id: interview.id,
              interview_round: interview.interview_round,
              scheduled_at: interview.scheduled_at,
              duration_minutes: interview.duration_minutes,
              timezone: interview.timezone ?? "Asia/Kolkata",
              interview_mode: interview.interview_mode,
              meeting_link: interview.meeting_link,
              location: interview.location,
              candidate_message: interview.candidate_message,
              interview_status: interview.interview_status,
            }
          : null,
        interview_reminders: reminders,
        interview_history: interviewHistory,
        interview_feedback: interview
          ? (store.interviewFeedback.find((f) => f.interview_id === interview.id) ?? null)
          : null,
        interview_slots: store.interviewSlots.filter((s) => s.application_id === app.id),
        audit_logs: auditLogs,
      });
    }

    if (method === "PATCH") {
      if (typeof body.status === "string") {
        const prev = app.status;
        app.status = body.status;
        app.updated_at = new Date().toISOString();
        store.auditLogs.unshift({
          id: crypto.randomUUID(),
          entity_type: "application",
          entity_id: app.id,
          application_id: app.id,
          action: `status_changed_to_${app.status}`,
          actor_name: user.fullName,
          actor_role: user.role,
          reason: typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : "Status updated by HR",
          before_state: { status: prev },
          after_state: { status: app.status },
          created_at: app.updated_at,
        });
      }
      if (typeof body.reason === "string" && body.reason.trim()) {
        store.hrNotes.unshift({
          id: crypto.randomUUID(),
          candidate_id: app.candidate_id,
          action: `status_${app.status}`,
          after_state: { status: app.status },
          reason: body.reason.trim(),
          created_at: new Date().toISOString(),
        });
      }
      return json({ success: true, application: app });
    }
  }

  // 7. Screening templates & screenings
  if (pathname === "/screening-templates" && method === "POST") {
    const template: MockScreeningTemplate = {
      id: crypto.randomUUID(),
      vacancy_id: String(body.vacancy_id ?? ""),
      status: "draft",
      questions: Array.isArray(body.questions) ? (body.questions as MockScreeningQuestion[]) : [],
      rubric: (body.rubric as Record<string, unknown>) ?? {},
      created_at: new Date().toISOString(),
    };
    store.templates.push(template);
    return json({ success: true, template_id: template.id, template }, 201);
  }

  const templatePublishMatch = pathname.match(/^\/screening-templates\/([^/]+)\/publish$/);
  if (templatePublishMatch && method === "POST") {
    const template = store.templates.find((t) => t.id === templatePublishMatch[1]);
    if (!template) return json({ detail: "Template not found." }, 404);
    template.status = "published";
    return json({ success: true, template });
  }

  const screeningEvalMatch = pathname.match(/^\/screenings\/([^/]+)\/evaluate$/);
  if (screeningEvalMatch && method === "POST") {
    const screening = store.screenings.find((s) => s.id === screeningEvalMatch[1]);
    if (!screening) return json({ detail: "Screening not found." }, 404);

    const answeredCount = screening.questions.filter(
      (q) => String(screening.answers[q.id] ?? "").trim().length > 0
    ).length;

    if (answeredCount === 0 && screening.status === "invited") {
      return json(
        {
          detail: "Candidate has not submitted screening responses yet. Cannot evaluate blank responses as zero.",
        },
        409
      );
    }

    const missingRequired = screening.questions.filter(
      (q) => q.required && !String(screening.answers[q.id] ?? "").trim()
    );
    if (missingRequired.length > 0) {
      screening.status = "incomplete";
      screening.evaluation = {
        status: "incomplete",
        decision: "incomplete",
        overall_score: null,
        answered_count: answeredCount,
        question_count: screening.questions.length,
        summary: `Incomplete screening (${missingRequired.length} required response(s) missing). Incomplete responses are never scored as zero.`,
        review_items: missingRequired.map((q) => ({
          question_id: q.id,
          question: q.text,
          candidate_answer: "(Not answered)",
          evidence_excerpt: null,
          score: null,
          max_score: q.max_score ?? 5,
          answer_preserved: true,
          human_review_required: true,
          reason: "Required screening prompt has not been answered yet.",
        })),
      };
      return json({ success: true, screening_id: screening.id, evaluation: screening.evaluation });
    }

    const strengths: Array<Record<string, unknown>> = [];
    const concerns: Array<Record<string, unknown>> = [];
    const reviewItems = screening.questions.map((q) => {
      const answer = String(screening.answers[q.id] ?? "").trim();
      const maxScore = q.max_score ?? 5;
      const excerpt = answer ? (answer.length > 240 ? `${answer.slice(0, 237)}...` : answer) : null;
      let itemScore = 0;
      let reason = "Evaluated against structured screening rubric; original candidate response preserved.";
      const lower = answer.toLowerCase();

      if (!answer) {
        itemScore = 0;
        reason = "No response provided for this optional prompt.";
      } else if (q.answer_type === "yes_no") {
        itemScore = ["yes", "y", "true", "1"].includes(lower) ? maxScore : Math.round(maxScore * 0.2 * 10) / 10;
        reason = `Deterministic yes/no rubric score based on candidate answer "${answer}".`;
      } else if (q.answer_type === "numeric") {
        const num = Number(answer);
        if (Number.isFinite(num) && num >= 0) {
          itemScore = num >= 3 ? maxScore : Math.round(maxScore * Math.max(0.25, num / 3) * 10) / 10;
          reason = `Deterministic numeric rubric evaluation for value ${num}.`;
        } else {
          itemScore = 0;
          reason = "Numeric response could not be parsed; HR review required.";
        }
      } else if (q.answer_type === "multiple_choice") {
        const idx = (q.options ?? []).findIndex((o) => o.trim().toLowerCase() === lower);
        itemScore = idx >= 0 ? maxScore : Math.round(maxScore * 0.6 * 10) / 10;
        reason = "Evaluated against configured multiple-choice rubric options.";
      } else {
        itemScore =
          answer.length >= 60
            ? maxScore
            : answer.length >= 25
            ? Math.round(maxScore * 0.8 * 10) / 10
            : Math.round(maxScore * 0.5 * 10) / 10;
        reason =
          "Advisory free-text rubric score with verbatim response excerpt; HR verification recommended.";
      }

      if (answer && maxScore > 0) {
        if (itemScore >= maxScore * 0.8) {
          strengths.push({
            question_id: q.id,
            evidence_excerpt: excerpt,
            reason,
          });
        } else if (itemScore < maxScore * 0.5) {
          concerns.push({
            question_id: q.id,
            evidence_excerpt: excerpt,
            reason,
          });
        }
      }

      return {
        question_id: q.id,
        question: q.text,
        candidate_answer: answer || "(Not answered)",
        evidence_excerpt: excerpt,
        score: itemScore,
        max_score: maxScore,
        answer_preserved: true,
        human_review_required: q.answer_type === "long_text" || q.answer_type === "short_text" || !answer,
        reason,
      };
    });

    const totalPossible = reviewItems.reduce((sum, i) => sum + i.max_score, 0);
    const totalEarned = reviewItems.reduce((sum, i) => sum + i.score, 0);
    const overallScore = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0;

    screening.status = "needs_hr_review";
    screening.evaluation = {
      status: "needs_hr_review",
      decision: overallScore >= 70 ? "recommended_for_hr_review" : "requires_clarification",
      overall_score: overallScore,
      answered_count: answeredCount,
      question_count: screening.questions.length,
      summary: `Evaluated ${answeredCount} of ${screening.questions.length} responses (${overallScore}% rubric alignment). Advisory score only — HR review required.`,
      strengths,
      concerns,
      review_items: reviewItems,
    };

    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "screening",
      entity_id: screening.id,
      application_id: screening.application_id,
      action: "screening_evaluated",
      actor_name: user.fullName,
      actor_role: user.role,
      reason: "Triggered rubric evaluation preserving candidate responses.",
      after_state: { overall_score: overallScore, status: screening.status },
      created_at: new Date().toISOString(),
    });

    return json({ success: true, screening_id: screening.id, evaluation: screening.evaluation });
  }

  const screeningOverrideMatch = pathname.match(/^\/screenings\/([^/]+)\/override$/);
  if (screeningOverrideMatch && method === "POST") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const screening = store.screenings.find((s) => s.id === screeningOverrideMatch[1]);
    if (!screening) return json({ detail: "Screening not found." }, 404);
    const reason = String(body.reason ?? "").trim();
    if (reason.length < 5) {
      return json({ detail: "Override reason (at least 5 characters) is required." }, 400);
    }
    const overriddenScore =
      body.overridden_score !== undefined && body.overridden_score !== null && body.overridden_score !== ""
        ? Math.max(0, Math.min(100, Number(body.overridden_score)))
        : null;
    const overriddenOutcome = String(body.overridden_outcome ?? "hr_approved").trim();
    const nowIso = new Date().toISOString();

    screening.hr_override = {
      overridden_score: overriddenScore,
      overridden_outcome: overriddenOutcome,
      reason,
      overridden_by: user.fullName,
      overridden_at: nowIso,
    };
    screening.status = "completed";

    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "screening",
      entity_id: screening.id,
      application_id: screening.application_id,
      action: "screening_hr_override",
      actor_name: user.fullName,
      actor_role: user.role,
      reason,
      after_state: { ...screening.hr_override },
      created_at: nowIso,
    });

    return json({ success: true, screening_id: screening.id, hr_override: screening.hr_override });
  }

  const screeningRespMatch = pathname.match(/^\/screenings\/([^/]+)\/responses$/);
  if (screeningRespMatch && method === "PUT") {
    const screening = store.screenings.find((s) => s.id === screeningRespMatch[1]);
    if (!screening) return json({ detail: "Screening not found." }, 404);
    if (
      screening.status === "submitted" ||
      screening.status === "completed" ||
      screening.status === "needs_hr_review"
    ) {
      return json(
        { detail: "Submitted screening answers are immutable; HR review or audited override is required." },
        409
      );
    }
    const previousAnswers = { ...(screening.answers ?? {}) };
    const incoming = (body.answers as Record<string, string>) ?? {};
    const mergedAnswers = { ...previousAnswers, ...incoming };
    screening.answers = mergedAnswers;
    const submit = body.submit === true;
    if (submit) {
      const missingRequired = screening.questions.some(
        (q) => q.required && !String(mergedAnswers[q.id] ?? "").trim(),
      );
      if (missingRequired) {
        screening.status = "incomplete";
      } else {
        screening.status = "submitted";
        screening.submitted_at = new Date().toISOString();
      }
    } else {
      screening.status = "in_progress";
    }
    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "screening",
      entity_id: screening.id,
      application_id: screening.application_id,
      action: submit ? "responses_submitted" : "responses_saved",
      actor_name: user.fullName,
      actor_role: user.role,
      reason: submit
        ? "Candidate submitted screening responses (verbatim answers preserved)."
        : "Candidate saved screening progress.",
      before_state: { answers: previousAnswers },
      after_state: { status: screening.status, answers: mergedAnswers },
      created_at: new Date().toISOString(),
    });
    return json({ success: true, status: screening.status, screening_id: screening.id });
  }

  const screeningGetMatch = pathname.match(/^\/screenings\/([^/]+)$/);
  if (screeningGetMatch && method === "GET") {
    const screening = store.screenings.find((s) => s.id === screeningGetMatch[1]);
    if (!screening) return json({ detail: "Screening not found." }, 404);
    return json({
      screening_id: screening.id,
      status: screening.status,
      questions: screening.questions,
      answers: screening.answers,
      evaluation: screening.evaluation,
      hr_override: screening.hr_override ?? null,
    });
  }

  // 8. /candidates
  if (pathname === "/candidates" && method === "GET") {
    const candidates = store.users
      .filter((u) => u.role === "candidate")
      .map((cand) => {
        const candApps = store.applications
          .filter((a) => a.candidate_id === cand.id)
          .map((a) => {
            const job = store.jobs.find((j) => j.id === a.job_id);
            return {
              id: a.id,
              status: a.status,
              applied_at: a.applied_at,
              updated_at: a.updated_at,
              job_id: a.job_id,
              job_title: job?.title ?? "Hospital Role",
              department: job?.department ?? null,
            };
          });
        return {
          id: cand.id,
          full_name: cand.fullName,
          email: cand.email,
          phone: cand.phone,
          qualifications: cand.qualifications ?? null,
          experience_years: cand.experienceYears ?? null,
          applications: candApps,
        };
      });
    return json({ data: candidates, total: candidates.length });
  }

  const candidateMatch = pathname.match(/^\/candidates\/([^/]+)$/);
  if (candidateMatch) {
    const cand = store.users.find((u) => u.id === candidateMatch[1] && u.role === "candidate");
    if (!cand) return json({ detail: "Candidate not found." }, 404);

    if (method === "GET") {
      const candApps = store.applications.filter((a) => a.candidate_id === cand.id);
      const appIds = new Set(candApps.map((a) => a.id));
      const candResumes = store.resumes.filter((r) => appIds.has(r.application_id));
      const latestResume = candResumes[0] ?? null;
      const candInterviews = store.interviews
        .filter((i) => appIds.has(i.application_id))
        .map((i) => {
          const app = candApps.find((a) => a.id === i.application_id);
          const job = store.jobs.find((j) => j.id === app?.job_id);
          return {
            id: i.id,
            interview_round: i.interview_round,
            scheduled_at: i.scheduled_at,
            interview_mode: i.interview_mode,
            interview_status: i.interview_status,
            duration_minutes: i.duration_minutes,
            job_title: job?.title ?? "Hospital Vacancy",
          };
        });

      return json({
        id: cand.id,
        full_name: cand.fullName,
        email: cand.email,
        phone: cand.phone,
        created_at: cand.createdAt,
        applications: candApps.map((a) => {
          const job = store.jobs.find((j) => j.id === a.job_id);
          return {
            id: a.id,
            job_id: a.job_id,
            status: a.status,
            applied_at: a.applied_at,
            job_title: job?.title ?? "Hospital Vacancy",
            match_score: a.match_score,
          };
        }),
        resume_profile: latestResume
          ? {
              extracted_json: latestResume.extracted_json,
              warnings: latestResume.warnings,
              processed_at: latestResume.processed_at,
              filename: latestResume.filename,
              status: latestResume.status,
            }
          : null,
        resume_history: candResumes.map((r) => ({
          id: r.id,
          application_id: r.application_id,
          filename: r.filename,
          status: r.status,
          size_bytes: r.size_bytes,
          uploaded_at: r.uploaded_at,
          processed_at: r.processed_at,
          warnings: r.warnings,
        })),
        interviews: candInterviews,
        hr_notes: store.hrNotes.filter((n) => n.candidate_id === cand.id),
        skills: store.skillsByCandidate[cand.id] ?? [],
      });
    }

    if (method === "PATCH") {
      if (typeof body.notes === "string" && body.notes.trim()) {
        store.hrNotes.unshift({
          id: crypto.randomUUID(),
          candidate_id: cand.id,
          action: "hr_note_added",
          after_state: { note: body.notes.trim() },
          reason: body.notes.trim(),
          created_at: new Date().toISOString(),
        });
      }
      if (Array.isArray(body.skill_decisions)) {
        const list = store.skillsByCandidate[cand.id] ?? [];
        for (const dec of body.skill_decisions as Array<{ skill_name?: string; status?: "verified" | "rejected" }>) {
          const skill = list.find(
            (s) => s.display_name.toLowerCase() === String(dec.skill_name ?? "").toLowerCase(),
          );
          if (skill && (dec.status === "verified" || dec.status === "rejected")) {
            skill.verification_status = dec.status;
            skill.verified_by = user.fullName;
            skill.verified_at = new Date().toISOString();
          }
        }
      }
      return json({ success: true });
    }
  }

  // 9. /interviews
  if (pathname === "/interviews") {
    if (method === "GET") {
      const appFilter = url.searchParams.get("application_id");
      const list = store.interviews
        .filter((i) => {
          const app = store.applications.find((a) => a.id === i.application_id);
          if (!app) return false;
          if (!isHrRole(user.role) && app.candidate_id !== user.id) return false;
          if (appFilter && i.application_id !== appFilter) return false;
          return true;
        })
        .map((i) => {
          const app = store.applications.find((a) => a.id === i.application_id);
          const job = store.jobs.find((j) => j.id === app?.job_id);
          const cand = store.users.find((u) => u.id === app?.candidate_id);
          const reminders = store.interviewReminders.filter((r) => r.interview_id === i.id);
          const history = store.interviewHistory.filter((h) => h.interview_id === i.id);
          return {
            ...i,
            timezone: i.timezone ?? "Asia/Kolkata",
            job_title: job?.title ?? "Hospital Vacancy",
            candidate_name: cand?.fullName ?? "Candidate",
            reminders,
            history,
          };
        });
      return json({ data: list, total: list.length });
    }

    if (method === "POST") {
      if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
      const scheduledAt = String(body.scheduled_at ?? new Date().toISOString());
      const durationMinutes = Number(body.duration_minutes ?? 30);
      const overlap = hasInterviewOverlap(store, scheduledAt, durationMinutes);
      if (overlap) {
        return json(
          {
            detail: `Scheduling conflict: "${overlap.interview_round}" is already booked at ${new Date(overlap.scheduled_at).toLocaleString()} (${overlap.duration_minutes} mins).`,
          },
          409
        );
      }

      const nowIso = new Date().toISOString();
      const interview: MockInterview = {
        id: crypto.randomUUID(),
        application_id: String(body.application_id ?? ""),
        interview_round: String(body.interview_round ?? "Panel Interview"),
        scheduled_at: scheduledAt,
        duration_minutes: durationMinutes,
        timezone: typeof body.timezone === "string" && body.timezone.trim() ? body.timezone.trim() : "Asia/Kolkata",
        interview_mode: (body.interview_mode as MockInterview["interview_mode"]) ?? "online",
        meeting_link: typeof body.meeting_link === "string" ? body.meeting_link : null,
        location: typeof body.location === "string" ? body.location : null,
        candidate_message: typeof body.candidate_message === "string" ? body.candidate_message : null,
        interview_status: "scheduled",
        created_at: nowIso,
      };
      store.interviews.unshift(interview);
      const reminders = syncInterviewReminders(store, interview);
      const ivApp = store.applications.find((a) => a.id === interview.application_id);
      const ivJob = store.jobs.find((j) => j.id === ivApp?.job_id);
      const ivCand = store.users.find((u) => u.id === ivApp?.candidate_id);
      const ivWhen = new Date(interview.scheduled_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
      if (ivApp?.candidate_id) {
        pushAppNotification(
          store,
          { candidateUserId: ivApp.candidate_id },
          "interview_scheduled",
          `Interview scheduled for ${ivJob?.title ?? "your application"}`,
          `${interview.interview_round} on ${ivWhen} (${interview.interview_mode}). Check Interviews for details.`,
          interview.id
        );
      }
      pushAppNotification(
        store,
        "hr",
        "interview_scheduled",
        `Interview scheduled: ${ivCand?.fullName ?? "Candidate"} (${ivJob?.title ?? "Vacancy"})`,
        `${interview.interview_round} on ${ivWhen} (${interview.interview_mode}).`,
        interview.id
      );
      store.interviewHistory.unshift({
        id: crypto.randomUUID(),
        interview_id: interview.id,
        application_id: interview.application_id,
        event_type: "booked",
        actor_name: user.fullName,
        details: `Booked ${interview.interview_round} (${interview.interview_mode}, ${interview.duration_minutes} mins, ${interview.timezone}).`,
        scheduled_at: interview.scheduled_at,
        created_at: nowIso,
      });
      store.auditLogs.unshift({
        id: crypto.randomUUID(),
        entity_type: "interview",
        entity_id: interview.id,
        application_id: interview.application_id,
        action: "interview_booked",
        actor_name: user.fullName,
        actor_role: user.role,
        reason: `Scheduled ${interview.interview_round} with 24h and 1h reminders.`,
        after_state: { scheduled_at: interview.scheduled_at, reminders_count: reminders.length },
        created_at: nowIso,
      });

      const app = store.applications.find((a) => a.id === interview.application_id);
      if (app) {
        app.status = "interview_scheduled";
        app.updated_at = nowIso;
      }
      return json({ success: true, interview_id: interview.id, reminders }, 201);
    }
  }

  const interviewPatchMatch = pathname.match(/^\/interviews\/([^/]+)$/);
  if (interviewPatchMatch && method === "PATCH") {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const interview = store.interviews.find((i) => i.id === interviewPatchMatch[1]);
    if (!interview) return json({ detail: "Interview not found." }, 404);

    const nextScheduledAt =
      typeof body.scheduled_at === "string" ? body.scheduled_at : interview.scheduled_at;
    const nextDuration =
      body.duration_minutes !== undefined ? Number(body.duration_minutes) : interview.duration_minutes;
    const nextStatus =
      typeof body.interview_status === "string" ? body.interview_status : interview.interview_status;

    if (nextStatus === "scheduled" && ("scheduled_at" in body || "duration_minutes" in body)) {
      const overlap = hasInterviewOverlap(store, nextScheduledAt, nextDuration, interview.id);
      if (overlap) {
        return json(
          {
            detail: `Scheduling conflict: "${overlap.interview_round}" already occupies that slot.`,
          },
          409
        );
      }
    }

    const oldScheduled = interview.scheduled_at;
    const fields = [
      "interview_round",
      "scheduled_at",
      "duration_minutes",
      "timezone",
      "interview_mode",
      "meeting_link",
      "location",
      "candidate_message",
      "interview_status",
    ] as const;
    for (const f of fields) {
      if (f in body) {
        (interview as unknown as Record<string, unknown>)[f] = body[f];
      }
    }

    const reminders = syncInterviewReminders(store, interview);
    const nowIso = new Date().toISOString();
    const eventType: MockInterviewHistoryEntry["event_type"] =
      interview.interview_status === "cancelled"
        ? "cancelled"
        : interview.interview_status === "completed"
          ? "completed"
          : interview.interview_status === "no_show"
            ? "no_show"
            : oldScheduled !== interview.scheduled_at
              ? "rescheduled"
              : "booked";

    store.interviewHistory.unshift({
      id: crypto.randomUUID(),
      interview_id: interview.id,
      application_id: interview.application_id,
      event_type: eventType,
      actor_name: user.fullName,
      details:
        typeof body.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : `Interview ${eventType} (${interview.interview_round}).`,
      scheduled_at: interview.scheduled_at,
      created_at: nowIso,
    });
    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "interview",
      entity_id: interview.id,
      application_id: interview.application_id,
      action: `interview_${eventType}`,
      actor_name: user.fullName,
      actor_role: user.role,
      reason:
        typeof body.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : `Interview ${eventType}.`,
      after_state: { status: interview.interview_status, scheduled_at: interview.scheduled_at },
      created_at: nowIso,
    });

      return json({
        success: true,
        interview: {
          ...interview,
          reminders,
          history: store.interviewHistory.filter((h) => h.interview_id === interview.id),
        },
      });
    }

  // /interviews/slots & /interviews/slots/:slotId/book
  if (pathname === "/interviews/slots") {
    if (method === "GET") {
      const appFilter = url.searchParams.get("application_id");
      const list = store.interviewSlots
        .filter((s) => {
          const app = store.applications.find((a) => a.id === s.application_id);
          if (!app) return false;
          if (!isHrRole(user.role) && app.candidate_id !== user.id) return false;
          if (appFilter && s.application_id !== appFilter) return false;
          return true;
        })
        .map((s) => {
          const app = store.applications.find((a) => a.id === s.application_id);
          const job = store.jobs.find((j) => j.id === app?.job_id);
          const cand = store.users.find((u) => u.id === app?.candidate_id);
          return {
            ...s,
            job_title: job?.title ?? "Hospital Vacancy",
            department: job?.department ?? null,
            candidate_name: cand?.fullName ?? "Candidate",
          };
        });
      return json({ slots: list });
    }

    if (method === "POST") {
      if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
      const applicationId = String(body.application_id ?? "");
      const app = store.applications.find((a) => a.id === applicationId);
      if (!app) return json({ detail: "Application not found." }, 404);
      const rawSlots = Array.isArray(body.slots) ? (body.slots as Array<Record<string, unknown>>) : [];
      if (rawSlots.length === 0) {
        return json({ detail: "Provide at least one interview slot." }, 422);
      }
      const nowIso = new Date().toISOString();
      const created: MockInterviewSlot[] = [];
      for (const item of rawSlots) {
        const scheduledAt = String(item.scheduled_at ?? "");
        const parsedTime = Date.parse(scheduledAt);
        if (Number.isNaN(parsedTime) || parsedTime <= Date.now()) {
          return json({ detail: "All proposed slots must be in the future." }, 422);
        }
        const mode = (item.interview_mode as MockInterviewSlot["interview_mode"]) ?? "online";
        const link = typeof item.meeting_link === "string" ? item.meeting_link.trim() : null;
        const location = typeof item.location === "string" ? item.location.trim() : null;
        if (mode === "online" && (!link || !link.toLowerCase().startsWith("https://"))) {
          return json({ detail: "Online interview slots require an HTTPS meeting link." }, 422);
        }
        if (mode === "onsite" && !location) {
          return json({ detail: "Onsite interview slots require a location." }, 422);
        }
        const slot: MockInterviewSlot = {
          id: crypto.randomUUID(),
          application_id: applicationId,
          interview_round: String(item.interview_round ?? "Technical & Clinical Interview"),
          scheduled_at: new Date(parsedTime).toISOString(),
          duration_minutes: Number(item.duration_minutes ?? 45),
          timezone: typeof item.timezone === "string" && item.timezone.trim() ? item.timezone.trim() : "Asia/Kolkata",
          interview_mode: mode,
          meeting_link: link,
          location,
          candidate_message: typeof item.candidate_message === "string" ? item.candidate_message.trim() : null,
          status: "available",
          booked_interview_id: null,
          created_at: nowIso,
        };
        store.interviewSlots.unshift(slot);
        created.push(slot);
      }
      store.auditLogs.unshift({
        id: crypto.randomUUID(),
        entity_type: "interview",
        entity_id: applicationId,
        application_id: applicationId,
        action: "interview_slots_proposed",
        actor_name: user.fullName,
        actor_role: user.role,
        reason: `Proposed ${created.length} interview slot(s) for candidate selection.`,
        after_state: { slot_count: created.length },
        created_at: nowIso,
      });
      const propApp = store.applications.find((a) => a.id === applicationId);
      const propJob = store.jobs.find((j) => j.id === propApp?.job_id);
      if (propApp?.candidate_id) {
        pushAppNotification(
          store,
          { candidateUserId: propApp.candidate_id },
          "slot_proposed",
          `Interview slots proposed for ${propJob?.title ?? "your application"}`,
          `HR proposed ${created.length} interview slot(s). Open Interviews to choose your preferred time.`,
          applicationId
        );
      }
      return json({ success: true, slots: created }, 201);
    }
  }

  const slotBookMatch = pathname.match(/^\/interviews\/slots\/([^/]+)\/book$/);
  if (slotBookMatch && method === "POST") {
    const slot = store.interviewSlots.find((s) => s.id === slotBookMatch[1]);
    if (!slot) return json({ detail: "Proposed slot not found." }, 404);
    const app = store.applications.find((a) => a.id === slot.application_id);
    if (!app) return json({ detail: "Application not found." }, 404);
    if (!isHrRole(user.role) && app.candidate_id !== user.id) {
      return json({ detail: "You are not authorized to book this interview slot." }, 403);
    }
    if (slot.status !== "available") {
      return json({ detail: "This interview slot is no longer available." }, 409);
    }
    const overlap = hasInterviewOverlap(store, slot.scheduled_at, slot.duration_minutes);
    if (overlap) {
      return json(
        {
          detail: `Slot conflict: "${overlap.interview_round}" is already booked during that time window.`,
        },
        409
      );
    }
    const nowIso = new Date().toISOString();
    const interview: MockInterview = {
      id: crypto.randomUUID(),
      application_id: slot.application_id,
      interview_round: slot.interview_round,
      scheduled_at: slot.scheduled_at,
      duration_minutes: slot.duration_minutes,
      timezone: slot.timezone,
      interview_mode: slot.interview_mode,
      meeting_link: slot.meeting_link,
      location: slot.location,
      candidate_message: slot.candidate_message,
      interview_status: "scheduled",
      created_at: nowIso,
    };
    store.interviews.unshift(interview);
    slot.status = "booked";
    slot.booked_interview_id = interview.id;
    for (const sibling of store.interviewSlots) {
      if (sibling.application_id === slot.application_id && sibling.id !== slot.id && sibling.status === "available") {
        sibling.status = "expired";
      }
    }
    const reminders = syncInterviewReminders(store, interview);
    const bookedJob = store.jobs.find((j) => j.id === app.job_id);
    const bookedCand = store.users.find((u) => u.id === app.candidate_id);
    const bookedWhen = new Date(interview.scheduled_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    pushAppNotification(
      store,
      { candidateUserId: app.candidate_id },
      "interview_scheduled",
      `Interview confirmed for ${bookedJob?.title ?? "your application"}`,
      `${interview.interview_round} confirmed for ${bookedWhen} (${interview.interview_mode}).`,
      interview.id
    );
    pushAppNotification(
      store,
      "hr",
      "slot_booked",
      `Interview confirmed: ${bookedCand?.fullName ?? "Candidate"} (${bookedJob?.title ?? "Vacancy"})`,
      `${interview.interview_round} confirmed for ${bookedWhen} (${interview.interview_mode}).`,
      interview.id
    );
    store.interviewHistory.unshift({
      id: crypto.randomUUID(),
      interview_id: interview.id,
      application_id: interview.application_id,
      event_type: "booked",
      actor_name: user.fullName,
      details: `Confirmed proposed slot for ${interview.interview_round} (${interview.interview_mode}, ${interview.duration_minutes} mins, ${interview.timezone}).`,
      scheduled_at: interview.scheduled_at,
      created_at: nowIso,
    });
    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      entity_type: "interview",
      entity_id: interview.id,
      application_id: interview.application_id,
      action: "interview_slot_booked",
      actor_name: user.fullName,
      actor_role: user.role,
      reason: "Confirmed proposed interview slot with automated 24h and 1h reminders.",
      after_state: { slot_id: slot.id, scheduled_at: interview.scheduled_at },
      created_at: nowIso,
    });
    app.status = "interview_scheduled";
    app.updated_at = nowIso;
    return json({ success: true, interview_id: interview.id, slot_id: slot.id, interview, reminders }, 201);
  }

  // /interviews/:id/feedback
  const interviewFeedbackMatch = pathname.match(/^\/interviews\/([^/]+)\/feedback$/);
  if (interviewFeedbackMatch) {
    if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
    const interview = store.interviews.find((i) => i.id === interviewFeedbackMatch[1]);
    if (!interview) return json({ detail: "Interview not found." }, 404);

    if (method === "GET") {
      const fb = store.interviewFeedback.find((f) => f.interview_id === interview.id) ?? null;
      if (!fb) return json({ detail: "Feedback not found for this interview." }, 404);
      return json(fb);
    }

    if (method === "POST") {
      const overall = Number(body.overall_rating);
      if (!Number.isFinite(overall) || overall < 1 || overall > 5) {
        return json({ detail: "Overall rating must be between 1 and 5." }, 422);
      }
      const nowIso = new Date().toISOString();
      const entry: MockInterviewFeedback = {
        id: crypto.randomUUID(),
        interview_id: interview.id,
        application_id: interview.application_id,
        interviewer_name: user.fullName,
        overall_rating: Math.round(overall),
        technical_score: body.technical_score != null && body.technical_score !== "" ? Number(body.technical_score) : null,
        communication_score: body.communication_score != null && body.communication_score !== "" ? Number(body.communication_score) : null,
        job_readiness_score: body.culture_fit_score != null && body.culture_fit_score !== "" ? Number(body.culture_fit_score) : null,
        strengths: typeof body.strengths === "string" && body.strengths.trim() ? body.strengths.trim() : null,
        concerns: typeof body.concerns === "string" && body.concerns.trim() ? body.concerns.trim() : null,
        recommendation: typeof body.recommendation === "string" && body.recommendation.trim() ? body.recommendation.trim() : "undecided",
        detailed_notes: typeof body.detailed_notes === "string" && body.detailed_notes.trim() ? body.detailed_notes.trim() : null,
        submitted_at: nowIso,
      };
      const existingIdx = store.interviewFeedback.findIndex((f) => f.interview_id === interview.id);
      if (existingIdx >= 0) {
        store.interviewFeedback[existingIdx] = entry;
      } else {
        store.interviewFeedback.unshift(entry);
      }
      store.auditLogs.unshift({
        id: crypto.randomUUID(),
        entity_type: "interview",
        entity_id: interview.id,
        application_id: interview.application_id,
        action: "interview_feedback_recorded",
        actor_name: user.fullName,
        actor_role: user.role,
        reason: `Recorded structured interview feedback (rating ${entry.overall_rating}/5, recommendation: ${entry.recommendation}).`,
        after_state: { overall_rating: entry.overall_rating, recommendation: entry.recommendation },
        created_at: nowIso,
      });
      return json({ success: true, feedback_id: entry.id, feedback: entry }, 201);
    }
  }

  // 9b. Unified /notifications for both Candidates and HR
  if (pathname === "/notifications" && method === "GET") {
    const items = filterUserNotifications(store, user);
    const unreadCount = items.filter((n) => !n.is_read).length;
    return json({ success: true, notifications: items, unreadCount });
  }
  if (pathname === "/notifications/unread-count" && method === "GET") {
    const items = filterUserNotifications(store, user);
    return json({ count: items.filter((n) => !n.is_read).length });
  }
  if (pathname === "/notifications/read-all" && method === "POST") {
    const allowedIds = new Set(filterUserNotifications(store, user).map((n) => n.id));
    for (const n of store.notifications) {
      if (allowedIds.has(n.id)) n.is_read = true;
    }
    return json({ success: true, marked_read: true });
  }
  const notifReadMatch = pathname.match(/^\/notifications\/([^/]+)\/read$/);
  if (notifReadMatch && method === "PATCH") {
    const allowedIds = new Set(filterUserNotifications(store, user).map((n) => n.id));
    if (allowedIds.has(notifReadMatch[1])) {
      const target = store.notifications.find((n) => n.id === notifReadMatch[1]);
      if (target) target.is_read = true;
    }
    return json({ success: true, marked_read: true });
  }

  // 10. /support
  if (pathname === "/support/team" && method === "GET") {
    const team = store.users
      .filter((u) => isHrRole(u.role))
      .map((u) => ({ user_id: u.id, full_name: u.fullName, role: u.role }));
    return json({ success: true, team });
  }

  if (pathname === "/support/notifications") {
    if (method === "GET") {
      const items = filterUserNotifications(store, user);
      const unreadCount = items.filter((n) => !n.is_read).length;
      return json({ success: true, notifications: items, unreadCount });
    }
    if (method === "PATCH") {
      const allowedIds = new Set(filterUserNotifications(store, user).map((n) => n.id));
      if (body.markAll || body.markAllRead) {
        for (const n of store.notifications) {
          if (allowedIds.has(n.id)) n.is_read = true;
        }
      } else if (typeof body.notificationId === "string" && allowedIds.has(body.notificationId)) {
        const n = store.notifications.find((item) => item.id === body.notificationId);
        if (n) n.is_read = true;
      }
      return json({ success: true });
    }
  }

  const supportHistMatch = pathname.match(/^\/support\/([^/]+)\/history$/);
  if (supportHistMatch && method === "GET") {
    return json({
      success: true,
      history: store.supportHistory[supportHistMatch[1]] ?? [],
    });
  }

  if (pathname === "/support") {
    if (method === "GET") {
      const list = isHrRole(user.role)
        ? store.supportRequests
        : store.supportRequests.filter((r) => r.requester_id === user.id);
      return json({ success: true, total: list.length, supportRequests: list });
    }
    if (method === "POST") {
      const subject = String(body.subject ?? "").trim();
      const description = String(body.description ?? "").trim();
      if (subject.length < 5 || subject.length > 150) {
        return json({ detail: "Subject must contain 5 to 150 characters." }, 422);
      }
      if (description.length < 10 || description.length > 5000) {
        return json({ detail: "Description must contain 10 to 5,000 characters." }, 422);
      }
      const nowIso = new Date().toISOString();
      const req: MockSupportRequest = {
        id: crypto.randomUUID(),
        category: String(body.category ?? "other"),
        subject,
        description,
        priority: (["low", "normal", "high", "urgent"].includes(String(body.priority))
          ? String(body.priority)
          : "normal") as MockSupportRequest["priority"],
        status: "open",
        requester_role: user.role,
        requester_id: user.id,
        assigned_to: null,
        resolution_note: null,
        created_at: nowIso,
        updated_at: nowIso,
        resolved_at: null,
      };
      store.supportRequests.unshift(req);
      store.supportHistory[req.id] = [];
      pushAppNotification(
        store,
        "hr",
        "support_request",
        `New support request: ${subject.slice(0, 100)}`,
        `${user.fullName} (${user.role}): ${description.slice(0, 220)}`,
        req.id
      );
      return json({ success: true, support_request_id: req.id, supportRequest: req }, 201);
    }
    if (method === "PATCH") {
      if (!isHrRole(user.role)) return json({ detail: "HR role required." }, 403);
      const id = String(body.requestId ?? body.id ?? "");
      const req = store.supportRequests.find((r) => r.id === id);
      if (!req) return json({ detail: "Support request not found." }, 404);

      const oldStatus = req.status;
      const oldAssignee = store.users.find((u) => u.id === req.assigned_to)?.fullName ?? null;

      if (typeof body.status === "string") {
        req.status = body.status as MockSupportRequest["status"];
        if (req.status === "resolved") req.resolved_at = new Date().toISOString();
      }
      if ("assignedTo" in body || "assigned_to" in body) {
        const nextAssignee = (body.assignedTo ?? body.assigned_to) as string | null;
        req.assigned_to = nextAssignee || null;
      }
      let noteChanged = false;
      if ("resolutionNote" in body || "resolution_note" in body) {
        const nextNote = (body.resolutionNote ?? body.resolution_note) as string | null;
        noteChanged = nextNote !== req.resolution_note;
        req.resolution_note = nextNote ?? null;
      }
      req.updated_at = new Date().toISOString();

      const newAssignee = store.users.find((u) => u.id === req.assigned_to)?.fullName ?? null;
      const entry: MockSupportAuditEntry = {
        action:
          oldStatus !== req.status && oldAssignee !== newAssignee
            ? "status_and_assignment_updated"
            : oldStatus !== req.status
              ? "status_updated"
              : oldAssignee !== newAssignee
                ? "assignment_updated"
                : "resolution_note_updated",
        old_status: oldStatus,
        new_status: req.status,
        old_assignee_name: oldAssignee,
        new_assignee_name: newAssignee,
        changed_by_name: user.fullName,
        changed_by_role: user.role,
        resolution_note_changed: noteChanged,
        changed_at: req.updated_at,
      };
      store.supportHistory[req.id] = [entry, ...(store.supportHistory[req.id] ?? [])];
      if (req.requester_id && req.requester_id !== user.id) {
        pushAppNotification(
          store,
          { candidateUserId: req.requester_id },
          "support_update",
          `HR updated your support request: ${req.subject.slice(0, 80)}`,
          `Status: ${req.status.replace(/_/g, " ")}${req.resolution_note ? ` — ${req.resolution_note.slice(0, 180)}` : ""}`,
          req.id
        );
      }
      return json({ success: true, supportRequest: req });
    }
  }

  // 11. /chat & /chat/conversations
  if (pathname === "/chat/conversations") {
    if (method === "GET") {
      const archived = url.searchParams.get("archived") === "true";
      const list = store.conversations
        .filter((c) => c.user_id === user.id && (archived ? Boolean(c.archived_at) : !c.archived_at))
        .map(({ messages: _m, ...rest }) => {
          void _m;
          return rest;
        });
      return json({ success: true, conversations: list });
    }
    if (method === "POST") {
      const nowIso = new Date().toISOString();
      const conv: MockConversation = {
        id: crypto.randomUUID(),
        user_id: user.id,
        title: typeof body.title === "string" && body.title.trim() ? body.title.trim() : "New Conversation",
        created_at: nowIso,
        updated_at: nowIso,
        last_message_at: null,
        is_pinned: false,
        archived_at: null,
        messages: [],
      };
      store.conversations.unshift(conv);
      return json({ success: true, conversation: conv }, 201);
    }
  }

  const convRegenMatch = pathname.match(/^\/chat\/conversations\/([^/]+)\/regenerate$/);
  if (convRegenMatch && method === "POST") {
    const conv = store.conversations.find((c) => c.id === convRegenMatch[1] && c.user_id === user.id);
    if (!conv) return json({ detail: "Conversation not found." }, 404);
    const lastUser = [...conv.messages].reverse().find((m) => m.role === "user");
    const promptMessage = lastUser?.content ?? "Help me";
    const fallback = buildChatReply(store, user, promptMessage);
    const priorHistory = conv.messages
      .filter((m) => m.id !== lastUser?.id)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));
    const llmResult = await generateLlmChatReply({
      role: user.role,
      databaseContext: buildDatabaseContextForLlm(store, user),
      history: priorHistory,
      message: promptMessage,
    });
    const finalReply = llmResult?.reply ?? fallback.reply;
    const finalProvider = llmResult?.provider ?? "deterministic";
    const finalLatency = llmResult?.latencyMs ?? 42;

    const nowIso = new Date().toISOString();
    const msgId = crypto.randomUUID();
    if (conv.messages[conv.messages.length - 1]?.role === "assistant") {
      conv.messages[conv.messages.length - 1] = {
        id: msgId,
        role: "assistant",
        content: finalReply,
        created_at: nowIso,
      };
    } else {
      conv.messages.push({ id: msgId, role: "assistant", content: finalReply, created_at: nowIso });
    }
    conv.updated_at = nowIso;
    conv.last_message_at = nowIso;
    return json({
      conversation_id: conv.id,
      message_id: msgId,
      reply: finalReply,
      intent: fallback.intent,
      suggestions: fallback.suggestions,
      provider: finalProvider,
      latency_ms: finalLatency,
    });
  }

  const convActionsMatch = pathname.match(/^\/chat\/conversations\/([^/]+)\/actions$/);
  if (convActionsMatch && method === "PATCH") {
    const conv = store.conversations.find((c) => c.id === convActionsMatch[1] && c.user_id === user.id);
    if (!conv) return json({ detail: "Conversation not found." }, 404);
    if (typeof body.title === "string") conv.title = body.title.trim();
    if (typeof body.archived === "boolean") {
      conv.archived_at = body.archived ? new Date().toISOString() : null;
    }
    conv.updated_at = new Date().toISOString();
    return json({ success: true, conversation: conv });
  }

  const convPinMatch = pathname.match(/^\/chat\/conversations\/([^/]+)\/pin$/);
  if (convPinMatch && method === "PATCH") {
    const conv = store.conversations.find((c) => c.id === convPinMatch[1] && c.user_id === user.id);
    if (!conv) return json({ detail: "Conversation not found." }, 404);
    conv.is_pinned = body.is_pinned === true;
    return json({ success: true, conversation: conv });
  }

  const convDetailMatch = pathname.match(/^\/chat\/conversations\/([^/]+)$/);
  if (convDetailMatch) {
    const idx = store.conversations.findIndex((c) => c.id === convDetailMatch[1] && c.user_id === user.id);
    if (idx === -1) return json({ detail: "Conversation not found." }, 404);
    if (method === "GET") {
      return json({
        success: true,
        conversation: store.conversations[idx],
        messages: store.conversations[idx].messages,
      });
    }
    if (method === "DELETE") {
      store.conversations.splice(idx, 1);
      return json({ success: true });
    }
  }

  if (pathname === "/chat" && method === "POST") {
    const message = String(body.message ?? "").trim();
    const convId = typeof body.conversation_id === "string" ? body.conversation_id : null;
    const nowIso = new Date().toISOString();

    let conv = convId ? store.conversations.find((c) => c.id === convId && c.user_id === user.id) : undefined;
    if (!conv) {
      conv = {
        id: crypto.randomUUID(),
        user_id: user.id,
        title: message.slice(0, 48) || "New Conversation",
        created_at: nowIso,
        updated_at: nowIso,
        last_message_at: nowIso,
        is_pinned: false,
        archived_at: null,
        messages: [],
      };
      store.conversations.unshift(conv);
    }

    const priorHistory = conv.messages
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    conv.messages.push({
      id: crypto.randomUUID(),
      role: "user",
      content: message,
      created_at: nowIso,
    });

    const fallback = buildChatReply(store, user, message);
    const llmResult = await generateLlmChatReply({
      role: user.role,
      databaseContext: buildDatabaseContextForLlm(store, user),
      history: priorHistory,
      message,
    });
    const finalReply = llmResult?.reply ?? fallback.reply;
    const finalProvider = llmResult?.provider ?? "deterministic";
    const finalLatency = llmResult?.latencyMs ?? 48;

    const assistantMsgId = crypto.randomUUID();
    conv.messages.push({
      id: assistantMsgId,
      role: "assistant",
      content: finalReply,
      created_at: nowIso,
    });
    conv.updated_at = nowIso;
    conv.last_message_at = nowIso;

    return json({
      conversation_id: conv.id,
      message_id: assistantMsgId,
      reply: finalReply,
      intent: fallback.intent,
      suggestions: fallback.suggestions,
      provider: finalProvider,
      latency_ms: finalLatency,
    });
  }

  return json({ detail: `Mock endpoint not implemented: ${method} ${pathname}` }, 404);
}
