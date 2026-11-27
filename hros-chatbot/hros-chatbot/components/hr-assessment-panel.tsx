"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Download,
  Clock,
  FileCheck2,
} from "lucide-react";

export type FieldProvenanceItem = {
  value: unknown;
  source: "candidate_declared" | "ai_extracted" | "hr_verified" | "hr_rejected";
  original_extracted?: unknown;
  verified_by?: string | null;
  verified_at?: string | null;
  notes?: string | null;
};

export type AuditLogEntry = {
  id: string;
  entity_type: string;
  action: string;
  actor_name: string;
  actor_role: string;
  reason: string;
  created_at: string;
};

type Props = {
  applicationId: string;
  initialStatus: string;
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
  fieldProvenance: Record<string, FieldProvenanceItem>;
  requirementStatus: {
    approved_version: {
      id: string;
      version_number: number;
      approved_by: string | null;
      approved_at: string | null;
    } | null;
    match_stale: boolean;
    matched_version_id: string | null;
  } | null;
  matchMeta: {
    algorithm_version?: string | null;
    calculated_at?: string | null;
    stale?: boolean;
  } | null;
  recommendation: {
    advisory_label: string;
    summary: string;
    suggested_next_action: string;
    provisional: boolean;
  } | null;
  humanDecision: {
    decision: string;
    reason: string;
    decided_at?: string | null;
    decided_by?: string | null;
    recorded_at?: string | null;
    recorded_by?: string | null;
  } | null;
  auditLogs: AuditLogEntry[];
};

const SOURCE_BADGES: Record<FieldProvenanceItem["source"], { label: string; style: string }> = {
  candidate_declared: { label: "Candidate-declared", style: "bg-slate-100 text-slate-700" },
  ai_extracted: { label: "AI-extracted", style: "bg-indigo-50 text-indigo-700" },
  hr_verified: { label: "HR-verified", style: "bg-emerald-100 text-emerald-800" },
  hr_rejected: { label: "HR-rejected", style: "bg-rose-100 text-rose-800" },
};

function formatFieldValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "Not provided";
  if (Array.isArray(val)) return val.map((v) => String(v)).join(", ") || "None";
  return String(val);
}

function formatSafeTimestamp(val: string | null | undefined): string {
  if (!val) return "Just recorded";
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return "Just recorded";
  return parsed.toLocaleString();
}

const FIELD_LABELS: Record<string, string> = {
  qualifications: "Qualifications",
  experience_years: "Clinical Experience (Years)",
  skills: "Clinical Skills",
  certifications: "Certifications",
};

