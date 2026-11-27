import Link from "next/link";
import { redirect } from "next/navigation";
import { type ReactNode } from "react";
import { hrosFetch } from "@/lib/hros-api";
import DashboardLayout from "@/components/dashboard-layout";
import { InterviewScheduler } from "@/components/interview-scheduler";
import HrScreeningManager from "@/components/hr-screening-manager";
import HrAssessmentPanel, {
  MatchActionBar,
  ResumeMetaAndDownload,
  type AuditLogEntry,
  type FieldProvenanceItem,
} from "@/components/hr-assessment-panel";

type ApplicationDetail = {
  id: string;
  job_id: string;
  status: string;
  applied_at: string | null;
  updated_at: string | null;
  job_title: string;
  department: string | null;
  hospital_id: string;
  candidate_id: string;
  candidate_name: string;
  candidate_email: string;
  resume: {
    id: string;
    filename: string;
    status: string;
    size_bytes?: number;
    mime_type?: string;
    sha256_hash?: string | null;
    parser_version?: string;
    extraction_method?: string;
    duplicate_of?: string | null;
    warnings?: string[];
    uploaded_at: string | null;
  } | null;
  field_provenance?: Record<string, FieldProvenanceItem>;
  requirement_status?: {
    approved_version: {
      id: string;
      version_number: number;
      approved_by: string | null;
      approved_at: string | null;
    } | null;
    match_stale: boolean;
    matched_version_id: string | null;
  } | null;
  match_score: {
    total_score: number;
    stale?: boolean;
    requirement_version_id?: string | null;
    algorithm_version?: string | null;
    calculated_at?: string | null;
    component_scores: unknown;
    gaps: unknown;
    warnings: unknown;
  } | null;
  recommendation?: {
    advisory_label: string;
    summary: string;
    suggested_next_action: string;
    provisional: boolean;
  } | null;
  human_decision?: {
    decision: string;
    reason: string;
    decided_at: string;
    decided_by: string;
  } | null;
  screening: {
    id: string;
    status: string;
    submitted_at: string | null;
    questions?: Array<{
      id: string;
      text: string;
      answer_type: "short_text" | "long_text" | "multiple_choice" | "yes_no" | "numeric";
      required: boolean;
      max_score?: number;
    }>;
    answers?: Record<string, string>;
    evaluation: unknown;
    hr_override?: {
      overridden_score: number | null;
      overridden_outcome: string;
      reason: string;
      overridden_by: string;
      overridden_at: string;
    } | null;
  } | null;
  interview: {
    id: string;
    interview_round: string | null;
    scheduled_at: string | null;
    duration_minutes: number | null;
    timezone?: string;
    interview_mode: string | null;
    meeting_link: string | null;
    location: string | null;
    interview_status: string;
  } | null;
  interview_reminders?: Array<{
    id: string;
    reminder_type: string;
    scheduled_for: string;
    status: string;
  }>;
  interview_history?: Array<{
    id: string;
    event_type: string;
    actor_name: string;
    details: string;
    scheduled_at: string;
    created_at: string;
  }>;
  interview_feedback?: {
    id?: string;
    overall_rating: number;
    technical_score?: number | null;
    communication_score?: number | null;
    culture_fit_score?: number | null;
    strengths?: string | null;
    concerns?: string | null;
    recommendation?: string | null;
    detailed_notes?: string | null;
    submitted_by?: string | null;
    submitted_at?: string | null;
  } | null;
  interview_slots?: Array<{
    id: string;
    interview_round: string;
    scheduled_at: string;
    duration_minutes: number;
    timezone?: string;
    interview_mode: string;
    status: string;
  }>;
  audit_logs?: AuditLogEntry[];
};

function formatDate(value: string | null | undefined) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "Not available";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value, null, 2);
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-lg font-bold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

function Detail({
  label,
  value,
}: {
  label: string;
  value: unknown;
}) {
  return (
    <div>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 break-words font-medium text-slate-900">
        {displayValue(value)}
      </p>
    </div>
  );
}

