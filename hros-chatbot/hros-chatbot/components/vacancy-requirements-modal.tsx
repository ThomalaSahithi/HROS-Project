"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Sparkles, CheckCircle2, Layers } from "lucide-react";

type Weights = {
  mandatory_skills: number;
  preferred_skills: number;
  experience: number;
  qualifications: number;
  certifications: number;
};

type RequirementVersion = {
  id: string;
  vacancy_id: string;
  version_number: number;
  status: "draft" | "approved" | "archived";
  mandatory_skills: string[];
  preferred_skills: string[];
  min_experience_years: number;
  qualifications: string[];
  certifications: string[];
  weights: Weights;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

type Props = {
  vacancyId: string;
  vacancyTitle: string;
};

const defaultWeights: Weights = {
  mandatory_skills: 35,
  preferred_skills: 15,
  experience: 20,
  qualifications: 20,
  certifications: 10,
};

export default function VacancyRequirementsModal({ vacancyId, vacancyTitle }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [approved, setApproved] = useState<RequirementVersion | null>(null);
  const [draft, setDraft] = useState<RequirementVersion | null>(null);
  const [versions, setVersions] = useState<RequirementVersion[]>([]);

  const [mandatoryText, setMandatoryText] = useState("");
  const [preferredText, setPreferredText] = useState("");
  const [minYears, setMinYears] = useState("2");
  const [qualText, setQualText] = useState("");
  const [certText, setCertText] = useState("");
  const [weights, setWeights] = useState<Weights>(defaultWeights);

  const populateFromVersion = useCallback((v: RequirementVersion | null) => {
    if (!v) return;
    setMandatoryText(v.mandatory_skills.join(", "));
    setPreferredText(v.preferred_skills.join(", "));
    setMinYears(String(v.min_experience_years ?? 0));
    setQualText(v.qualifications.join(", "));
    setCertText(v.certifications.join(", "));
    setWeights(v.weights ?? defaultWeights);
  }, []);

  const loadRequirements = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/recruiter/vacancies/${vacancyId}/requirements`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to load criteria.");
      }
      setApproved(data.approved ?? null);
      setDraft(data.draft ?? null);
      setVersions(Array.isArray(data.versions) ? data.versions : []);
      populateFromVersion(data.draft ?? data.approved ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load criteria.");
    } finally {
      setLoading(false);
    }
  }, [vacancyId, populateFromVersion]);

  useEffect(() => {
    if (!open) return;
    void loadRequirements();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, loadRequirements, busy]);

  async function suggestFromJd() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/recruiter/vacancies/${vacancyId}/requirements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "suggest" }),
      });
      const data = await response.json();
      if (!response.ok || !data.suggestion) {
        throw new Error(data.detail || data.error || "Could not suggest criteria from JD.");
      }
      const s = data.suggestion;
      setMandatoryText(Array.isArray(s.mandatory_skills) ? s.mandatory_skills.join(", ") : "");
      setPreferredText(Array.isArray(s.preferred_skills) ? s.preferred_skills.join(", ") : "");
      setMinYears(String(s.min_experience_years ?? 2));
      setQualText(Array.isArray(s.qualifications) ? s.qualifications.join(", ") : "");
      setCertText(Array.isArray(s.certifications) ? s.certifications.join(", ") : "");
      if (s.weights) setWeights(s.weights);
      setNotice("Draft criteria suggested from the job description. Review, save draft, and explicitly approve before matching.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suggestion failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft(): Promise<RequirementVersion | null> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/recruiter/vacancies/${vacancyId}/requirements`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandatory_skills: mandatoryText.split(",").map((s) => s.trim()).filter(Boolean),
          preferred_skills: preferredText.split(",").map((s) => s.trim()).filter(Boolean),
          min_experience_years: Number(minYears) || 0,
          qualifications: qualText.split(",").map((s) => s.trim()).filter(Boolean),
          certifications: certText.split(",").map((s) => s.trim()).filter(Boolean),
          weights,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.draft) {
        throw new Error(data.detail || data.error || "Unable to save draft criteria.");
      }
      setDraft(data.draft);
      setNotice(`Draft version v${data.draft.version_number} saved. Existing candidate matches are marked stale until approved and recalculated.`);
      await loadRequirements();
      return data.draft as RequirementVersion;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save draft.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function approveDraft(versionId?: string) {
    let targetId = versionId ?? draft?.id;
    if (!targetId) {
      const created = await saveDraft();
      targetId = created?.id;
    }
    if (!targetId) return;

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/recruiter/vacancies/${vacancyId}/requirements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve", version_id: targetId }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to approve criteria version.");
      }
      setNotice(`Criteria version v${data.version?.version_number ?? ""} approved by HR. Existing matches marked stale for recalculation.`);
      await loadRequirements();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to approve version.");
    } finally {
      setBusy(false);
    }
  }

  const totalWeight =
    weights.mandatory_skills +
    weights.preferred_skills +
    weights.experience +
    weights.qualifications +
    weights.certifications;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
      >
        <Layers size={15} aria-hidden="true" />
        Criteria &amp; Versioning
      </button>

      {open && typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-[2px] sm:p-6"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !busy) setOpen(false);
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="req-modal-title"
              className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
            >
              <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 bg-white px-5 py-4 sm:px-7 sm:py-5">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                    Vacancy Requirement Governance
                  </p>
                  <h2 id="req-modal-title" className="mt-1 text-xl font-bold text-slate-900">
                    {vacancyTitle}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Configure mandatory skills, preferred skills, experience, qualifications, certifications, and scoring weights. Explicit HR approval is required before matching.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={busy}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200"
                >
                  <X size={16} aria-hidden="true" /> Close
                </button>
              </header>
              <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">

            {error && (
              <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                {error}
              </div>
            )}
            {notice && (
              <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                {notice}
              </div>
            )}

            {loading ? (
              <p className="py-8 text-center text-sm text-slate-500">Loading requirement versions...</p>
            ) : (
              <div className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                        Active Approved Version
                      </p>
                      <CheckCircle2 size={16} className="text-emerald-700" />
                    </div>
                    {approved ? (
                      <div className="mt-2 space-y-1 text-sm text-emerald-950">
                        <p className="font-bold">Version v{approved.version_number}</p>
                        <p className="text-xs text-emerald-800">
                          Approved by {approved.approved_by || "HR"}
                          {approved.approved_at
                            ? ` on ${new Date(approved.approved_at).toLocaleDateString()}`
                            : ""}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-amber-800">
                        No approved version yet. Save and approve a draft below to enable deterministic matching.
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Version History ({versions.length})
                    </p>
                    {versions.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-500">No saved versions yet.</p>
                    ) : (
                      <ul className="mt-2 max-h-24 space-y-1.5 overflow-y-auto text-xs text-slate-700">
                        {versions.map((v) => (
                          <li key={v.id} className="flex items-center justify-between gap-2">
                            <span>
                              <strong>v{v.version_number}</strong> · {v.mandatory_skills.length} mandatory,{" "}
                              {v.min_experience_years}+ yrs exp
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold ${
                                v.status === "approved"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : v.status === "draft"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-200 text-slate-600"
                              }`}
                            >
                              {v.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Edit Criteria Draft {draft ? `(v${draft.version_number})` : "(New Draft)"}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Separate multiple skills, qualifications, or certifications with commas.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void suggestFromJd()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      Suggest Criteria from JD
                    </button>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Mandatory Skills (comma-separated)
                      </label>
                      <textarea
                        rows={2}
                        value={mandatoryText}
                        onChange={(e) => setMandatoryText(e.target.value)}
                        placeholder="e.g. Emergency Triage, Airway Management, ICU Stabilization"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Preferred Skills (comma-separated)
                      </label>
                      <textarea
                        rows={2}
                        value={preferredText}
                        onChange={(e) => setPreferredText(e.target.value)}
                        placeholder="e.g. Sepsis Protocol, Multidisciplinary Handoffs"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Qualifications (comma-separated)
                      </label>
                      <input
                        value={qualText}
                        onChange={(e) => setQualText(e.target.value)}
                        placeholder="e.g. MBBS, B.Sc. Nursing"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Optional / Required Certifications (comma-separated)
                      </label>
                      <input
                        value={certText}
                        onChange={(e) => setCertText(e.target.value)}
                        placeholder="e.g. ACLS, BLS, State Nursing Registration"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Minimum Relevant Experience (Years)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={40}
                        value={minYears}
                        onChange={(e) => setMinYears(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                        Scoring Weights (Total: {totalWeight}%)
                      </h4>
                      {totalWeight !== 100 && (
                        <span className="text-xs font-semibold text-amber-700">
                          Recommended total is 100% (normalized automatically)
                        </span>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-5">
                      {(
                        [
                          ["mandatory_skills", "Mandatory"],
                          ["preferred_skills", "Preferred"],
                          ["experience", "Experience"],
                          ["qualifications", "Qualifications"],
                          ["certifications", "Certifications"],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="block text-xs font-medium text-slate-700">
                          {label}
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={weights[key]}
                            onChange={(e) =>
                              setWeights((prev) => ({
                                ...prev,
                                [key]: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void saveDraft()}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {busy ? "Saving..." : "Save Draft"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void approveDraft()}
                      className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      {busy ? "Approving..." : "Save & Approve Criteria Version"}
                    </button>
                  </div>
                </div>
              </div>
            )}
              </div>
            </section>
          </div>,
          document.body
        )}
    </>
  );
}
