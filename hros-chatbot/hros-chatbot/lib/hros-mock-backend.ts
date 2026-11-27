// In-memory mock backend for HROS when the external Python/PostgreSQL API is not connected.

import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";

const MOCK_USERS_PERSIST_PATH = path.join(os.tmpdir(), "hros-mock-users.json");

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

const SEED_IDS = {
  adminUser: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0",
  hrUser: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  hrTeam2: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
  candidate1: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  candidate2: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
  candidateA: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3",
  candidateB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4",
  candidateC: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5",
  job1: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
  job2: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
  job3: "cccccccc-cccc-4ccc-8ccc-ccccccccccc3",
  job4: "cccccccc-cccc-4ccc-8ccc-ccccccccccc4",
  job5: "cccccccc-cccc-4ccc-8ccc-ccccccccccc5",
  app1: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
  app2: "dddddddd-dddd-4ddd-8ddd-ddddddddddd2",
  appA: "dddddddd-dddd-4ddd-8ddd-ddddddddddd3",
  appB: "dddddddd-dddd-4ddd-8ddd-ddddddddddd4",
  appC: "dddddddd-dddd-4ddd-8ddd-ddddddddddd5",
  resume1: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
  resume2: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2",
  resumeA: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3",
  resumeB: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4",
  resumeC: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5",
  template1: "ffffffff-ffff-4fff-8fff-fffffffffff1",
  template2: "ffffffff-ffff-4fff-8fff-fffffffffff2",
  template5: "ffffffff-ffff-4fff-8fff-fffffffffff5",
  screening1: "12121212-1212-4121-8121-121212121212",
  screening2: "12121212-1212-4121-8121-121212121213",
  screeningA: "12121212-1212-4121-8121-121212121214",
  screeningB: "12121212-1212-4121-8121-121212121215",
  interview1: "23232323-2323-4232-8232-232323232323",
  slot1: "78787878-7878-4787-8787-787878787801",
  slot2: "78787878-7878-4787-8787-787878787802",
  slot3: "78787878-7878-4787-8787-787878787803",
  req1: "67676767-6767-4676-8676-676767676761",
  req2: "67676767-6767-4676-8676-676767676762",
  req3: "67676767-6767-4676-8676-676767676763",
  req5: "67676767-6767-4676-8676-676767676765",
  support1: "34343434-3434-4343-8343-343434343434",
  notif1: "45454545-4545-4454-8454-454545454545",
  conv1: "56565656-5656-4565-8565-565656565656",
};