function EvidenceList({
  title,
  items,
  tone,
}: {
  title: string;
  items: unknown[];
  tone: "green" | "red" | "amber";
}) {
  const styles = {
    green: "border-emerald-200 bg-emerald-50 text-emerald-900",
    red: "border-rose-200 bg-rose-50 text-rose-900",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
  };

  return (
    <div className={`rounded-xl border p-4 ${styles[tone]}`}>
      <h3 className="font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-2 text-sm opacity-75">No records available.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((item, index) => {
            const record =
              typeof item === "object" && item !== null && !Array.isArray(item)
                ? (item as Record<string, unknown>)
                : null;

            const name =
              typeof item === "string"
                ? item
                : String(record?.requirement ?? record?.name ?? "Requirement");

            return (
              <li key={`${name}-${index}`} className="rounded-lg bg-white/70 p-3">
                <p className="font-semibold">{name}</p>
                {record?.type != null && (
                  <p className="mt-1 text-xs">Type: {String(record.type)}</p>
                )}
                {record?.weight != null && (
                  <p className="mt-1 text-xs">Weight: {String(record.weight)}</p>
                )}
                {record?.reason != null && (
                  <p className="mt-1 text-xs">Evidence: {String(record.reason)}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function MatchingSummary({
  match,
  vectorSimilarity,
}: {
  match: NonNullable<ApplicationDetail["match_score"]>;
  vectorSimilarity: unknown;
}) {
  const components =
    typeof match.component_scores === "object" && match.component_scores !== null
      ? (match.component_scores as Record<string, unknown>)
      : {};

  const gaps =
    typeof match.gaps === "object" && match.gaps !== null
      ? (match.gaps as Record<string, unknown>)
      : {};

  const matched = Array.isArray(gaps.matched) ? gaps.matched : [];
  const missing = Array.isArray(gaps.missing_mandatory)
    ? gaps.missing_mandatory
    : [];
  const partial = Array.isArray(gaps.partial_or_unknown)
    ? gaps.partial_or_unknown
    : [];
  const warnings = Array.isArray(match.warnings)
    ? match.warnings
    : match.warnings
      ? [match.warnings]
      : [];

  const score = Number(match.total_score);
  const covered = Number(components.requirements_covered);
  const earned = Number(components.requirements_earned_weight);
  const totalWeight = Number(components.requirements_total_weight);

  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(score, 100)) : 0;

  const vector =
    typeof vectorSimilarity === "object" && vectorSimilarity !== null
      ? (vectorSimilarity as Record<string, unknown>)
      : null;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-indigo-50 p-5">
          <p className="text-sm font-semibold text-blue-800">Requirements match</p>
          <div className="mt-2 flex items-end gap-2">
            <span className="text-4xl font-bold text-blue-900">
              {Number.isFinite(score) ? `${score.toFixed(1)}%` : "—"}
            </span>
            <span className="pb-1 text-xs text-blue-700">Provisional evidence score</span>
          </div>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-blue-100">
            <div
              className="h-full rounded-full bg-blue-600"
              style={{ width: `${safeScore}%` }}
            />
          </div>
          <p className="mt-3 text-xs leading-5 text-blue-800">
            This score supports HR review. It is not an automated hiring decision.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <p className="text-sm font-semibold text-slate-600">Evidence weight earned</p>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {Number.isFinite(earned) && Number.isFinite(totalWeight)
              ? `${earned} / ${totalWeight}`
              : "Not available"}
          </p>
          <p className="mt-2 text-sm text-slate-600">
            Requirements covered: {Number.isFinite(covered) ? covered : "Not available"}
          </p>
          <p className="mt-3 text-xs text-slate-500">
            Based on the available requirement evidence recorded for this application.
          </p>
        </div>
      </div>

      <div>
        <h3 className="mb-3 font-semibold text-slate-900">Requirement evidence</h3>
        <div className="grid gap-4 lg:grid-cols-3">
          <EvidenceList title="Matched requirements" items={matched} tone="green" />
          <EvidenceList title="Missing mandatory requirements" items={missing} tone="red" />
          <EvidenceList title="Partially evidenced or unknown" items={partial} tone="amber" />
        </div>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <h3 className="font-semibold text-amber-900">Matching warnings</h3>
        {warnings.length === 0 ? (
          <p className="mt-2 text-sm text-amber-800">No matching warnings recorded.</p>
        ) : (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">
            {warnings.map((warning, index) => (
              <li key={index}>
                {typeof warning === "string"
                  ? warning
                  : JSON.stringify(warning)}
              </li>
            ))}
          </ul>
        )}
      </div>

      {vector !== null && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 p-4">
          <h3 className="font-semibold text-violet-900">
            Experimental vector similarity
          </h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-white/80 p-3">
              <p className="text-xs text-violet-700">Similarity signal</p>
              <p className="mt-1 text-2xl font-bold text-violet-900">
                {vector.similarity != null ? String(vector.similarity) : "Not available"}
              </p>
            </div>
            <div className="rounded-lg bg-white/80 p-3">
              <p className="text-xs text-violet-700">Provider</p>
              <p className="mt-1 font-semibold text-violet-900">
                {String(vector.provider ?? "Not available")}
              </p>
              <p className="mt-1 text-xs text-violet-700">
                Model: {String(vector.embedding_model ?? "Not available")}
              </p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-violet-900">
            Experimental development signal only. It does not contribute to the
            requirements match score and must not be used as a hiring decision.
          </p>
        </div>
      )}
    </div>
  );
}
export default async function ApplicationReviewPage({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  const { applicationId } = await params;

  const profileResponse = await hrosFetch("/chat/me");
  if (profileResponse.status === 401) {
    redirect("/auth/login");
  }
  const profile = await profileResponse.json();

  const response = await hrosFetch(
    `/applications/${encodeURIComponent(applicationId)}`
  );

  if (response.status === 401) {
    redirect("/auth/login");
  }

  if (response.status === 404) {
    return (
      <main className="mx-auto max-w-5xl p-8">
        <h1 className="text-2xl font-bold text-slate-900">
          Application not found
        </h1>
        <Link
          href="/recruiter/applications"
          className="mt-4 inline-block text-blue-700 hover:underline"
        >
          Back to applications
        </Link>
      </main>
    );
  }

  if (!response.ok) {
    return (
      <main className="mx-auto max-w-5xl p-8">
        <h1 className="text-2xl font-bold text-slate-900">
          Unable to load application
        </h1>
        <p className="mt-2 text-slate-600">
          The application details could not be retrieved. Please try again.
        </p>
        <Link
          href="/recruiter/applications"
          className="mt-4 inline-block text-blue-700 hover:underline"
        >
          Back to applications
        </Link>
      </main>
    );
  }

  const application = (await response.json()) as ApplicationDetail;
  const match = application.match_score;
  const vectorSimilarity =
    match?.component_scores &&
    typeof match.component_scores === "object" &&
    "vector_similarity" in match.component_scores
      ? (match.component_scores as Record<string, unknown>).vector_similarity
      : null;

  return (
    <DashboardLayout role="hr" name={profile.fullName || "HR Manager"} email={profile.email || ""}>
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/recruiter/applications"
            className="text-sm text-blue-700 hover:underline"
          >
            ← Back to applications
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-slate-900">
            Application Review
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Application ID: {application.id}
          </p>
        </div>
        <span className="rounded-full bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800">
          {application.status.replaceAll("_", " ")}
        </span>
      </div>

      <Section title="Candidate and Vacancy">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Candidate" value={application.candidate_name} />
          <Detail label="Email" value={application.candidate_email} />
          <Detail label="Position" value={application.job_title} />
          <Detail label="Department" value={application.department} />
          <Detail label="Applied on" value={formatDate(application.applied_at)} />
          <Detail label="Last updated" value={formatDate(application.updated_at)} />
        </div>
        <Link
          href={`/recruiter/candidates/${encodeURIComponent(application.candidate_id)}`}
          className="mt-6 inline-block rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          View Full Candidate Profile
        </Link>
      </Section>

      <Section title="Resume & Parsing Provenance">
        <ResumeMetaAndDownload resume={application.resume} />
      </Section>

      <Section title="Candidate Matching">
        <MatchActionBar
          applicationId={application.id}
          requirementStatus={application.requirement_status ?? null}
          matchMeta={
            match
              ? {
                  algorithm_version: match.algorithm_version ?? null,
                  calculated_at: match.calculated_at ?? null,
                  stale: match.stale,
                }
              : null
          }
        />
        {match ? (
          <MatchingSummary match={match} vectorSimilarity={vectorSimilarity} />
        ) : (
          <p className="text-slate-600">
            No matching result has been calculated for this application yet. Use Calculate Match above once vacancy criteria are approved.
          </p>
        )}
      </Section>

      <Section title="Screening">
        <HrScreeningManager
          applicationId={application.id}
          vacancyId={application.job_id}
          candidateName={application.candidate_name}
          screening={application.screening}
        />
      </Section>

      <Section title="Interview, Reminders & History">
        <InterviewScheduler applicationId={application.id} />
        {application.interview ? (
          <div className="mt-5 space-y-4">
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Detail label="Round" value={application.interview.interview_round} />
              <Detail label="Status" value={application.interview.interview_status} />
              <Detail
                label="Scheduled for"
                value={`${formatDate(application.interview.scheduled_at)} (${application.interview.timezone ?? "Asia/Kolkata"})`}
              />
              <Detail label="Duration (minutes)" value={application.interview.duration_minutes} />
              <Detail label="Mode" value={application.interview.interview_mode} />
              <Detail label="Location" value={application.interview.location} />
              {application.interview.meeting_link && (
                <div className="sm:col-span-2 lg:col-span-3">
                  <p className="text-sm text-slate-500">Meeting link</p>
                  <a
                    href={application.interview.meeting_link}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 break-all font-medium text-blue-700 hover:underline"
                  >
                    Open meeting link
                  </a>
                </div>
              )}
            </div>

            {Array.isArray(application.interview_reminders) && application.interview_reminders.length > 0 && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-indigo-800">
                  Scheduled Reminders (24h &amp; 1h)
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {application.interview_reminders.map((rem) => (
                    <span
                      key={rem.id}
                      className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-indigo-900 shadow-sm"
                    >
                      {rem.reminder_type === "24h_before" ? "24h Before" : "1h Before"} · {formatDate(rem.scheduled_for)} ({rem.status})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {application.interview_feedback && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                    Recorded HR Interview Feedback
                  </p>
                  <span className="rounded-full bg-white px-3 py-0.5 text-xs font-semibold text-emerald-900 shadow-sm">
                    Rating: {application.interview_feedback.overall_rating}/5
                    {application.interview_feedback.recommendation
                      ? ` · ${application.interview_feedback.recommendation.replace(/_/g, " ").toUpperCase()}`
                      : ""}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-emerald-950">
                  {application.interview_feedback.technical_score != null && (
                    <span>Clinical/Technical: {application.interview_feedback.technical_score}/10</span>
                  )}
                  {application.interview_feedback.communication_score != null && (
                    <span>Communication: {application.interview_feedback.communication_score}/10</span>
                  )}
                  {application.interview_feedback.culture_fit_score != null && (
                    <span>Role Readiness: {application.interview_feedback.culture_fit_score}/10</span>
                  )}
                </div>
                {application.interview_feedback.strengths && (
                  <p className="mt-2 text-xs text-emerald-950">
                    <strong>Strengths:</strong> {application.interview_feedback.strengths}
                  </p>
                )}
                {application.interview_feedback.concerns && (
                  <p className="mt-1 text-xs text-emerald-950">
                    <strong>Concerns:</strong> {application.interview_feedback.concerns}
                  </p>
                )}
                {application.interview_feedback.detailed_notes && (
                  <p className="mt-1 whitespace-pre-wrap text-xs text-emerald-900">
                    <strong>Notes:</strong> {application.interview_feedback.detailed_notes}
                  </p>
                )}
              </div>
            )}

            {Array.isArray(application.interview_history) && application.interview_history.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Interview Reschedule &amp; Status History
                </p>
                <ul className="mt-2 space-y-2 text-xs text-slate-700">
                  {application.interview_history.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="capitalize">{item.event_type.replace("_", " ")}:</strong>{" "}
                        {item.details} (by {item.actor_name})
                      </span>
                      <span className="text-slate-500">{formatDate(item.created_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-4 text-slate-600">No interview has been scheduled.</p>
        )}

        {Array.isArray(application.interview_slots) && application.interview_slots.length > 0 && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-blue-900">
              Proposed Interview Slots ({application.interview_slots.filter((s) => s.status === "available").length} available)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {application.interview_slots.map((slot) => (
                <span
                  key={slot.id}
                  className="rounded-full bg-white px-3 py-1 text-xs font-medium text-blue-900 shadow-sm"
                >
                  {slot.interview_round} · {formatDate(slot.scheduled_at)} ({slot.status})
                </span>
              ))}
            </div>
          </div>
        )}
      </Section>

      <HrAssessmentPanel
        applicationId={application.id}
        initialStatus={application.status}
        resume={application.resume}
        fieldProvenance={application.field_provenance ?? {}}
        requirementStatus={application.requirement_status ?? null}
        matchMeta={
          match
            ? {
                algorithm_version: match.algorithm_version ?? null,
                calculated_at: match.calculated_at ?? null,
                stale: match.stale,
              }
            : null
        }
        recommendation={application.recommendation ?? null}
        humanDecision={application.human_decision ?? null}
        auditLogs={application.audit_logs ?? []}
      />
    </div>
    </DashboardLayout>
);
}