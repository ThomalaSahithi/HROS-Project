"use client";

import { useCallback, useEffect, useState } from "react";
import { LifeBuoy, Send, RefreshCw, CheckCircle2, Clock3 } from "lucide-react";

type SupportRequest = {
  id: string;
  category: string;
  subject: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "open" | "in_progress" | "waiting_for_information" | "resolved" | "closed";
  resolution_note: string | null;
  created_at: string;
  updated_at: string;
};

const CATEGORIES = [
  { value: "applicant_management", label: "Application / Status Question" },
  { value: "job_management", label: "Vacancy / Eligibility Question" },
  { value: "technical_issue", label: "Technical / Resume Upload Issue" },
  { value: "chatbot_issue", label: "HROS Assistant Issue" },
  { value: "access_permissions", label: "Account / Profile Access" },
  { value: "other", label: "Other HR Support" },
];

const PRIORITIES = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
] as const;

function statusBadge(status: SupportRequest["status"]) {
  switch (status) {
    case "resolved":
      return "bg-emerald-100 text-emerald-800";
    case "in_progress":
      return "bg-blue-100 text-blue-800";
    case "waiting_for_information":
      return "bg-amber-100 text-amber-800";
    case "closed":
      return "bg-slate-200 text-slate-700";
    default:
      return "bg-indigo-100 text-indigo-800";
  }
}

export default function CandidateSupportPanel() {
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [category, setCategory] = useState("applicant_management");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/support", { method: "GET", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load your support requests.");
      }
      setRequests(Array.isArray(data.supportRequests) ? data.supportRequests : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load support requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (subject.trim().length < 5) {
      setError("Please enter a subject of at least 5 characters.");
      return;
    }
    if (description.trim().length < 10) {
      setError("Please describe your question or issue in at least 10 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          priority,
          subject: subject.trim(),
          description: description.trim(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to submit support request.");
      }
      setSuccess("Your HR support request was submitted. Hospital HR has been notified and will respond here.");
      setSubject("");
      setDescription("");
      setPriority("normal");
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit support request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">HR Support</h2>
          <p className="mt-1 text-sm text-slate-500">
            Contact the hospital recruitment team for interview rescheduling help, application questions, or technical issues.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRequests()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 size={16} className="shrink-0 text-emerald-700" />
          {success}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <LifeBuoy size={20} />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900">Submit a Request to HR</h3>
              <p className="text-xs text-slate-500">HR will receive an instant notification.</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cand-support-cat" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Category
              </label>
              <select
                id="cand-support-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cand-support-priority" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Priority
              </label>
              <select
                id="cand-support-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500"
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="cand-support-subject" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Subject *
            </label>
            <input
              id="cand-support-subject"
              type="text"
              required
              minLength={5}
              maxLength={150}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Question about my upcoming interview slot"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label htmlFor="cand-support-desc" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Details *
            </label>
            <textarea
              id="cand-support-desc"
              rows={4}
              required
              minLength={10}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain how the HR team can help you..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
          >
            <Send size={15} />
            {submitting ? "Submitting..." : "Send to HR Support"}
          </button>
        </form>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">Your Support Requests</h3>
              <p className="text-xs text-slate-500">Track HR responses and resolution status.</p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {requests.length} total
            </span>
          </div>

          {loading ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading your support history...</p>
          ) : requests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
              <Clock3 size={24} className="mx-auto text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">No support requests yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Use the form to message the hospital HR team anytime.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => (
                <article key={req.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">{req.subject}</h4>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge(req.status)}`}>
                      {req.status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">
                    {req.description}
                  </p>
                  {req.resolution_note && (
                    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                        HR Response
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-emerald-950">
                        {req.resolution_note}
                      </p>
                    </div>
                  )}
                  <p className="mt-2.5 text-[11px] text-slate-400">
                    Submitted{" "}
                    {new Intl.DateTimeFormat("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    }).format(new Date(req.created_at))}
                    {" · "}Priority: {req.priority}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
