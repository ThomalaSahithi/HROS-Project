"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type ScreeningOverride = {
  overridden_score: number | null;
  overridden_outcome: string;
  reason: string;
  overridden_by: string;
  overridden_at: string;
};

type ScreeningRecord = {
  id: string;
  status: string;
  submitted_at?: string | null;
  questions?: Question[];
  answers?: Record<string, string>;
  evaluation?: unknown;
  hr_override?: ScreeningOverride | null;
};

type Question = {
  id: string;
  text: string;
  answer_type: "short_text" | "long_text" | "multiple_choice" | "yes_no" | "numeric";
  required: boolean;
  options?: string[];
  rubric?: Record<string, unknown>;
  max_score?: number;
};

type Props = {
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  screening?: ScreeningRecord | null;
};

const starterQuestions: Question[] = [
  {
    id: "experience",
    text: "Describe your relevant professional experience for this position.",
    answer_type: "long_text",
    required: true,
    rubric: {},
    max_score: 5,
  },
  {
    id: "qualification",
    text: "What qualifications or certifications are relevant to this position?",
    answer_type: "long_text",
    required: true,
    rubric: {},
    max_score: 5,
  },
  {
    id: "availability",
    text: "Are you available to work the schedule described for this position?",
    answer_type: "yes_no",
    required: true,
    rubric: {},
    max_score: 5,
  },
];

async function postAction(body: Record<string, unknown>) {
  const response = await fetch("/api/recruiter/screenings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : typeof data.error === "string"
          ? data.error
          : "The screening request failed."
    );
  }
  return data;
}


function displayLabel(value: string) {
  const acronyms: Record<string, string> = {
    hr: "HR",
    id: "ID",
  };

  return value
    .replace(/_/g, " ")
    .replace(/\b\w+/g, (word) => acronyms[word.toLowerCase()] ?? word.charAt(0).toUpperCase() + word.slice(1));
}