export function ResumeMetaAndDownload({
  resume,
}: {
  resume: Props["resume"];
}) {
  if (!resume) {
    return (
      <p className="text-slate-600">No resume has been uploaded for this application.</p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl bg-slate-50 p-3.5">
          <p className="text-xs font-medium text-slate-500">Filename</p>
          <p className="mt-1 break-all text-sm font-semibold text-slate-900">{resume.filename}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3.5">
          <p className="text-xs font-medium text-slate-500">Parsing Status &amp; Engine</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {resume.status} · {resume.parser_version ?? "hros-parser-v1.2"}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3.5">
          <p className="text-xs font-medium text-slate-500">Extraction Method</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {resume.extraction_method ?? "pdf_text_stream_v2"}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3.5">
          <p className="text-xs font-medium text-slate-500">SHA-256 Checksum</p>
          <p className="mt-1 truncate font-mono text-xs text-slate-700" title={resume.sha256_hash ?? ""}>
            {resume.sha256_hash ? `${resume.sha256_hash.slice(0, 16)}...` : "Recorded"}
          </p>
        </div>
      </div>

      {resume.duplicate_of && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Duplicate file detected via SHA-256 checksum; linked existing verified extraction.
        </div>
      )}

      {Array.isArray(resume.warnings) && resume.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Parser Warnings</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {resume.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <a
          href={`/api/recruiter/resumes/${encodeURIComponent(resume.id)}/download`}
          className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 transition hover:bg-blue-100"
        >
          <Download size={15} aria-hidden="true" />
          Download Verified Extraction Summary
        </a>
      </div>
    </div>
  );
}

export function MatchActionBar({
  applicationId,
  requirementStatus,
  matchMeta,
}: {
  applicationId: string;
  requirementStatus: Props["requirementStatus"];
  matchMeta: Props["matchMeta"];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function calculateMatch() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/recruiter/applications/${encodeURIComponent(applicationId)}/match`,
        { method: "POST" }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to calculate match.");
      }
      setNotice("Deterministic match recalculated against latest approved criteria.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Match calculation failed.");
    } finally {
      setBusy(false);
    }
  }

  const isStale = requirementStatus?.match_stale || matchMeta?.stale;

  return (
    <div className="mb-5 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Matching Criteria &amp; Provenance
            </span>
            {requirementStatus?.approved_version ? (
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                Approved Criteria v{requirementStatus.approved_version.version_number}
              </span>
            ) : (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                No Approved Criteria Version
              </span>
            )}
            {isStale && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                <AlertTriangle size={12} aria-hidden="true" />
                Match Stale — Recalculate Recommended
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Engine: {matchMeta?.algorithm_version ?? "hros-deterministic-matcher-v2.1"}
            {matchMeta?.calculated_at
              ? ` · Calculated ${new Date(matchMeta.calculated_at).toLocaleString()}`
              : ""}
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void calculateMatch()}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50"
        >
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} aria-hidden="true" />
          {busy ? "Calculating..." : matchMeta ? "Recalculate Match" : "Calculate Match"}
        </button>
      </div>
      {error && <p role="alert" className="text-xs font-medium text-rose-700">{error}</p>}
      {notice && <p role="status" className="text-xs font-medium text-emerald-800">{notice}</p>}
    </div>
  );
}

export default function HrAssessmentPanel({
  applicationId,
  fieldProvenance,
  recommendation,
  humanDecision,
  auditLogs,
}: Props) {
  const router = useRouter();
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editReason, setEditReason] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");

  const [decision, setDecision] = useState(humanDecision?.decision ?? "advance");
  const [decisionReason, setDecisionReason] = useState("");
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionMsg, setDecisionMsg] = useState("");
  const [decisionErr, setDecisionErr] = useState("");

  function startEdit(field: string, currentVal: unknown) {
    setEditingField(field);
    setEditValue(
      Array.isArray(currentVal) ? currentVal.map((v) => String(v)).join(", ") : String(currentVal ?? "")
    );
    setEditReason("");
    setProfileErr("");
    setProfileMsg("");
  }

  async function saveProfileAction(
    field: string,
    action: "verify" | "reject",
    overrideVal?: string
  ) {
    setProfileBusy(true);
    setProfileErr("");
    setProfileMsg("");
    try {
      const payload: Record<string, unknown> = {
        field,
        action,
        reason: editReason.trim() || (action === "reject" ? "Rejected by HR review" : "Verified by HR review"),
      };
      if (action === "verify" && overrideVal !== undefined) {
        payload.value = field === "experience_years" ? Number(overrideVal) : overrideVal;
      }
      const response = await fetch(
        `/api/recruiter/applications/${encodeURIComponent(applicationId)}/profile`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to update profile field.");
      }
      setEditingField(null);
      setProfileMsg(`${FIELD_LABELS[field] ?? field} updated in audit log. Match marked stale for recalculation.`);
      router.refresh();
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function submitHumanDecision(event: React.FormEvent) {
    event.preventDefault();
    if (decisionReason.trim().length < 10) {
      setDecisionErr("Enter an audit reason of at least 10 characters.");
      return;
    }
    setDecisionBusy(true);
    setDecisionErr("");
    setDecisionMsg("");
    try {
      const response = await fetch("/api/recruiter/screenings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "human_decision",
          application_id: applicationId,
          decision,
          reason: decisionReason.trim(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to record HR decision.");
      }
      setDecisionReason("");
      setDecisionMsg("Final HR decision recorded in the recruitment audit log.");
      router.refresh();
    } catch (err) {
      setDecisionErr(err instanceof Error ? err.message : "Unable to record HR decision.");
    } finally {
      setDecisionBusy(false);
    }
  }

  const fields = ["qualifications", "experience_years", "skills", "certifications"];

  return (
    <div className="space-y-6">
      {/* Advisory Recommendation & Final Decision Banner */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-800">
              AI recommendation (Advisory)
            </span>
            {recommendation?.provisional && (
              <span className="text-xs font-medium text-indigo-700">Provisional</span>
            )}
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {recommendation?.summary ?? "Review extracted credentials, match breakdown, and screening evidence."}
          </p>
          <p className="mt-2 text-xs leading-5 text-indigo-900">
            <strong>Suggested next review action:</strong>{" "}
            {recommendation?.suggested_next_action ?? "Verify candidate qualifications before advancing."}
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck size={14} aria-hidden="true" />
              Final HR decision
            </span>
            <span className="text-xs font-medium text-emerald-800">
              {humanDecision ? "Recorded" : "Pending HR Action"}
            </span>
          </div>
          {humanDecision ? (
            <div className="mt-3 space-y-1 text-sm text-emerald-950">
              <p className="font-bold capitalize">{(humanDecision.decision || "Recorded").replaceAll("_", " ")}</p>
              <p className="text-xs text-emerald-900">{humanDecision.reason}</p>
              <p className="text-xs text-emerald-700">
                By {humanDecision.decided_by || humanDecision.recorded_by || "HR Manager"} ·{" "}
                {formatSafeTimestamp(humanDecision.decided_at || humanDecision.recorded_at)}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-700">
              No final HR decision has been recorded yet. Use the HR Decision Panel below after inspecting evidence.
            </p>
          )}
        </div>
      </section>

      {/* Extracted Profile Provenance & HR Verification */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Profile Evidence &amp; Provenance Verification
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Confirm, correct, or reject extracted profile values. Original extractions are preserved in the audit log.
            </p>
          </div>
        </div>

        {profileErr && (
          <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
            {profileErr}
          </p>
        )}
        {profileMsg && (
          <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
            {profileMsg}
          </p>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {fields.map((fieldKey) => {
            const item = fieldProvenance[fieldKey] ?? {
              value: null,
              source: "candidate_declared" as const,
            };
            const badge = SOURCE_BADGES[item.source] ?? SOURCE_BADGES.candidate_declared;
            const isEditing = editingField === fieldKey;

            return (
              <div key={fieldKey} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">
                    {FIELD_LABELS[fieldKey] ?? fieldKey}
                  </p>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.style}`}>
                    {badge.label}
                  </span>
                </div>

                {!isEditing ? (
                  <>
                    <p className="mt-2 break-words text-sm text-slate-800">
                      {formatFieldValue(item.value)}
                    </p>
                    {item.original_extracted !== undefined &&
                      formatFieldValue(item.original_extracted) !== formatFieldValue(item.value) && (
                        <p className="mt-1 text-xs text-slate-500">
                          Original extracted: {formatFieldValue(item.original_extracted)}
                        </p>
                      )}
                    {item.verified_by && (
                      <p className="mt-1 text-xs text-emerald-700">
                        Reviewed by {item.verified_by}
                        {item.notes ? ` — ${item.notes}` : ""}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-2">
                      {item.source !== "hr_verified" && (
                        <button
                          type="button"
                          disabled={profileBusy}
                          onClick={() => void saveProfileAction(fieldKey, "verify")}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <CheckCircle2 size={13} aria-hidden="true" />
                          Confirm
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={profileBusy}
                        onClick={() => startEdit(fieldKey, item.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        Correct Value
                      </button>
                      {item.source !== "hr_rejected" && (
                        <button
                          type="button"
                          disabled={profileBusy}
                          onClick={() => void saveProfileAction(fieldKey, "reject")}
                          className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    <input
                      type={fieldKey === "experience_years" ? "number" : "text"}
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    />
                    <input
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                      placeholder="Audit note / reason for correction"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={profileBusy}
                        onClick={() => void saveProfileAction(fieldKey, "verify", editValue)}
                        className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        Save &amp; Verify
                      </button>
                      <button
                        type="button"
                        disabled={profileBusy}
                        onClick={() => setEditingField(null)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Always-visible Standalone HR Decision Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Record Final HR Decision</h2>
            <p className="mt-1 text-sm text-slate-500">
              AI recommendations never reject or hire automatically. Record an explicit HR decision with a clear audit reason.
            </p>
          </div>
          <FileCheck2 size={20} className="text-blue-700" aria-hidden="true" />
        </div>

        <form onSubmit={submitHumanDecision} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">
                HR Decision
              </label>
              <select
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900"
              >
                <option value="advance">Advance / Shortlist</option>
                <option value="hold">Hold for Further Review</option>
                <option value="request_info">Request Information</option>
                <option value="select">Select / Recommend Offer</option>
                <option value="not_advanced">Do Not Advance</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">
                Evidence &amp; Decision Reason (min 10 characters)
              </label>
              <textarea
                rows={2}
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                maxLength={2000}
                placeholder="Summarize clinical evidence, credential checks, or screening justification..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          {decisionErr && (
            <p role="alert" className="text-sm font-medium text-rose-700">{decisionErr}</p>
          )}
          {decisionMsg && (
            <p role="status" className="text-sm font-medium text-emerald-800">{decisionMsg}</p>
          )}

          <button
            type="submit"
            disabled={decisionBusy || decisionReason.trim().length < 10}
            className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            {decisionBusy ? "Recording Decision..." : "Record HR Decision"}
          </button>
        </form>
      </section>

      {/* Audit Log Timeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <Clock size={18} className="text-slate-600" aria-hidden="true" />
          <h2 className="text-lg font-bold text-slate-900">Recruitment Audit Trail</h2>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-sm text-slate-500">No audit entries recorded for this application yet.</p>
        ) : (
          <ul className="space-y-3">
            {auditLogs.map((entry) => (
              <li key={entry.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {entry.action.replaceAll("_", " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatSafeTimestamp(entry.created_at)}
                  </span>
                </div>
                <p className="mt-1 text-slate-700">{entry.reason}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Actor: {entry.actor_name || "HR Manager"} ({entry.actor_role || "hr"}) · Scope: {entry.entity_type}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
