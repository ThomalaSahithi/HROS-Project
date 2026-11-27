"use client";

import { useEffect, useState } from "react";

type Question = {
  id: string;
  text: string;
  answer_type: "short_text" | "long_text" | "multiple_choice" | "yes_no" | "numeric";
  required?: boolean;
  options?: string[];
};

type ScreeningData = {
  screening_id: string;
  status: string;
  questions: Question[];
  answers?: Record<string, unknown>;
};

type Props = {
  screeningId: string;
  jobTitle: string;
};

export default function CandidateScreening({ screeningId, jobTitle }: Props) {
  const [screening, setScreening] = useState<ScreeningData | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const locked =
    screening?.status === "submitted" ||
    screening?.status === "completed" ||
    screening?.status === "needs_hr_review";

  useEffect(() => {
    let active = true;

    async function loadScreening() {
      try {
        const response = await fetch(
          `/api/screenings/${encodeURIComponent(screeningId)}`,
          { cache: "no-store" }
        );
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.detail || data.error || "Unable to load assessment.");
        }

        if (!active) return;

        setScreening(data);
        const savedAnswers = data.answers ?? {};
        const normalized: Record<string, string> = {};

        for (const [key, value] of Object.entries(savedAnswers)) {
          normalized[key] = value == null ? "" : String(value);
        }

        setAnswers(normalized);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to load assessment.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadScreening();
    return () => {
      active = false;
    };
  }, [screeningId]);

  async function saveResponses(submit: boolean) {
    if (!screening || locked) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/screenings/${encodeURIComponent(screeningId)}/responses`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers, submit }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to save responses.");
      }

      if (submit) {
        setScreening((current) =>
          current ? { ...current, status: data.status || "submitted" } : current
        );
        setMessage(
          data.status === "incomplete"
            ? "Some required answers are missing. Please review the questions."
            : "Your assessment has been submitted."
        );
      } else {
        setMessage("Your progress has been saved.");
        if (data.status) {
          setScreening((current) =>
            current ? { ...current, status: data.status } : current
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save responses.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Loading screening assessment...</div>;
  }

  if (error && !screening) {
    return <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">{error}</div>;
  }

  if (!screening) return null;

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900">{jobTitle}</h3>
          <p className="mt-1 text-xs text-slate-500">Candidate screening assessment</p>
        </div>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold capitalize text-blue-700">
          {screening.status.replace(/_/g, " ")}
        </span>
      </div>

      {locked ? (
        <p className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">
          Your responses have been submitted. The HR team will review your assessment.
        </p>
      ) : (
        <>
          <div className="mt-5 space-y-5">
            {screening.questions.map((question, index) => (
              <div key={question.id}>
                <label className="mb-2 block text-sm font-medium text-slate-800">
                  {index + 1}. {question.text}
                  {question.required !== false && <span className="text-red-600"> *</span>}
                </label>

                {question.answer_type === "long_text" ? (
                  <textarea
                    rows={4}
                    value={answers[question.id] ?? ""}
                    disabled={saving}
                    onChange={(event) =>
                      setAnswers((current) => ({ ...current, [question.id]: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-blue-500"
                  />
                ) : question.answer_type === "multiple_choice" ? (
                  <select
                    value={answers[question.id] ?? ""}
                    disabled={saving}
                    onChange={(event) =>
                      setAnswers((current) => ({ ...current, [question.id]: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm"
                  >
                    <option value="">Choose an answer</option>
                    {(question.options ?? []).map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                ) : question.answer_type === "yes_no" ? (
                  <select
                    value={answers[question.id] ?? ""}
                    disabled={saving}
                    onChange={(event) =>
                      setAnswers((current) => ({ ...current, [question.id]: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm"
                  >
                    <option value="">Choose an answer</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                ) : (
                  <input
                    type={question.answer_type === "numeric" ? "number" : "text"}
                    value={answers[question.id] ?? ""}
                    disabled={saving}
                    onChange={(event) =>
                      setAnswers((current) => ({ ...current, [question.id]: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-blue-500"
                  />
                )}
              </div>
            ))}
          </div>

          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
          {message && <p className="mt-4 text-sm text-green-700">{message}</p>}

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => saveResponses(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save progress"}
            </button>
            {!confirmSubmit ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmSubmit(true)}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Submit assessment
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5">
                <span className="text-xs font-medium text-amber-900">
                  Final submission locks your answers. Confirm?
                </span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setConfirmSubmit(false);
                    void saveResponses(true);
                  }}
                  className="rounded-md bg-blue-700 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  Confirm submit
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmSubmit(false)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </article>
  );
}