function StructuredData({
  value,
  label,
}: {
  value: unknown;
  label?: string;
}) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (Array.isArray(value)) {
    return (
      <div className="space-y-3">
        {label && <h5 className="text-sm font-semibold text-slate-800">{label}</h5>}
        {value.length === 0 ? (
          <p className="text-sm text-slate-500">No records available.</p>
        ) : (
          value.map((item, index) => (
            <div
              key={index}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <StructuredData value={item} label={`Record ${index + 1}`} />
            </div>
          ))
        )}
      </div>
    );
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const entries = Object.entries(record);
    const requiresHumanReview =
      record.human_decision_required === true ||
      record.provisional === true ||
      String(record.screening_status ?? "").toLowerCase() === "needs_hr_review";

    return (
      <div className="space-y-3">
        {label && <h5 className="text-sm font-semibold text-slate-800">{label}</h5>}

        {requiresHumanReview && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-semibold text-amber-900">
              Human HR review required
            </p>
            <p className="mt-1 text-xs text-amber-800">
              This result is provisional and must not be treated as an automatic hiring decision.
            </p>
          </div>
        )}

        {entries.length === 0 ? (
          <p className="text-sm text-slate-500">No details available.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {entries.map(([key, item]) => (
              <div
                key={key}
                className="min-w-0 rounded-lg bg-slate-50 p-3"
              >
                <StructuredData value={item} label={displayLabel(key)} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-w-0">
      {label && (
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {label}
        </p>
      )}
      <p className="mt-1 break-words text-sm text-slate-800">
        {typeof value === "boolean" ? (value ? "Yes" : "No") : String(value)}
      </p>
    </div>
  );
}
function ScreeningEvaluation({
  value,
  hrOverride,
  screeningStatus,
}: {
  value: unknown;
  hrOverride?: ScreeningOverride | null;
  screeningStatus?: string;
}) {
  const record = asRecord(value);

  if (!record) {
    return <StructuredData value={value} label="Evaluation details" />;
  }

  const items = Array.isArray(record.review_items)
    ? record.review_items
    : Array.isArray(record.items)
      ? record.items
      : Array.isArray(record.evaluation_items)
        ? record.evaluation_items
        : [];

  const embeddedOverride = asRecord(record.hr_override);
  const activeOverride = hrOverride ?? (embeddedOverride
    ? {
        overridden_score:
          typeof embeddedOverride.overridden_score === "number"
            ? embeddedOverride.overridden_score
            : null,
        overridden_outcome: String(embeddedOverride.overridden_outcome ?? "hr_approved"),
        reason: String(embeddedOverride.reason ?? ""),
        overridden_by: String(embeddedOverride.overridden_by ?? "HR Manager"),
        overridden_at: String(embeddedOverride.overridden_at ?? ""),
      }
    : null);

  const isHrCompleted = Boolean(activeOverride) || String(screeningStatus ?? record.status ?? "").toLowerCase() === "completed";
  const status = isHrCompleted
    ? "completed"
    : String(record.status ?? "Evaluation available");
  const decision = activeOverride?.overridden_outcome
    ? String(activeOverride.overridden_outcome)
    : record.decision
      ? String(record.decision)
      : null;
  const answered = record.answered_count;
  const total = record.question_count;

  const knownKeys = new Set([
    "status",
    "decision",
    "answered_count",
    "question_count",
    "review_items",
    "items",
    "evaluation_items",
    "original_evaluation",
    "hr_override",
    "human_review_required",
    "decision_notice",
    "score",
    "rubric_score",
    "missing_required_question_ids",
  ]);

  const additionalDetails = Object.fromEntries(
    Object.entries(record).filter(([key, val]) => !knownKeys.has(key) && val !== null && val !== undefined && val !== "" && (!Array.isArray(val) || val.length > 0))
  );

  return (
    <div className="space-y-4">
      <div
        className={`rounded-xl border p-4 ${
          isHrCompleted
            ? "border-emerald-200 bg-emerald-50"
            : "border-amber-200 bg-amber-50"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p
              className={`text-xs font-semibold uppercase tracking-wide ${
                isHrCompleted ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              Assessment status
            </p>
            <p
              className={`mt-1 text-lg font-bold ${
                isHrCompleted ? "text-emerald-950" : "text-amber-950"
              }`}
            >
              {displayLabel(status)}
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              isHrCompleted
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {isHrCompleted ? "HR reviewed" : "HR review required"}
          </span>
        </div>

        {(answered !== undefined || total !== undefined) && (
          <p className={`mt-3 text-sm ${isHrCompleted ? "text-emerald-900" : "text-amber-900"}`}>
            Questions answered: {String(answered ?? "—")} / {String(total ?? "—")}
          </p>
        )}

        {decision && (
          <p className={`mt-2 text-sm ${isHrCompleted ? "text-emerald-900" : "text-amber-900"}`}>
            Assessment outcome: {displayLabel(decision)}
            {activeOverride?.overridden_score != null ? ` (${activeOverride.overridden_score}%)` : ""}
          </p>
        )}
      </div>

      {items.length > 0 && (
        <div className="space-y-3">
          <h5 className="text-sm font-semibold text-slate-900">
            Question-by-question review
          </h5>

          {items.map((item, index) => {
            const question = asRecord(item);

            if (!question) {
              return (
                <div key={index} className="rounded-xl border border-slate-200 p-4">
                  <StructuredData value={item} />
                </div>
              );
            }

            const questionName = String(
              question.question ??
              question.question_text ??
              question.question_id ??
              `Question ${index + 1}`
            );

            const reason = question.reason;
            const answerPreserved = question.answer_preserved;
            const humanReview = question.human_review_required;

            const hiddenKeys = new Set([
              "question",
              "question_text",
              "question_id",
              "reason",
              "answer_preserved",
              "human_review_required",
            ]);

            const remaining = Object.fromEntries(
              Object.entries(question).filter(([key]) => !hiddenKeys.has(key))
            );

            return (
              <article
                key={index}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h6 className="font-semibold text-slate-900">
                    {displayLabel(questionName)}
                  </h6>
                  {humanReview === true && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                      HR assessment needed
                    </span>
                  )}
                </div>

                {reason !== undefined && reason !== null && (
                  <p className="mt-3 text-sm leading-6 text-slate-700">
                    {String(reason)}
                  </p>
                )}

                {answerPreserved !== undefined && (
                  <p className="mt-3 text-xs text-slate-600">
                    Candidate answer preserved: {answerPreserved === true ? "Yes" : "No"}
                  </p>
                )}

                {Object.keys(remaining).length > 0 && (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <StructuredData value={remaining} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {Object.keys(additionalDetails).length > 0 && (
        <div className="rounded-xl bg-slate-50 p-4">
          <StructuredData value={additionalDetails} label="Additional evaluation details" />
        </div>
      )}

      {items.length === 0 && (
        <p className="text-sm text-slate-500">
          No individual question review records were returned.
        </p>
      )}
    </div>
  );
}
function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function RankingCards({ value, applicationId }: { value: unknown; applicationId: string }) {
  const response = asRecord(value);
  const records = Array.isArray(response?.rankings)
    ? response.rankings
    : Array.isArray(value)
      ? value
      : [];

  const candidateRecords = records.filter(
    (item) => asRecord(item)?.application_id === applicationId
  );

  if (candidateRecords.length === 0) {
    return (
      <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
        No candidate ranking records are available for this vacancy.
      </p>
    );
  }

  return (
    <div className="mt-5 space-y-4">
      {typeof response?.vacancy_id === "string" && (
        <p className="text-xs text-slate-500">
          Vacancy ID: {response.vacancy_id}
        </p>
      )}

      {candidateRecords.map((item, index) => {
        const record = asRecord(item);
        if (!record) return null;

        const components = asRecord(record.component_scores);
        const gaps = asRecord(record.gaps);
        const vector = asRecord(components?.vector_similarity);

        const matched = Array.isArray(gaps?.matched) ? gaps.matched : [];
        const missing = Array.isArray(gaps?.missing_mandatory)
          ? gaps.missing_mandatory
          : [];
        const partial = Array.isArray(gaps?.partial_or_unknown)
          ? gaps.partial_or_unknown
          : [];
        const warnings = Array.isArray(record.warnings)
          ? record.warnings
          : [];

        const requiresReview =
          record.human_decision_required === true ||
          record.provisional === true ||
          String(record.screening_status ?? "").toLowerCase() === "needs_hr_review";

        const score =
          typeof record.match_score === "number"
            ? record.match_score
            : null;

        return (
          <article
            key={String(record.application_id ?? index)}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 p-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Candidate ranking · Position {String(record.position ?? index + 1)}
                </p>
                <h5 className="mt-1 text-lg font-bold text-slate-900">
                  {String(record.candidate_name ?? "Candidate name unavailable")}
                </h5>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {score !== null ? (
                  <div className="rounded-lg bg-blue-50 px-4 py-2 text-center">
                    <p className="text-2xl font-bold text-blue-800">
                      {score.toFixed(1)}%
                    </p>
                    <p className="text-xs text-blue-700">Requirements match</p>
                  </div>
                ) : (
                  <span className="rounded-lg bg-slate-200 px-3 py-2 text-sm font-medium text-slate-700">
                    No match score
                  </span>
                )}
                <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800">
                  {displayLabel(String(record.screening_status ?? "not available"))}
                </span>
              </div>
            </div>

            <div className="space-y-4 p-4">
              {requiresReview && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-semibold text-amber-900">
                    Human HR review required
                  </p>
                  <p className="mt-1 text-sm text-amber-800">
                    This is provisional decision support. An HR professional must review the evidence and make the hiring decision.
                  </p>
                </div>
              )}

              {typeof record.application_id === "string" && (
                <p className="break-all text-xs text-slate-500">
                  Application ID: {record.application_id}
                </p>
              )}

              {components && (
                <div>
                  <h6 className="mb-2 text-sm font-semibold text-slate-900">
                    Requirements evidence
                  </h6>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Requirements covered</p>
                      <p className="mt-1 text-lg font-semibold text-slate-900">
                        {String(components.requirements_covered ?? "Not available")}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Evidence weight earned</p>
                      <p className="mt-1 text-lg font-semibold text-slate-900">
                        {String(components.requirements_earned_weight ?? "Not available")}
                        {" / "}
                        {String(components.requirements_total_weight ?? "Not available")}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {(matched.length > 0 || missing.length > 0 || partial.length > 0) && (
                <div className="space-y-3">
                  <h6 className="text-sm font-semibold text-slate-900">
                    Requirement details
                  </h6>

                  {matched.length > 0 && (
                    <div className="rounded-lg border border-green-200 bg-green-50 p-3">
                      <p className="text-sm font-semibold text-green-900">
                        Matched requirements
                      </p>
                      {matched.map((entry, i) => {
                        const detail = asRecord(entry);
                        return (
                          <p key={i} className="mt-1 text-sm text-green-800">
                            {String(detail?.requirement ?? detail?.name ?? entry)}
                          </p>
                        );
                      })}
                    </div>
                  )}

                  {missing.length > 0 && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                      <p className="text-sm font-semibold text-red-900">
                        Missing mandatory requirements
                      </p>
                      {missing.map((entry, i) => {
                        const detail = asRecord(entry);
                        return (
                          <div key={i} className="mt-2 text-sm text-red-800">
                            <p className="font-medium">
                              {String(detail?.requirement ?? detail?.name ?? "Requirement")}
                            </p>
                            {detail?.type != null && (
                              <p className="text-xs">Type: {String(detail.type)}</p>
                            )}
                            {detail?.weight != null && (
                              <p className="text-xs">Weight: {String(detail.weight)}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {partial.length > 0 && (
                    <div className="rounded-lg border border-orange-200 bg-orange-50 p-3">
                      <p className="text-sm font-semibold text-orange-900">
                        Partially evidenced or unknown
                      </p>
                      {partial.map((entry, i) => {
                        const detail = asRecord(entry);
                        return (
                          <div key={i} className="mt-2 text-sm text-orange-800">
                            <p className="font-medium">
                              {String(detail?.requirement ?? detail?.name ?? "Requirement")}
                            </p>
                            {detail?.reason != null && (
                              <p className="text-xs">{String(detail.reason)}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <h6 className="text-sm font-semibold text-amber-900">Warnings</h6>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
                    {warnings.map((warning, i) => (
                      <li key={i}>
                        {typeof warning === "string"
                          ? warning
                          : JSON.stringify(warning)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {vector && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <h6 className="text-sm font-semibold text-slate-800">
                    Experimental vector similarity
                  </h6>
                  <p className="mt-1 text-sm text-slate-700">
                    Similarity: {String(vector.similarity ?? "Not available")}
                    {" · Provider: "}
                    {String(vector.provider ?? "Not available")}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    This experimental signal is excluded from the requirements match score and must not be used as a hiring decision.
                  </p>
                </div>
              )}

              {typeof record.notice === "string" && (
                <p className="text-xs text-slate-500">{record.notice}</p>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
export default function HrScreeningManager({
  applicationId,
  vacancyId,
  candidateName,
  screening,
}: Props) {
  const router = useRouter();
  const [templateId, setTemplateId] = useState("");
  const [screeningId, setScreeningId] = useState(screening?.id ?? "");
  const [questions, setQuestions] = useState<Question[]>(starterQuestions);
  const [evaluation, setEvaluation] = useState<unknown>(
    screening?.evaluation ?? null
  );
  const initialOverrideFromEval = (() => {
    const evalRec = asRecord(screening?.evaluation);
    const ov = asRecord(evalRec?.hr_override);
    if (!ov) return null;
    return {
      overridden_score: typeof ov.overridden_score === "number" ? ov.overridden_score : null,
      overridden_outcome: String(ov.overridden_outcome ?? "hr_approved"),
      reason: String(ov.reason ?? ""),
      overridden_by: String(ov.overridden_by ?? "HR Manager"),
      overridden_at: String(ov.overridden_at ?? ""),
    } satisfies ScreeningOverride;
  })();

  const [hrOverride, setHrOverride] = useState<ScreeningOverride | null>(
    screening?.hr_override ?? initialOverrideFromEval
  );
  const [overrideScore, setOverrideScore] = useState(
    (screening?.hr_override ?? initialOverrideFromEval)?.overridden_score != null
      ? String((screening?.hr_override ?? initialOverrideFromEval)?.overridden_score)
      : ""
  );
  const [overrideOutcome, setOverrideOutcome] = useState(
    (screening?.hr_override ?? initialOverrideFromEval)?.overridden_outcome ?? "hr_approved"
  );
  const [overrideReason, setOverrideReason] = useState("");
  const [rankings, setRankings] = useState<unknown>(null);
  const [confirmInvite, setConfirmInvite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await postAction({ action, ...extra });
      if (action === "create_template") {
        setTemplateId(result.template_id);
        setMessage("Draft screening template created.");
      } else if (action === "publish_template") {
        setMessage("Screening template published. You can now invite the candidate.");
      } else if (action === "invite") {
        setScreeningId(result.screening_id);
        setMessage("Screening invitation created successfully.");
        router.refresh();
      } else if (action === "evaluate") {
        setEvaluation(result.evaluation ?? result);
        setMessage("Screening evaluation completed. Preserved answers and advisory rubric score are ready for HR review.");
        router.refresh();
      } else if (action === "override_screening") {
        setHrOverride(result.hr_override ?? null);
        if (result.evaluation) {
          setEvaluation(result.evaluation);
        }
        setOverrideReason("");
        setMessage("HR screening evaluation override saved in audit log.");
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function loadRankings() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/recruiter/screenings?vacancyId=${encodeURIComponent(vacancyId)}`
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Could not load rankings.");
      }
      setRankings(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load rankings.");
    } finally {
      setBusy(false);
    }
  }

  function updateQuestion(index: number, patch: Partial<Question>) {
    setQuestions((current) =>
      current.map((question, i) =>
        i === index ? { ...question, ...patch } : question
      )
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="font-semibold text-slate-900">Candidate screening</h3>
        <p className="mt-1 text-sm text-slate-600">
          Manage the assessment for {candidateName || "this candidate"}.
        </p>

        {screeningId ? (
          <div className="mt-3 rounded-md bg-slate-50 p-3 text-sm">
            <p>
              <strong>Screening ID:</strong> {screeningId}
            </p>
            <p className="mt-1">
              <strong>Status:</strong> {screening?.status ?? "Newly invited"}
            </p>
            {screening?.submitted_at && (
              <p className="mt-1">
                <strong>Submitted:</strong>{" "}
                {new Date(screening.submitted_at).toLocaleString()}
              </p>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => run("evaluate", { screening_id: screeningId })}
              className="mt-3 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy ? "Please wait..." : "Evaluate screening"}
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-medium text-slate-800">Assessment questions &amp; rubric</h4>
                <p className="mt-1 text-xs text-slate-500">
                  Customize job-related questions, scoring weights, and rubric guidance before publishing.
                </p>
              </div>
              {!templateId && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setQuestions((prev) => [
                        ...prev,
                        {
                          id: `q_${prev.length + 1}`,
                          text: "Describe a technical or clinical challenge relevant to this role and how you resolved it.",
                          answer_type: "long_text",
                          required: true,
                          rubric: { guidance: "Look for concrete verification steps, safety/quality awareness, and measurable outcomes." },
                          max_score: 5,
                        },
                      ])
                    }
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    + Add question
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setQuestions([
                        {
                          id: "core_competency",
                          text: "Describe your hands-on experience with the mandatory technical or clinical requirements for this vacancy.",
                          answer_type: "long_text",
                          required: true,
                          rubric: { guidance: "Evaluate direct job-related competency and verifiable examples." },
                          max_score: 10,
                        },
                        {
                          id: "years_relevant",
                          text: "How many years of directly relevant experience do you have in this specialization?",
                          answer_type: "numeric",
                          required: true,
                          rubric: { min_expected: 2, guidance: "Compare against approved vacancy minimum experience." },
                          max_score: 5,
                        },
                        {
                          id: "credentials_active",
                          text: "Do you hold active, verifiable licenses or certifications required for this role?",
                          answer_type: "yes_no",
                          required: true,
                          rubric: { expected: "yes" },
                          max_score: 5,
                        },
                        {
                          id: "work_mode",
                          text: "Which shift or deployment model are you available for?",
                          answer_type: "multiple_choice",
                          required: true,
                          options: ["Day shift", "Rotational shifts", "On-call / Emergency", "Hybrid"],
                          rubric: { guidance: "Confirm alignment with operational department schedule." },
                          max_score: 5,
                        },
                      ]);
                      setMessage("Loaded suggested role-aligned screening questions for HR review.");
                    }}
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    Suggest role questions
                  </button>
                </div>
              )}
            </div>

            {questions.map((question, index) => (
              <div key={`${question.id}-${index}`} className="space-y-2 rounded-md border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-sm font-medium text-slate-700">
                    Question {index + 1}
                  </label>
                  {!templateId && questions.length > 1 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setQuestions((prev) => prev.filter((_, i) => i !== index))
                      }
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <textarea
                  value={question.text}
                  disabled={Boolean(templateId) || busy}
                  onChange={(event) =>
                    updateQuestion(index, { text: event.target.value })
                  }
                  rows={2}
                  className="w-full rounded-md border border-slate-300 p-2 text-sm"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={question.answer_type}
                    disabled={Boolean(templateId) || busy}
                    onChange={(event) =>
                      updateQuestion(index, {
                        answer_type: event.target.value as Question["answer_type"],
                      })
                    }
                    className="rounded-md border border-slate-300 p-2 text-sm"
                  >
                    <option value="short_text">Short text</option>
                    <option value="long_text">Long text</option>
                    <option value="yes_no">Yes / No</option>
                    <option value="numeric">Number</option>
                    <option value="multiple_choice">Multiple choice</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    Max score
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={question.max_score ?? 5}
                      disabled={Boolean(templateId) || busy}
                      onChange={(event) =>
                        updateQuestion(index, { max_score: Number(event.target.value) || 0 })
                      }
                      className="w-16 rounded-md border border-slate-300 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-600">
                    <input
                      type="checkbox"
                      checked={question.required}
                      disabled={Boolean(templateId) || busy}
                      onChange={(event) =>
                        updateQuestion(index, { required: event.target.checked })
                      }
                    />
                    Required
                  </label>
                </div>

                {question.answer_type === "multiple_choice" && (
                  <label className="block text-xs text-slate-600">
                    Options (comma-separated)
                    <input
                      value={(question.options ?? []).join(", ")}
                      disabled={Boolean(templateId) || busy}
                      onChange={(event) =>
                        updateQuestion(index, {
                          options: event.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Option A, Option B, Option C"
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </label>
                )}

                <label className="block text-xs text-slate-600">
                  Rubric guidance (HR scoring criteria)
                  <input
                    value={String(question.rubric?.guidance ?? "")}
                    disabled={Boolean(templateId) || busy}
                    onChange={(event) =>
                      updateQuestion(index, {
                        rubric: { ...(question.rubric ?? {}), guidance: event.target.value },
                      })
                    }
                    placeholder="What constitutes a strong, verifiable job-related response..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </label>
              </div>
            ))}

            {!templateId ? (
              <button
                type="button"
                disabled={busy || questions.some((q) => !q.text.trim())}
                onClick={() =>
                  run("create_template", {
                    vacancy_id: vacancyId,
                    questions,
                    rubric: { passing_score: 70 },
                  })
                }
                className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {busy ? "Creating..." : "Create draft template"}
              </button>
            ) : (
              <div className="space-y-3 rounded-md bg-slate-50 p-3">
                <p className="text-sm">
                  Draft template created: <strong>{templateId}</strong>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run("publish_template", { template_id: templateId })}
                    className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Publish template
                  </button>
                  {!confirmInvite ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmInvite(true)}
                      className="rounded-md border border-blue-700 px-4 py-2 text-sm font-medium text-blue-700 disabled:opacity-50"
                    >
                      Invite candidate
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5">
                      <span className="text-xs font-medium text-amber-900">
                        Send screening invite to {candidateName || "this candidate"}?
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmInvite(false);
                          void run("invite", {
                            application_id: applicationId,
                            template_id: templateId,
                          });
                        }}
                        className="rounded bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Confirm invite
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmInvite(false)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {screening?.questions && screening.questions.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h4 className="font-semibold text-slate-900">Preserved Candidate Screening Answers</h4>
          <p className="mt-1 text-xs text-slate-500">
            Original candidate responses are stored verbatim alongside rubric criteria and are never overwritten by scoring or HR overrides.
          </p>
          <div className="mt-3 space-y-3">
            {screening.questions.map((q, idx) => {
              const ans = screening.answers?.[q.id] ?? "";
              return (
                <div key={q.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-500">
                    Question {idx + 1} ({q.answer_type.replace("_", " ")})
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-slate-900">{q.text}</p>
                  <p className="mt-2 rounded-md border border-slate-200 bg-white p-2.5 text-sm text-slate-800">
                    {ans.trim() ? ans : "No response submitted yet."}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {Boolean(evaluation || screening?.evaluation) && (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h4 className="font-semibold text-slate-900">Screening evaluation</h4>
          <div className="mt-4">
            <ScreeningEvaluation
              value={evaluation ?? screening?.evaluation}
              hrOverride={hrOverride}
              screeningStatus={screening?.status}
            />
          </div>
          <p className="mt-2 text-xs text-amber-700">
            Advisory assessment only. HR must review the candidate&apos;s answers and make the hiring decision.
          </p>
        </div>
      )}

      {screeningId && (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-semibold text-slate-900">HR Screening Evaluation Override</h4>
              <p className="mt-1 text-xs text-slate-500">
                Override advisory screening scoring or outcome with a mandatory audit reason. Original answers remain preserved.
              </p>
            </div>
            {hrOverride && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                Override Applied ({hrOverride.overridden_outcome.replaceAll("_", " ")})
              </span>
            )}
          </div>

          {hrOverride && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
              <p>
                <strong>HR Override Score:</strong>{" "}
                {hrOverride.overridden_score != null ? `${hrOverride.overridden_score}%` : "Outcome only"} ·{" "}
                <strong>Outcome:</strong> {hrOverride.overridden_outcome.replaceAll("_", " ")}
              </p>
              <p className="mt-1">
                <strong>Reason:</strong> {hrOverride.reason} (by {hrOverride.overridden_by})
              </p>
            </div>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">
              Override Score (0–100, optional)
              <input
                type="number"
                min={0}
                max={100}
                value={overrideScore}
                onChange={(e) => setOverrideScore(e.target.value)}
                placeholder="e.g. 92"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Override Outcome
              <select
                value={overrideOutcome}
                onChange={(e) => setOverrideOutcome(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="hr_approved">HR Approved</option>
                <option value="requires_clarification">Requires Clarification</option>
                <option value="failed_criterion">Failed Mandatory Criterion</option>
              </select>
            </label>
          </div>
          <label className="mt-3 block text-xs font-semibold text-slate-700">
            Override Audit Reason (min 5 characters)
            <textarea
              rows={2}
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Explain why HR is adjusting or confirming the advisory evaluation..."
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm text-slate-900"
            />
          </label>
          <button
            type="button"
            disabled={busy || overrideReason.trim().length < 5}
            onClick={() =>
              void run("override_screening", {
                screening_id: screeningId,
                overridden_score: overrideScore === "" ? null : Number(overrideScore),
                overridden_outcome: overrideOutcome,
                reason: overrideReason.trim(),
              })
            }
            className="mt-3 rounded-md border border-slate-800 bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Save HR Screening Override
          </button>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-semibold text-slate-900">Vacancy candidate rankings</h4>
            <p className="mt-1 text-xs text-slate-500">
              Review supporting evidence and provisional scores. Rankings do not make hiring decisions.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={loadRankings}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 disabled:opacity-50"
          >
            Load rankings
          </button>
        </div>
        {rankings !== null && <RankingCards value={rankings} applicationId={applicationId} />}
      </div>

      {message && <p role="status" className="text-sm text-green-700">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}