function createSeedStore(): MockStore {
  const now = new Date();
  const daysAgo = (days: number) =>
    new Date(now.getTime() - days * 86400_000).toISOString();
  const daysAhead = (days: number) =>
    new Date(now.getTime() + days * 86400_000).toISOString();
  const dateOnlyAhead = (days: number) =>
    daysAhead(days).slice(0, 10);

  return {
    users: [
      {
        id: SEED_IDS.adminUser,
        email: "admin@hros.demo",
        password: "HrosAdmin123!",
        fullName: "Dr. Meera Krishnan",
        phone: "+91 98765 43200",
        role: "admin",
        jobTitle: "Hospital Admin",
        department: "Hospital Administration",
        createdAt: daysAgo(120),
      },
      {
        id: SEED_IDS.hrUser,
        email: "hr@hros.demo",
        password: "HrosRecruiter123!",
        fullName: "Ananya Sharma",
        phone: "+91 98765 43210",
        role: "hr_manager",
        jobTitle: "HR Manager",
        department: "Human Resources",
        createdAt: daysAgo(90),
      },
      {
        id: SEED_IDS.hrTeam2,
        email: "recruiter@hros.demo",
        password: "HrosRecruiter123!",
        fullName: "Vikram Menon",
        phone: "+91 98765 43211",
        role: "recruiter",
        jobTitle: "Clinical Recruiter",
        department: "Talent Acquisition",
        createdAt: daysAgo(80),
      },
      {
        id: SEED_IDS.candidate1,
        email: "candidate@hros.demo",
        password: "HrosCandidate123!",
        fullName: "Dr. Priya Nair",
        phone: "+91 98111 22334",
        role: "candidate",
        qualifications: "MBBS, MD (General Medicine), ACLS Certified",
        experienceYears: 5,
        location: "Bengaluru, India",
        linkedinUrl: "https://linkedin.com/in/priya-nair-md",
        summary: "Emergency and internal medicine physician with 5 years of acute care and ICU triage experience.",
        createdAt: daysAgo(45),
      },
      {
        id: SEED_IDS.candidate2,
        email: "rohan.kulkarni@example.com",
        password: "HrosCandidate123!",
        fullName: "Rohan Kulkarni",
        phone: "+91 98222 33445",
        role: "candidate",
        qualifications: "B.Sc. Nursing, Critical Care Certification",
        experienceYears: 4,
        location: "Hyderabad, India",
        linkedinUrl: "",
        summary: "ICU registered nurse skilled in ventilator management, hemodynamic monitoring, and sepsis protocols.",
        createdAt: daysAgo(30),
      },
      {
        id: SEED_IDS.candidateA,
        email: "ananya.rao.demo@example.com",
        password: "HrosCandidate123!",
        fullName: "Ananya Rao (Demo Candidate A — Strong)",
        phone: "+91 98333 11101",
        role: "candidate",
        qualifications: "M.Sc. Health Informatics, B.Tech Computer Science",
        experienceYears: 5,
        location: "Bengaluru, India",
        linkedinUrl: "",
        summary: "Clinical data engineer with 5 years building Python, PostgreSQL, HL7/FHIR ETL pipelines and Dockerized hospital analytics.",
        createdAt: daysAgo(10),
      },
      {
        id: SEED_IDS.candidateB,
        email: "vikram.nair.demo@example.com",
        password: "HrosCandidate123!",
        fullName: "Vikram Nair (Demo Candidate B — Partial)",
        phone: "+91 98333 11102",
        role: "candidate",
        qualifications: "B.Tech Information Technology",
        experienceYears: 3.5,
        location: "Chennai, India",
        linkedinUrl: "",
        summary: "Data engineer experienced in Python, SQL, PostgreSQL, and batch ETL workflows; transitioning into healthcare interoperability.",
        createdAt: daysAgo(9),
      },
      {
        id: SEED_IDS.candidateC,
        email: "meera.joshi.demo@example.com",
        password: "HrosCandidate123!",
        fullName: "Meera Joshi (Demo Candidate C — Gap)",
        phone: "+91 98333 11103",
        role: "candidate",
        qualifications: "B.Sc. Statistics",
        experienceYears: 1.5,
        location: "Pune, India",
        linkedinUrl: "",
        summary: "Junior reporting analyst focused on spreadsheet dashboards and hospital occupancy reports.",
        createdAt: daysAgo(8),
      },
    ],
    jobs: [
      {
        id: SEED_IDS.job1,
        title: "Senior ICU Staff Nurse",
        department: "Critical Care",
        description:
          "Lead bedside critical care nursing in our 24-bed medical-surgical ICU, coordinating ventilator weaning and emergency response.",
        qualifications: "B.Sc. Nursing or GNM with active state nursing registration; ACLS/BLS preferred.",
        experience_required: "3+ years in ICU / Critical Care",
        employment_type: "Full-time",
        salary_range: "₹6.5L - ₹9.0L per annum",
        status: "published",
        application_deadline: dateOnlyAhead(30),
        created_at: daysAgo(20),
      },
      {
        id: SEED_IDS.job2,
        title: "Resident Medical Officer (Emergency)",
        department: "Emergency Medicine",
        description:
          "Manage acute emergency triage, stabilization, and multidisciplinary handoffs across rotational hospital shifts.",
        qualifications: "MBBS with valid medical council registration; ACLS/ATLS preferred.",
        experience_required: "2-5 years in Emergency / Acute Care",
        employment_type: "Full-time",
        salary_range: "₹10.0L - ₹14.0L per annum",
        status: "published",
        application_deadline: dateOnlyAhead(25),
        created_at: daysAgo(18),
      },
      {
        id: SEED_IDS.job3,
        title: "Clinical Pharmacist",
        department: "Hospital Pharmacy",
        description:
          "Oversee inpatient medication reconciliation, antimicrobial stewardship, and clinical ward rounds.",
        qualifications: "Pharm.D or M.Pharm (Clinical Pharmacy) with registered pharmacist license.",
        experience_required: "2+ years in hospital pharmacy",
        employment_type: "Full-time",
        salary_range: "₹5.5L - ₹7.5L per annum",
        status: "published",
        application_deadline: dateOnlyAhead(40),
        created_at: daysAgo(12),
      },
      {
        id: SEED_IDS.job4,
        title: "MRI & CT Technologist",
        department: "Radiology & Imaging",
        description:
          "Operate 3T MRI and 128-slice CT scanners with strict patient radiation safety and contrast protocols.",
        qualifications: "B.Sc. Medical Imaging Technology / Radiography.",
        experience_required: "2+ years",
        employment_type: "Full-time",
        salary_range: "₹4.8L - ₹6.5L per annum",
        status: "draft",
        application_deadline: dateOnlyAhead(45),
        created_at: daysAgo(5),
      },
      {
        id: SEED_IDS.job5,
        title: "Clinical Data Engineer",
        department: "Health Informatics & Clinical Analytics",
        description:
          "Design and maintain secure hospital clinical data pipelines using Python, SQL, PostgreSQL, and HL7/FHIR standards for EHR interoperability and quality reporting.",
        qualifications: "B.Tech / M.Sc. in Computer Science, Health Informatics, or equivalent.",
        experience_required: "3+ years in clinical or healthcare data engineering",
        employment_type: "Full-time",
        salary_range: "₹12.0L - ₹18.0L per annum",
        status: "published",
        application_deadline: dateOnlyAhead(35),
        created_at: daysAgo(10),
      },
    ],
    requirementVersions: [
      {
        id: SEED_IDS.req1,
        vacancy_id: SEED_IDS.job1,
        version_number: 1,
        status: "approved",
        mandatory_skills: ["ICU Stabilization", "Ventilator Management", "Sepsis Protocol"],
        preferred_skills: ["Hemodynamic Monitoring", "Patient Triage"],
        min_experience_years: 3,
        qualifications: ["B.Sc. Nursing", "State Nursing Registration"],
        certifications: ["ACLS", "BLS"],
        weights: {
          mandatory_skills: 35,
          preferred_skills: 15,
          experience: 20,
          qualifications: 20,
          certifications: 10,
        },
        approved_by: "Ananya Sharma",
        approved_at: daysAgo(19),
        created_at: daysAgo(20),
        updated_at: daysAgo(19),
      },
      {
        id: SEED_IDS.req2,
        vacancy_id: SEED_IDS.job2,
        version_number: 1,
        status: "approved",
        mandatory_skills: ["Emergency Triage", "Airway Management", "ICU Stabilization"],
        preferred_skills: ["Sepsis Protocol", "Multidisciplinary Handoffs"],
        min_experience_years: 2,
        qualifications: ["MBBS", "Medical Council Registration"],
        certifications: ["ACLS", "ATLS"],
        weights: {
          mandatory_skills: 35,
          preferred_skills: 15,
          experience: 20,
          qualifications: 20,
          certifications: 10,
        },
        approved_by: "Ananya Sharma",
        approved_at: daysAgo(17),
        created_at: daysAgo(18),
        updated_at: daysAgo(17),
      },
      {
        id: SEED_IDS.req3,
        vacancy_id: SEED_IDS.job3,
        version_number: 1,
        status: "approved",
        mandatory_skills: ["Medication Reconciliation", "Antimicrobial Stewardship"],
        preferred_skills: ["Clinical Ward Rounds"],
        min_experience_years: 2,
        qualifications: ["Pharm.D", "M.Pharm"],
        certifications: ["Registered Pharmacist License"],
        weights: {
          mandatory_skills: 35,
          preferred_skills: 15,
          experience: 20,
          qualifications: 20,
          certifications: 10,
        },
        approved_by: "Dr. Meera Krishnan",
        approved_at: daysAgo(11),
        created_at: daysAgo(12),
        updated_at: daysAgo(11),
      },
      {
        id: SEED_IDS.req5,
        vacancy_id: SEED_IDS.job5,
        version_number: 1,
        status: "approved",
        mandatory_skills: ["Python", "SQL", "PostgreSQL", "FHIR"],
        preferred_skills: ["HL7", "ETL", "Docker"],
        min_experience_years: 3,
        qualifications: ["B.Tech", "M.Sc. Health Informatics"],
        certifications: ["HIPAA Compliance"],
        weights: {
          mandatory_skills: 45,
          preferred_skills: 15,
          experience: 20,
          qualifications: 10,
          certifications: 10,
        },
        approved_by: "Ananya Sharma",
        approved_at: daysAgo(9),
        created_at: daysAgo(10),
        updated_at: daysAgo(9),
      },
    ],
    applications: [
      {
        id: SEED_IDS.app1,
        job_id: SEED_IDS.job2,
        candidate_id: SEED_IDS.candidate1,
        status: "interview_scheduled",
        applied_at: daysAgo(7),
        updated_at: daysAgo(2),
        match_score: 91,
        match_stale: false,
        requirement_version_id: SEED_IDS.req2,
        algorithm_version: "hros-deterministic-matcher-v2.1",
        match_calculated_at: daysAgo(6),
        component_scores: {
          requirements_covered: 4,
          requirements_earned_weight: 91,
          requirements_total_weight: 100,
          qualifications: 95,
          experience: 90,
          clinical_skills: 88,
          vector_similarity: {
            similarity: 0.89,
            provider: "hros-local-matcher",
            embedding_model: "clinical-role-v1",
          },
        },
        gaps: {
          matched: [
            { requirement: "MBBS & Medical Council Registration", type: "mandatory", weight: 20, match_type: "exact", reason: "Verified in resume qualifications" },
            { requirement: "ACLS Certification", type: "certification", weight: 10, match_type: "exact", reason: "Listed under active certifications" },
            { requirement: "2+ years Acute / Emergency Care", type: "experience", weight: 20, match_type: "exact", reason: "5 years emergency medicine experience" },
            { requirement: "Emergency Triage & Airway Management", type: "mandatory", weight: 35, match_type: "exact", reason: "Evidenced in Senior Resident experience" },
          ],
          missing_mandatory: [],
          partial_or_unknown: [
            { requirement: "ATLS Trauma Certification", type: "preferred", weight: 10, reason: "Not explicitly mentioned in resume" },
          ],
        },
        warnings: [],
        field_provenance: {
          qualifications: {
            value: "MBBS, MD (General Medicine), ACLS Certified",
            source: "hr_verified",
            original_extracted: "MBBS, MD (General Medicine), ACLS Certified",
            verified_by: "Ananya Sharma",
            verified_at: daysAgo(5),
          },
          experience_years: {
            value: 5,
            source: "ai_extracted",
            original_extracted: 5,
          },
          skills: {
            value: ["Emergency Triage", "ACLS", "Airway Management", "ICU Stabilization", "Sepsis Protocol"],
            source: "ai_extracted",
            original_extracted: ["Emergency Triage", "ACLS", "Airway Management", "ICU Stabilization", "Sepsis Protocol"],
          },
          certifications: {
            value: ["Advanced Cardiac Life Support (ACLS)"],
            source: "candidate_declared",
            original_extracted: ["Advanced Cardiac Life Support (ACLS)"],
          },
        },
      },
      {
        id: SEED_IDS.app2,
        job_id: SEED_IDS.job1,
        candidate_id: SEED_IDS.candidate2,
        status: "shortlisted",
        applied_at: daysAgo(5),
        updated_at: daysAgo(1),
        match_score: 86,
        match_stale: false,
        requirement_version_id: SEED_IDS.req1,
        algorithm_version: "hros-deterministic-matcher-v2.1",
        match_calculated_at: daysAgo(4),
        component_scores: {
          requirements_covered: 3,
          requirements_earned_weight: 86,
          requirements_total_weight: 100,
          qualifications: 90,
          experience: 85,
          clinical_skills: 84,
        },
        gaps: {
          matched: [
            { requirement: "B.Sc. Nursing", type: "mandatory", weight: 20, match_type: "exact", reason: "Matched in education profile" },
            { requirement: "3+ years ICU experience", type: "experience", weight: 20, match_type: "exact", reason: "4 years critical care nursing" },
            { requirement: "Ventilator Management & Sepsis Protocol", type: "mandatory", weight: 35, match_type: "exact", reason: "Evidenced in clinical summary & verified skills" },
          ],
          missing_mandatory: [],
          partial_or_unknown: [
            { requirement: "Active ACLS renewal date", type: "preferred", weight: 10, reason: "Renewal year not stated" },
          ],
        },
        warnings: ["Confirm state nursing council registration renewal date during HR review."],
        field_provenance: {
          qualifications: {
            value: "B.Sc. Nursing, Critical Care Certification",
            source: "candidate_declared",
            original_extracted: "B.Sc. Nursing, Critical Care Certification",
          },
          experience_years: {
            value: 4,
            source: "ai_extracted",
            original_extracted: 4,
          },
          skills: {
            value: ["Ventilator Management", "Hemodynamic Monitoring", "Sepsis Protocol", "ICU Stabilization"],
            source: "ai_extracted",
            original_extracted: ["Ventilator Management", "Hemodynamic Monitoring", "Sepsis Protocol", "ICU Stabilization"],
          },
          certifications: {
            value: ["Critical Care Certification"],
            source: "candidate_declared",
            original_extracted: ["Critical Care Certification"],
          },
        },
      },
      {
        id: SEED_IDS.appA,
        job_id: SEED_IDS.job5,
        candidate_id: SEED_IDS.candidateA,
        status: "shortlisted",
        applied_at: daysAgo(8),
        updated_at: daysAgo(2),
        match_score: 94,
        match_stale: false,
        requirement_version_id: SEED_IDS.req5,
        algorithm_version: "hros-deterministic-matcher-v2.1",
        match_calculated_at: daysAgo(6),
        component_scores: {
          requirements_covered: 7,
          requirements_earned_weight: 94,
          requirements_total_weight: 100,
          qualifications: 100,
          experience: 100,
          clinical_skills: 92,
        },
        gaps: {
          matched: [
            { requirement: "Python", type: "mandatory", weight: 11.25, match_type: "exact", reason: "HR-verified from clinical pipeline work" },
            { requirement: "SQL", type: "mandatory", weight: 11.25, match_type: "exact", reason: "Verified in EHR warehouse projects" },
            { requirement: "PostgreSQL", type: "mandatory", weight: 11.25, match_type: "exact", reason: "Exact skill match with pgvector/Postgres evidence" },
            { requirement: "FHIR", type: "mandatory", weight: 11.25, match_type: "exact", reason: "Built HL7 FHIR R4 patient data ingestion service" },
            { requirement: "3+ years experience", type: "experience", weight: 20, match_type: "exact", reason: "5 years relevant clinical data engineering" },
            { requirement: "HL7, ETL, Docker", type: "preferred", weight: 15, match_type: "exact", reason: "All preferred skills evidenced" },
          ],
          missing_mandatory: [],
          partial_or_unknown: [
            { requirement: "HIPAA Compliance certification", type: "certification", weight: 10, reason: "Experience noted, certificate number not yet verified" },
          ],
        },
        warnings: [],
        field_provenance: {
          qualifications: {
            value: "M.Sc. Health Informatics, B.Tech Computer Science",
            source: "hr_verified",
            original_extracted: "M.Sc. Health Informatics, B.Tech Computer Science",
            verified_by: "Ananya Sharma",
            verified_at: daysAgo(5),
          },
          experience_years: {
            value: 5,
            source: "hr_verified",
            original_extracted: 5,
            verified_by: "Ananya Sharma",
            verified_at: daysAgo(5),
          },
          skills: {
            value: ["Python", "SQL", "PostgreSQL", "FHIR", "HL7", "ETL", "Docker"],
            source: "hr_verified",
            original_extracted: ["Python", "SQL", "PostgreSQL", "FHIR", "HL7", "ETL", "Docker"],
            verified_by: "Ananya Sharma",
            verified_at: daysAgo(5),
          },
          certifications: {
            value: ["HL7 FHIR Fundamentals"],
            source: "ai_extracted",
            original_extracted: ["HL7 FHIR Fundamentals"],
          },
        },
      },
      {
        id: SEED_IDS.appB,
        job_id: SEED_IDS.job5,
        candidate_id: SEED_IDS.candidateB,
        status: "under_review",
        applied_at: daysAgo(7),
        updated_at: daysAgo(3),
        match_score: 71,
        match_stale: false,
        requirement_version_id: SEED_IDS.req5,
        algorithm_version: "hros-deterministic-matcher-v2.1",
        match_calculated_at: daysAgo(5),
        component_scores: {
          requirements_covered: 5,
          requirements_earned_weight: 71,
          requirements_total_weight: 100,
          qualifications: 85,
          experience: 90,
          clinical_skills: 62,
        },
        gaps: {
          matched: [
            { requirement: "Python", type: "mandatory", weight: 11.25, match_type: "exact", reason: "Evidenced in ETL pipeline engineering" },
            { requirement: "SQL", type: "mandatory", weight: 11.25, match_type: "exact", reason: "Evidenced across warehouse schemas" },
            { requirement: "PostgreSQL", type: "mandatory", weight: 11.25, match_type: "alias", reason: "Matched via Postgres alias" },
            { requirement: "3+ years experience", type: "experience", weight: 20, match_type: "exact", reason: "3.5 years data engineering experience" },
          ],
          missing_mandatory: [
            { requirement: "FHIR", type: "mandatory", weight: 11.25, reason: "No FHIR interoperability evidence found in resume (review before deciding)" },
          ],
          partial_or_unknown: [
            { requirement: "HL7", type: "preferred", weight: 5, reason: "Not mentioned in resume" },
            { requirement: "HIPAA Compliance", type: "certification", weight: 10, reason: "No certification evidence extracted" },
          ],
        },
        warnings: ["Screening is still in progress — marked Pending (not scored zero)."],
        field_provenance: {
          qualifications: {
            value: "B.Tech Information Technology",
            source: "ai_extracted",
            original_extracted: "B.Tech Information Technology",
          },
          experience_years: {
            value: 3.5,
            source: "ai_extracted",
            original_extracted: 3.5,
          },
          skills: {
            value: ["Python", "SQL", "PostgreSQL", "ETL"],
            source: "ai_extracted",
            original_extracted: ["Python", "SQL", "PostgreSQL", "ETL"],
          },
          certifications: {
            value: [],
            source: "ai_extracted",
            original_extracted: [],
          },
        },
      },
      {
        id: SEED_IDS.appC,
        job_id: SEED_IDS.job5,
        candidate_id: SEED_IDS.candidateC,
        status: "submitted",
        applied_at: daysAgo(6),
        updated_at: daysAgo(6),
        match_score: 26,
        match_stale: false,
        requirement_version_id: SEED_IDS.req5,
        algorithm_version: "hros-deterministic-matcher-v2.1",
        match_calculated_at: daysAgo(5),
        component_scores: {
          requirements_covered: 1,
          requirements_earned_weight: 26,
          requirements_total_weight: 100,
          qualifications: 50,
          experience: 40,
          clinical_skills: 10,
        },
        gaps: {
          matched: [
            { requirement: "Data Reporting / Statistics", type: "qualification", weight: 10, match_type: "approximate", reason: "B.Sc. Statistics degree detected" },
          ],
          missing_mandatory: [
            { requirement: "Python", type: "mandatory", weight: 11.25, reason: "No Python evidence extracted from resume" },
            { requirement: "SQL", type: "mandatory", weight: 11.25, reason: "No SQL evidence extracted from resume" },
            { requirement: "PostgreSQL", type: "mandatory", weight: 11.25, reason: "No PostgreSQL evidence extracted" },
            { requirement: "FHIR", type: "mandatory", weight: 11.25, reason: "No FHIR evidence extracted" },
          ],
          partial_or_unknown: [
            { requirement: "3+ years experience", type: "experience", weight: 20, reason: "1.5 years extracted (below 3-year target)" },
          ],
        },
        warnings: [
          "Scanned/short resume layout detected — verify whether additional technical projects exist before making an HR decision.",
          "Missing mandatory criteria are flagged for HR review only; candidate is NOT auto-rejected.",
        ],
        field_provenance: {
          qualifications: {
            value: "B.Sc. Statistics",
            source: "ai_extracted",
            original_extracted: "B.Sc. Statistics",
          },
          experience_years: {
            value: 1.5,
            source: "ai_extracted",
            original_extracted: 1.5,
          },
          skills: {
            value: ["Excel", "Power BI", "Hospital Reporting"],
            source: "ai_extracted",
            original_extracted: ["Excel", "Power BI", "Hospital Reporting"],
          },
          certifications: {
            value: [],
            source: "ai_extracted",
            original_extracted: [],
          },
        },
      },
    ],
    resumes: [
      {
        id: SEED_IDS.resume1,
        application_id: SEED_IDS.app1,
        filename: "Priya_Nair_Emergency_Medicine_CV.pdf",
        status: "parsed",
        size_bytes: 245120,
        mime_type: "application/pdf",
        sha256_hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        parser_version: "hros-parser-v1.2",
        extraction_method: "pdf_text_stream_v2",
        duplicate_of: null,
        uploaded_at: daysAgo(7),
        processed_at: daysAgo(7),
        extracted_json: {
          profile: {
            email: "candidate@hros.demo",
            phone: "+91 98111 22334",
            qualifications: "MBBS, MD (General Medicine), ACLS Certified",
            experience_years: 5,
            education: [
              { degree: "MD", field: "General Medicine", institution: "St. John's Medical College", year: "2021" },
              { degree: "MBBS", field: "Medicine & Surgery", institution: "Bangalore Medical College", year: "2018" },
            ],
            experience: [
              {
                title: "Senior Resident - Emergency & Acute Care",
                company: "Manipal Hospital",
                start_date: "2021",
                end_date: "Present",
                description: "Led emergency triage, cardiac resuscitation, and ICU stabilization.",
              },
            ],
            skills: ["Emergency Triage", "ACLS", "Airway Management", "ICU Stabilization", "Sepsis Protocol"],
            certifications: [{ value: "Advanced Cardiac Life Support (ACLS)" }],
            projects: ["Rapid Sepsis Escalation Pathway Audit"],
          },
        },
        warnings: [],
      },
      {
        id: SEED_IDS.resume2,
        application_id: SEED_IDS.app2,
        filename: "Rohan_Kulkarni_ICU_Nurse_CV.pdf",
        status: "parsed",
        size_bytes: 198400,
        mime_type: "application/pdf",
        sha256_hash: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
        parser_version: "hros-parser-v1.2",
        extraction_method: "pdf_text_stream_v2",
        duplicate_of: null,
        uploaded_at: daysAgo(5),
        processed_at: daysAgo(5),
        extracted_json: {
          profile: {
            email: "rohan.kulkarni@example.com",
            phone: "+91 98222 33445",
            qualifications: "B.Sc. Nursing, Critical Care Certification",
            experience_years: 4,
            education: [
              { degree: "B.Sc. Nursing", field: "Nursing Sciences", institution: "NIMS Hyderabad", year: "2020" },
            ],
            experience: [
              {
                title: "Critical Care ICU Nurse",
                company: "Apollo Hospitals",
                start_date: "2020",
                end_date: "Present",
                description: "Ventilator weaning, hemodynamic monitoring, and rapid sepsis response.",
              },
            ],
            skills: ["Ventilator Management", "Hemodynamic Monitoring", "Sepsis Protocol", "ICU Stabilization"],
            certifications: [{ value: "Critical Care Certification" }],
            projects: ["Ventilator-Associated Pneumonia Reduction Protocol"],
          },
        },
        warnings: ["Confirm state nursing council registration renewal date during HR review."],
      },
      {
        id: SEED_IDS.resumeA,
        application_id: SEED_IDS.appA,
        filename: "Ananya_Rao_Clinical_Data_Engineer_CV.pdf",
        status: "parsed",
        size_bytes: 286400,
        mime_type: "application/pdf",
        sha256_hash: "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0",
        parser_version: "hros-parser-v1.2",
        extraction_method: "pdf_text_stream_v2",
        duplicate_of: null,
        uploaded_at: daysAgo(8),
        processed_at: daysAgo(8),
        extracted_json: {
          profile: {
            email: "ananya.rao.demo@example.com",
            phone: "+91 98333 11101",
            qualifications: "M.Sc. Health Informatics, B.Tech Computer Science",
            experience_years: 5,
            education: [
              { degree: "M.Sc.", field: "Health Informatics", institution: "IIIT Bangalore", year: "2020" },
              { degree: "B.Tech", field: "Computer Science", institution: "PES University", year: "2018" },
            ],
            experience: [
              {
                title: "Senior Clinical Data Engineer",
                company: "Narayana Health Digital",
                start_date: "2021",
                end_date: "Present",
                description: "Architected Python + PostgreSQL ETL pipelines ingesting HL7 v2 and FHIR R4 clinical records in Dockerized services.",
              },
            ],
            skills: ["Python", "SQL", "PostgreSQL", "FHIR", "HL7", "ETL", "Docker"],
            certifications: [{ value: "HL7 FHIR Fundamentals" }],
            projects: ["Hospital-Wide FHIR R4 Interoperability Lake"],
          },
        },
        warnings: [],
      },
      {
        id: SEED_IDS.resumeB,
        application_id: SEED_IDS.appB,
        filename: "Vikram_Nair_Data_Engineer_CV.docx",
        status: "parsed",
        size_bytes: 164200,
        mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        sha256_hash: "b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef01a",
        parser_version: "hros-parser-v1.2",
        extraction_method: "docx_xml_v1",
        duplicate_of: null,
        uploaded_at: daysAgo(7),
        processed_at: daysAgo(7),
        extracted_json: {
          profile: {
            email: "vikram.nair.demo@example.com",
            phone: "+91 98333 11102",
            qualifications: "B.Tech Information Technology",
            experience_years: 3.5,
            education: [
              { degree: "B.Tech", field: "Information Technology", institution: "Anna University", year: "2021" },
            ],
            experience: [
              {
                title: "Data Engineer",
                company: "FinEdge Analytics",
                start_date: "2022",
                end_date: "Present",
                description: "Built Python and Postgres SQL ETL jobs processing 40M rows/day.",
              },
            ],
            skills: ["Python", "SQL", "PostgreSQL", "ETL"],
            certifications: [],
            projects: ["Automated Data Quality Validation Suite"],
          },
        },
        warnings: ["No explicit FHIR or HL7 healthcare standard references detected."],
      },
      {
        id: SEED_IDS.resumeC,
        application_id: SEED_IDS.appC,
        filename: "Meera_Joshi_Analyst_Scan.pdf",
        status: "parsed",
        size_bytes: 512000,
        mime_type: "application/pdf",
        sha256_hash: "c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef01ab2",
        parser_version: "hros-parser-v1.2",
        extraction_method: "ocr_fallback_tesseract",
        duplicate_of: null,
        uploaded_at: daysAgo(6),
        processed_at: daysAgo(6),
        extracted_json: {
          profile: {
            email: "meera.joshi.demo@example.com",
            phone: "+91 98333 11103",
            qualifications: "B.Sc. Statistics",
            experience_years: 1.5,
            education: [
              { degree: "B.Sc.", field: "Statistics", institution: "Pune University", year: "2023" },
            ],
            experience: [
              {
                title: "Junior Reporting Analyst",
                company: "CareMetrics Clinic",
                start_date: "2024",
                end_date: "Present",
                description: "Prepared Excel and Power BI operational bed-occupancy dashboards.",
              },
            ],
            skills: ["Excel", "Power BI", "Hospital Reporting"],
            certifications: [],
            projects: [],
          },
        },
        warnings: ["OCR fallback used on scanned PDF; verify extracted technical skills manually."],
      },
    ],
    templates: [
      {
        id: SEED_IDS.template1,
        vacancy_id: SEED_IDS.job2,
        status: "published",
        questions: [
          {
            id: "experience",
            text: "Describe your experience managing high-acuity emergency triage and stabilization.",
            answer_type: "long_text",
            required: true,
            max_score: 5,
          },
          {
            id: "acls",
            text: "Do you hold an active ACLS certification?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
          {
            id: "shifts",
            text: "Are you available for rotational 24/7 emergency department shifts?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
        ],
        rubric: { passing_score: 70 },
        created_at: daysAgo(15),
      },
      {
        id: SEED_IDS.template2,
        vacancy_id: SEED_IDS.job1,
        status: "published",
        questions: [
          {
            id: "icu_exp",
            text: "Outline your hands-on experience with mechanical ventilator weaning and arterial line monitoring.",
            answer_type: "long_text",
            required: true,
            max_score: 5,
          },
          {
            id: "registration",
            text: "Do you hold an active State Nursing Council registration?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
          {
            id: "shifts",
            text: "Are you able to work rotational ICU night shifts?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
        ],
        rubric: { passing_score: 70 },
        created_at: daysAgo(14),
      },
      {
        id: SEED_IDS.template5,
        vacancy_id: SEED_IDS.job5,
        status: "published",
        questions: [
          {
            id: "fhir_pipeline",
            text: "Describe how you validate data quality and schema evolution in a Python/PostgreSQL clinical ETL pipeline.",
            answer_type: "long_text",
            required: true,
            max_score: 10,
          },
          {
            id: "fhir_experience",
            text: "Have you worked directly with HL7 v2 or FHIR R4 resources in a production healthcare environment?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
          {
            id: "postgres_years",
            text: "How many years of hands-on PostgreSQL schema design and query optimization experience do you have?",
            answer_type: "numeric",
            required: true,
            max_score: 5,
          },
        ],
        rubric: { passing_score: 70 },
        created_at: daysAgo(9),
      },
    ],
    screenings: [
      {
        id: SEED_IDS.screening1,
        application_id: SEED_IDS.app1,
        template_id: SEED_IDS.template1,
        status: "invited",
        invited_at: daysAgo(4),
        submitted_at: null,
        questions: [
          {
            id: "experience",
            text: "Describe your experience managing high-acuity emergency triage and stabilization.",
            answer_type: "long_text",
            required: true,
            max_score: 5,
          },
          {
            id: "acls",
            text: "Do you hold an active ACLS certification?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
          {
            id: "shifts",
            text: "Are you available for rotational 24/7 emergency department shifts?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
        ],
        answers: {},
        evaluation: null,
        hr_override: null,
      },
      {
        id: SEED_IDS.screening2,
        application_id: SEED_IDS.app2,
        template_id: SEED_IDS.template2,
        status: "needs_hr_review",
        invited_at: daysAgo(4),
        submitted_at: daysAgo(2),
        questions: [
          {
            id: "icu_exp",
            text: "Outline your hands-on experience with mechanical ventilator weaning and arterial line monitoring.",
            answer_type: "long_text",
            required: true,
            max_score: 5,
          },
          {
            id: "registration",
            text: "Do you hold an active State Nursing Council registration?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
          {
            id: "shifts",
            text: "Are you able to work rotational ICU night shifts?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
        ],
        answers: {
          icu_exp:
            "Managed 6-bed medical ICU bay for 4 years at Apollo Hospitals, performing daily spontaneous breathing trials, arterial line calibration, and sepsis bundle escalation.",
          registration: "Yes",
          shifts: "Yes",
        },
        evaluation: {
          status: "needs_hr_review",
          decision: "recommended_for_hr_review",
          overall_score: 88,
          answered_count: 3,
          question_count: 3,
          summary: "Candidate submitted detailed ventilator weaning experience and confirmed registration and shift availability. Final HR verification of council renewal date is advised.",
          review_items: [
            {
              question_id: "icu_exp",
              question: "Mechanical ventilator weaning and arterial line monitoring",
              score: 4.5,
              max_score: 5,
              answer_preserved: true,
              human_review_required: false,
              reason: "Demonstrates 4 years of direct ICU ventilator weaning and arterial monitoring experience.",
            },
            {
              question_id: "registration",
              question: "Active State Nursing Council registration",
              score: 4.0,
              max_score: 5,
              answer_preserved: true,
              human_review_required: true,
              reason: "Confirmed Yes by candidate; HR must verify registration renewal document.",
            },
            {
              question_id: "shifts",
              question: "Rotational ICU night shifts",
              score: 5.0,
              max_score: 5,
              answer_preserved: true,
              human_review_required: false,
              reason: "Confirmed Yes for rotational 24/7 ICU shifts.",
            },
          ],
        },
        hr_override: null,
      },
      {
        id: SEED_IDS.screeningA,
        application_id: SEED_IDS.appA,
        template_id: SEED_IDS.template5,
        status: "completed",
        invited_at: daysAgo(7),
        submitted_at: daysAgo(5),
        questions: [
          {
            id: "fhir_pipeline",
            text: "Describe how you validate data quality and schema evolution in a Python/PostgreSQL clinical ETL pipeline.",
            answer_type: "long_text",
            required: true,
            max_score: 10,
          },
          {
            id: "fhir_experience",
            text: "Have you worked directly with HL7 v2 or FHIR R4 resources in a production healthcare environment?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
          {
            id: "postgres_years",
            text: "How many years of hands-on PostgreSQL schema design and query optimization experience do you have?",
            answer_type: "numeric",
            required: true,
            max_score: 5,
          },
        ],
        answers: {
          fhir_pipeline:
            "We enforce Pydantic + Great Expectations schema checks at ingestion, version Alembic migrations for PostgreSQL, quarantine malformed FHIR bundles with dead-letter auditing, and run reconciliation row counts against EHR source extracts.",
          fhir_experience: "yes",
          postgres_years: "5",
        },
        evaluation: {
          status: "completed",
          score: 92,
          overall_score: 92,
          summary: "Strong clinical ETL governance, versioned PostgreSQL schema discipline, and verified FHIR R4 production experience.",
          question_scores: [
            { question_id: "fhir_pipeline", score: 9, max_score: 10, rationale: "Covers schema validation, quarantine, and reconciliation controls." },
            { question_id: "fhir_experience", score: 5, max_score: 5, rationale: "Confirmed production HL7/FHIR experience." },
            { question_id: "postgres_years", score: 5, max_score: 5, rationale: "5 years exceeds minimum requirement." },
          ],
        },
        hr_override: null,
      },
      {
        id: SEED_IDS.screeningB,
        application_id: SEED_IDS.appB,
        template_id: SEED_IDS.template5,
        status: "in_progress",
        invited_at: daysAgo(5),
        submitted_at: null,
        questions: [
          {
            id: "fhir_pipeline",
            text: "Describe how you validate data quality and schema evolution in a Python/PostgreSQL clinical ETL pipeline.",
            answer_type: "long_text",
            required: true,
            max_score: 10,
          },
          {
            id: "fhir_experience",
            text: "Have you worked directly with HL7 v2 or FHIR R4 resources in a production healthcare environment?",
            answer_type: "yes_no",
            required: true,
            max_score: 5,
          },
          {
            id: "postgres_years",
            text: "How many years of hands-on PostgreSQL schema design and query optimization experience do you have?",
            answer_type: "numeric",
            required: true,
            max_score: 5,
          },
        ],
        answers: {
          postgres_years: "3.5",
        },
        evaluation: null,
        hr_override: null,
      },
    ],
    interviews: [
      {
        id: SEED_IDS.interview1,
        application_id: SEED_IDS.app1,
        interview_round: "Clinical Panel Round 1",
        scheduled_at: daysAhead(3),
        duration_minutes: 45,
        timezone: "Asia/Kolkata",
        interview_mode: "online",
        meeting_link: "https://meet.example.com/hros-clinical-panel",
        location: null,
        candidate_message: "Please keep your medical council registration certificate handy for verification.",
        interview_status: "scheduled",
        created_at: daysAgo(2),
      },
    ],
    interviewReminders: [
      {
        id: crypto.randomUUID(),
        interview_id: SEED_IDS.interview1,
        application_id: SEED_IDS.app1,
        reminder_type: "24h_before",
        scheduled_for: new Date(new Date(daysAhead(3)).getTime() - 24 * 3600_000).toISOString(),
        status: "scheduled",
        idempotency_key: `${SEED_IDS.interview1}:24h_before:${daysAhead(3).slice(0, 16)}`,
        created_at: daysAgo(2),
      },
      {
        id: crypto.randomUUID(),
        interview_id: SEED_IDS.interview1,
        application_id: SEED_IDS.app1,
        reminder_type: "1h_before",
        scheduled_for: new Date(new Date(daysAhead(3)).getTime() - 1 * 3600_000).toISOString(),
        status: "scheduled",
        idempotency_key: `${SEED_IDS.interview1}:1h_before:${daysAhead(3).slice(0, 16)}`,
        created_at: daysAgo(2),
      },
    ],
    interviewHistory: [
      {
        id: crypto.randomUUID(),
        interview_id: SEED_IDS.interview1,
        application_id: SEED_IDS.app1,
        event_type: "booked",
        actor_name: "Ananya Sharma",
        details: "Scheduled Clinical Panel Round 1 (Online, 45 mins).",
        scheduled_at: daysAhead(3),
        created_at: daysAgo(2),
      },
    ],
    interviewFeedback: [
      {
        id: crypto.randomUUID(),
        interview_id: SEED_IDS.interview1,
        application_id: SEED_IDS.app1,
        interviewer_name: "Ananya Sharma",
        overall_rating: 5,
        technical_score: 9,
        communication_score: 9,
        job_readiness_score: 9,
        strengths: "Calm triage reasoning, strong ACLS & acute resuscitation protocol recall, clear multidisciplinary handoff structure.",
        concerns: "Verify ATLS renewal timeline prior to final offer.",
        recommendation: "hire",
        detailed_notes: "Recommended for final medical director sign-off.",
        submitted_at: daysAgo(1),
      },
    ],
    interviewSlots: [
      {
        id: SEED_IDS.slot1,
        application_id: SEED_IDS.app1,
        interview_round: "Medical Director Follow-Up Round",
        scheduled_at: daysAhead(5),
        duration_minutes: 30,
        timezone: "Asia/Kolkata",
        interview_mode: "online",
        meeting_link: "https://meet.example.com/hros-director-slot-1",
        location: null,
        candidate_message: "Please select the slot that works best for your follow-up discussion with our Medical Director.",
        status: "available",
        booked_interview_id: null,
        created_at: daysAgo(1),
      },
      {
        id: SEED_IDS.slot2,
        application_id: SEED_IDS.app1,
        interview_round: "Medical Director Follow-Up Round",
        scheduled_at: daysAhead(6),
        duration_minutes: 30,
        timezone: "Asia/Kolkata",
        interview_mode: "online",
        meeting_link: "https://meet.example.com/hros-director-slot-2",
        location: null,
        candidate_message: "Please select the slot that works best for your follow-up discussion with our Medical Director.",
        status: "available",
        booked_interview_id: null,
        created_at: daysAgo(1),
      },
      {
        id: SEED_IDS.slot3,
        application_id: SEED_IDS.appA,
        interview_round: "Clinical Data Architecture Panel",
        scheduled_at: daysAhead(4),
        duration_minutes: 45,
        timezone: "Asia/Kolkata",
        interview_mode: "online",
        meeting_link: "https://meet.example.com/hros-cde-panel-1",
        location: null,
        candidate_message: "Technical walkthrough of FHIR/PostgreSQL clinical ETL design.",
        status: "available",
        booked_interview_id: null,
        created_at: daysAgo(1),
      },
    ],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        entity_type: "profile",
        entity_id: SEED_IDS.candidate1,
        application_id: SEED_IDS.app1,
        action: "hr_field_verified",
        actor_name: "Ananya Sharma",
        actor_role: "hr_manager",
        reason: "Verified MBBS and MD qualifications against submitted resume.",
        after_state: { field: "qualifications", source: "hr_verified" },
        created_at: daysAgo(5),
      },
      {
        id: crypto.randomUUID(),
        entity_type: "interview",
        entity_id: SEED_IDS.interview1,
        application_id: SEED_IDS.app1,
        action: "interview_booked",
        actor_name: "Ananya Sharma",
        actor_role: "hr_manager",
        reason: "Initial clinical panel booked with automated 24h and 1h reminders.",
        after_state: { round: "Clinical Panel Round 1", scheduled_at: daysAhead(3) },
        created_at: daysAgo(2),
      },
    ],
    skillsByCandidate: {
      [SEED_IDS.candidate1]: [
        {
          display_name: "Emergency Triage",
          evidence: [{ source: "Resume", excerpt: "Led emergency triage, cardiac resuscitation, and ICU stabilization." }],
          verification_status: "verified",
          verified_by: "Ananya Sharma",
          verified_at: daysAgo(3),
          source_count: 1,
        },
        {
          display_name: "ACLS",
          evidence: [{ source: "Resume", excerpt: "MBBS, MD (General Medicine), ACLS Certified" }],
          verification_status: "unverified",
          verified_by: null,
          verified_at: null,
          source_count: 1,
        },
        {
          display_name: "Airway Management",
          evidence: [{ source: "Resume", excerpt: "Emergency airway and trauma stabilization experience." }],
          verification_status: "unverified",
          verified_by: null,
          verified_at: null,
          source_count: 1,
        },
      ],
      [SEED_IDS.candidate2]: [
        {
          display_name: "Ventilator Management",
          evidence: [{ source: "Profile", excerpt: "ICU registered nurse skilled in ventilator management." }],
          verification_status: "verified",
          verified_by: "Ananya Sharma",
          verified_at: daysAgo(1),
          source_count: 1,
        },
      ],
    },
    hrNotes: [
      {
        id: crypto.randomUUID(),
        candidate_id: SEED_IDS.candidate1,
        action: "hr_note_added",
        after_state: { note: "Strong emergency triage background; recommended for clinical panel round." },
        reason: "Initial HR screening review",
        created_at: daysAgo(3),
      },
    ],
    faqs: [
      {
        id: crypto.randomUUID(),
        question: "How do I apply for a hospital vacancy?",
        answer: "Open Browse Jobs in your Candidate Workspace, review the qualification requirements, and select Apply Now on the role you want to pursue.",
        category: "Applications",
      },
      {
        id: crypto.randomUUID(),
        question: "What resume file formats are supported?",
        answer: "HROS accepts PDF and DOCX resumes up to 10 MB. Uploading your resume helps match your clinical qualifications and experience.",
        category: "Resumes",
      },
      {
        id: crypto.randomUUID(),
        question: "How will I know when an interview is scheduled?",
        answer: "Scheduled interviews appear immediately in the Interviews section of your dashboard with the date, time, mode, and meeting link or hospital location.",
        category: "Interviews",
      },
      {
        id: crypto.randomUUID(),
        question: "Can I save my screening assessment before submitting?",
        answer: "Yes. You can save draft responses at any time and submit once all required screening questions are complete.",
        category: "Assessments",
      },
    ],
    supportRequests: [
      {
        id: SEED_IDS.support1,
        category: "applicant_management",
        subject: "Verify ACLS certificate upload for Emergency RMO shortlist",
        description: "Candidate Dr. Priya Nair is scheduled for panel review; please confirm credential verification checklist before interview.",
        priority: "normal",
        status: "in_progress",
        requester_role: "recruiter",
        requester_id: SEED_IDS.hrTeam2,
        assigned_to: SEED_IDS.hrUser,
        resolution_note: "Assigned to HR Manager for pre-interview credential check.",
        created_at: daysAgo(2),
        updated_at: daysAgo(1),
        resolved_at: null,
      },
    ],
    supportHistory: {
      [SEED_IDS.support1]: [
        {
          action: "status_and_assignment_updated",
          old_status: "open",
          new_status: "in_progress",
          old_assignee_name: null,
          new_assignee_name: "Ananya Sharma",
          changed_by_name: "Vikram Menon",
          changed_by_role: "recruiter",
          resolution_note_changed: true,
          changed_at: daysAgo(1),
        },
      ],
    },
    notifications: [
      {
        id: SEED_IDS.notif1,
        support_request_id: SEED_IDS.support1,
        notification_type: "support_assigned",
        title: "Support request assigned to you",
        message: "Verify ACLS certificate upload for Emergency RMO shortlist",
        is_read: false,
        created_at: daysAgo(1),
      },
    ],
    conversations: [
      {
        id: SEED_IDS.conv1,
        user_id: SEED_IDS.candidate1,
        title: "Emergency Medicine Opportunities",
        created_at: daysAgo(2),
        updated_at: daysAgo(2),
        last_message_at: daysAgo(2),
        is_pinned: false,
        archived_at: null,
        messages: [
          {
            id: crypto.randomUUID(),
            role: "user",
            content: "What published roles fit an emergency medicine physician?",
            created_at: daysAgo(2),
          },
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content:
              "**Recommended Published Vacancy**\n\n- **Resident Medical Officer (Emergency)** — Emergency Medicine (Full-time)\n- **Qualifications:** MBBS with valid medical council registration; ACLS/ATLS preferred.\n- **Experience Required:** 2-5 years in Emergency / Acute Care\n\nYou already have an active application for this role with status **Interview Scheduled**.",
            created_at: daysAgo(2),
          },
        ],
      },
    ],
    resetTokens: {},
  };
}

const globalForMock = globalThis as unknown as { __hrosMockStore?: MockStore };

function loadPersistedCustomUsers(): MockUser[] {
  try {
    if (!fs.existsSync(MOCK_USERS_PERSIST_PATH)) return [];
    const raw = fs.readFileSync(MOCK_USERS_PERSIST_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MockUser[]) : [];
  } catch {
    return [];
  }
}

function savePersistedCustomUsers(users: MockUser[]): void {
  try {
    const seedIds = new Set(Object.values(SEED_IDS));
    const custom = users.filter((u) => !seedIds.has(u.id));
    fs.writeFileSync(MOCK_USERS_PERSIST_PATH, JSON.stringify(custom), "utf8");
  } catch {
    // Ignore filesystem errors in read-only runtimes.
  }
}

export function getMockStore(): MockStore {
  if (!globalForMock.__hrosMockStore) {
    const seeded = createSeedStore();
    const persisted = loadPersistedCustomUsers();
    for (const u of persisted) {
      if (!seeded.users.some((existing) => existing.email.toLowerCase() === u.email.toLowerCase())) {
        seeded.users.push(u);
        if (u.role === "candidate" && !seeded.skillsByCandidate[u.id]) {
          seeded.skillsByCandidate[u.id] = [];
        }
      }
    }
    globalForMock.__hrosMockStore = seeded;
  }
  return globalForMock.__hrosMockStore;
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

export function createMockToken(userOrId: string | MockUser): string {
  if (typeof userOrId === "string") {
    const found = getMockStore().users.find((u) => u.id === userOrId);
    if (!found) return `hros-mock.${userOrId}`;
    userOrId = found;
  }
  const claims = {
    id: userOrId.id,
    email: userOrId.email,
    fullName: userOrId.fullName,
    phone: userOrId.phone,
    role: userOrId.role,
    department: userOrId.department ?? "",
    jobTitle: userOrId.jobTitle ?? "",
    exp: Date.now() + 8 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = signMockTokenPayload(encoded);
  return `hros-mock.${encoded}.${sig}`;
}

export function resolveMockUser(token?: string | null): MockUser | null {
  if (!token) return null;
  const store = getMockStore();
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
        let user =
          store.users.find((u) => u.id === claims.id) ??
          store.users.find(
            (u) => u.email.toLowerCase() === String(claims.email || "").toLowerCase()
          );
        if (!user && claims.id && claims.email) {
          user = {
            id: claims.id,
            email: claims.email,
            password: "",
            fullName: claims.fullName || claims.email,
            phone: claims.phone || "",
            role: claims.role || "candidate",
            department: claims.department || undefined,
            jobTitle: claims.jobTitle || undefined,
            createdAt: new Date().toISOString(),
          };
          store.users.push(user);
          if (user.role === "candidate" && !store.skillsByCandidate[user.id]) {
            store.skillsByCandidate[user.id] = [];
          }
        }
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

function buildChatReply(store: MockStore, user: MockUser, message: string): { reply: string; intent: string; suggestions: string[] } {
  const lower = message.toLowerCase();
  const publishedJobs = store.jobs.filter((j) => j.status === "published");

  if (isHrRole(user.role)) {
    const apps = store.applications;
    if (lower.includes("stat") || lower.includes("overview") || lower.includes("summar")) {
      const shortlisted = apps.filter((a) => a.status === "shortlisted").length;
      const underReview = apps.filter((a) => a.status === "under_review").length;
      const scheduled = apps.filter((a) => a.status === "interview_scheduled").length;
      return {
        intent: "hr_summary",
        reply: `**Hospital Recruitment Overview**\n\n- **Published Vacancies:** ${publishedJobs.length}\n- **Total Applications:** ${apps.length}\n- **Under Review:** ${underReview}\n- **Shortlisted:** ${shortlisted}\n- **Scheduled Interviews:** ${scheduled}\n\nYou can review individual applicant rankings under **Job Vacancies → View Applicants** or **Applications & Ranking**.`,
        suggestions: ["List all applicants", "List shortlisted applicants"],
      };
    }

    if (lower.includes("shortlisted")) {
      const list = apps
        .filter((a) => a.status === "shortlisted")
        .map((a) => {
          const cand = store.users.find((u) => u.id === a.candidate_id);
          const job = store.jobs.find((j) => j.id === a.job_id);
          return `- **${cand?.fullName ?? "Candidate"}** — ${job?.title ?? "Vacancy"} (Match Score: ${a.match_score ?? "N/A"})`;
        });
      return {
        intent: "hr_applicants",
        reply: list.length
          ? `**Shortlisted Applicants (${list.length})**\n\n${list.join("\n")}`
          : "There are currently no shortlisted applicants.",
        suggestions: ["Show recruitment statistics for my hospital", "List all applicants"],
      };
    }

    if (lower.includes("applicant") || lower.includes("candidate")) {
      const list = apps.map((a) => {
        const cand = store.users.find((u) => u.id === a.candidate_id);
        const job = store.jobs.find((j) => j.id === a.job_id);
        return `- **${cand?.fullName ?? "Candidate"}** — ${job?.title ?? "Vacancy"} · Status: **${a.status.replace(/_/g, " ")}**`;
      });
      return {
        intent: "hr_applicants",
        reply: list.length
          ? `**Current Hospital Applicants (${list.length})**\n\n${list.join("\n")}`
          : "No applications have been submitted yet.",
        suggestions: ["Show recruitment statistics for my hospital", "List shortlisted applicants"],
      };
    }

    return {
      intent: "hr_general",
      reply: `I can help you inspect your hospital's **${publishedJobs.length} published vacancies** and **${apps.length} applications**. Try asking for recruitment statistics, shortlisted applicants, or candidate overview.`,
      suggestions: ["Show recruitment statistics for my hospital", "List all applicants"],
    };
  }

  // Candidate responses
  const myApps = store.applications.filter((a) => a.candidate_id === user.id);

  if (lower.includes("track") || lower.includes("status") || lower.includes("my application")) {
    if (myApps.length === 0) {
      return {
        intent: "application_tracking",
        reply: "You have not submitted any applications yet. Open **Browse Jobs** in your Candidate Workspace to explore current hospital openings.",
        suggestions: ["Recommend published hospital jobs", "What qualifications are required?"],
      };
    }
    const lines = myApps.map((a) => {
      const job = store.jobs.find((j) => j.id === a.job_id);
      return `- **${job?.title ?? "Vacancy"}** (${job?.department ?? "Hospital"}) — Status: **${a.status.replace(/_/g, " ")}**`;
    });
    return {
      intent: "application_tracking",
      reply: `**Your Applications (${myApps.length})**\n\n${lines.join("\n")}`,
      suggestions: ["Help me prepare for a hospital recruitment interview", "Recommend published hospital jobs"],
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
  const store = getMockStore();
  const normalizedEmail = email.trim().toLowerCase();
  const user = store.users.find((u) => u.email.toLowerCase() === normalizedEmail);
  if (!user || user.password !== password) {
    return { ok: false, error: "Email or password is incorrect." };
  }

  const normalizedHint = (roleHint || "").trim().toLowerCase();
  if (normalizedHint === "admin" && !isHrRole(user.role)) {
    return {
      ok: false,
      error:
        "This account is registered as a Candidate. Switch to the Candidate tab or create an Admin account under Register Now.",
    };
  }
  if (normalizedHint === "candidate" && isHrRole(user.role)) {
    return {
      ok: false,
      error:
        "This account is registered as an Admin / HR user. Please switch to the Admin tab to sign in.",
    };
  }

  return {
    ok: true,
    token: createMockToken(user),
    role: user.role,
    redirectTo: isHrRole(user.role) ? "/recruiter" : "/candidate",
  };
}

export async function handleMockAuthRegister(body: {
  email: string;
  password: string;
  full_name: string;
  phone: string;
  role?: string;
  department?: string;
}): Promise<{ status: number; data: Record<string, unknown> }> {
  const store = getMockStore();
  const normalizedEmail = body.email.trim().toLowerCase();
  if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    return { status: 409, data: { detail: "An account with this email already exists." } };
  }
  const normalizedRole: MockRole =
    String(body.role || "").trim().toLowerCase() === "admin"
      ? "admin"
      : "candidate";
  const newUser: MockUser = {
    id: crypto.randomUUID(),
    email: normalizedEmail,
    password: body.password,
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
  store.users.push(newUser);
  if (normalizedRole === "candidate") {
    store.skillsByCandidate[newUser.id] = [];
  }
  savePersistedCustomUsers(store.users);
  return {
    status: 201,
    data: {
      success: true,
      message: `${normalizedRole === "admin" ? "Admin" : "Candidate"} account created successfully.`,
      user: {
        id: newUser.id,
        email: newUser.email,
        full_name: newUser.fullName,
        role: newUser.role,
      },
    },
  };
}

export async function handleMockForgotPassword(email: string): Promise<{ status: number; data: Record<string, unknown> }> {
  const store = getMockStore();
  const user = store.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  if (user) {
    const token = crypto.randomUUID();
    store.resetTokens[token] = user.id;
  }
  return {
    status: 200,
    data: { success: true, message: "If an account exists for that email, reset instructions have been prepared." },
  };
}

export async function handleMockResetPassword(token: string, password: string): Promise<{ status: number; data: Record<string, unknown> }> {
  const store = getMockStore();
  const userId = store.resetTokens[token];
  if (!userId) {
    return { status: 400, data: { detail: "Reset token is invalid or has expired." } };
  }
  const user = store.users.find((u) => u.id === userId);
  if (!user) {
    return { status: 404, data: { detail: "User account not found." } };
  }
  user.password = password;
  delete store.resetTokens[token];
  savePersistedCustomUsers(store.users);
  return { status: 200, data: { success: true, message: "Password updated successfully." } };
}

export async function handleMockApiRequest(
  path: string,
  init: RequestInit,
  token: string,
): Promise<Response> {
  const store = getMockStore();
  const user = resolveMockUser(token);
  if (!user) {
    return json({ success: false, detail: "Invalid or expired session.", error: "Authentication required." }, 401);
  }

  const normalized = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`http://mock.local${normalized}`);
  const pathname = url.pathname;
  const method = (init.method || "GET").toUpperCase();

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

    const reviewItems = screening.questions.map((q) => {
      const answer = String(screening.answers[q.id] ?? "").trim();
      const maxScore = q.max_score ?? 5;
      const itemScore = answer.length > 40 ? maxScore : answer.length > 0 ? Math.round(maxScore * 0.8 * 10) / 10 : 0;
      return {
        question_id: q.id,
        question: q.text,
        candidate_answer: answer || "(Not answered)",
        score: itemScore,
        max_score: maxScore,
        answer_preserved: true,
        human_review_required: q.answer_type === "long_text" || !answer,
        reason: answer
          ? "Evaluated against structured screening rubric; original candidate response preserved."
          : "No response provided for this prompt.",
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
    const answers = (body.answers as Record<string, string>) ?? {};
    screening.answers = answers;
    const submit = body.submit === true;
    if (submit) {
      const missingRequired = screening.questions.some(
        (q) => q.required && !String(answers[q.id] ?? "").trim(),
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

  // 10. /support
  if (pathname === "/support/team" && method === "GET") {
    const team = store.users
      .filter((u) => isHrRole(u.role))
      .map((u) => ({ user_id: u.id, full_name: u.fullName, role: u.role }));
    return json({ success: true, team });
  }

  if (pathname === "/support/notifications") {
    if (method === "GET") {
      const unreadCount = store.notifications.filter((n) => !n.is_read).length;
      return json({ success: true, notifications: store.notifications, unreadCount });
    }
    if (method === "PATCH") {
      if (body.markAll) {
        for (const n of store.notifications) n.is_read = true;
      } else if (typeof body.notificationId === "string") {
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
      return json({ success: true, supportRequests: store.supportRequests });
    }
    if (method === "POST") {
      const nowIso = new Date().toISOString();
      const req: MockSupportRequest = {
        id: crypto.randomUUID(),
        category: String(body.category ?? "other"),
        subject: String(body.subject ?? ""),
        description: String(body.description ?? ""),
        priority: "normal",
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
      return json({ success: true, supportRequest: req }, 201);
    }
    if (method === "PATCH") {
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
    const generated = buildChatReply(store, user, lastUser?.content ?? "Help me");
    const nowIso = new Date().toISOString();
    const msgId = crypto.randomUUID();
    if (conv.messages[conv.messages.length - 1]?.role === "assistant") {
      conv.messages[conv.messages.length - 1] = {
        id: msgId,
        role: "assistant",
        content: generated.reply,
        created_at: nowIso,
      };
    } else {
      conv.messages.push({ id: msgId, role: "assistant", content: generated.reply, created_at: nowIso });
    }
    conv.updated_at = nowIso;
    conv.last_message_at = nowIso;
    return json({
      conversation_id: conv.id,
      message_id: msgId,
      reply: generated.reply,
      intent: generated.intent,
      suggestions: generated.suggestions,
      provider: "hros-assistant",
      latency_ms: 42,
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

    conv.messages.push({
      id: crypto.randomUUID(),
      role: "user",
      content: message,
      created_at: nowIso,
    });

    const generated = buildChatReply(store, user, message);
    const assistantMsgId = crypto.randomUUID();
    conv.messages.push({
      id: assistantMsgId,
      role: "assistant",
      content: generated.reply,
      created_at: nowIso,
    });
    conv.updated_at = nowIso;
    conv.last_message_at = nowIso;

    return json({
      conversation_id: conv.id,
      message_id: assistantMsgId,
      reply: generated.reply,
      intent: generated.intent,
      suggestions: generated.suggestions,
      provider: "hros-assistant",
      latency_ms: 48,
    });
  }

  return json({ detail: `Mock endpoint not implemented: ${method} ${pathname}` }, 404);
}
