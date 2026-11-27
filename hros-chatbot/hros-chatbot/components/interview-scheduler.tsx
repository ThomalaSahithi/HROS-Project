"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { X, ChevronLeft, ChevronRight, CalendarPlus, ClipboardCheck } from "lucide-react";

type InterviewStatus = "scheduled" | "completed" | "cancelled" | "no_show";
type InterviewMode = "online" | "onsite" | "phone";

type InterviewReminder = {
  id: string;
  reminder_type: "24h_before" | "1h_before";
  scheduled_for: string;
  status: "scheduled" | "sent" | "cancelled";
  idempotency_key: string;
};

type InterviewHistoryItem = {
  id: string;
  event_type: string;
  actor_name: string;
  details: string;
  scheduled_at: string;
  created_at: string;
};

type Interview = {
  id: string;
  application_id: string;
  interview_round: string;
  scheduled_at: string;
  duration_minutes: number;
  timezone?: string;
  interview_mode: InterviewMode;
  meeting_link: string | null;
  location: string | null;
  candidate_message: string | null;
  interview_status: InterviewStatus;
  created_at: string;
  reminders?: InterviewReminder[];
  history?: InterviewHistoryItem[];
};

type ProposedSlot = {
  id: string;
  application_id: string;
  interview_round: string;
  scheduled_at: string;
  duration_minutes: number;
  timezone: string;
  interview_mode: InterviewMode;
  meeting_link: string | null;
  location: string | null;
  candidate_message: string | null;
  status: "available" | "booked" | "expired" | "cancelled";
};

type InterviewFeedbackRecord = {
  id?: string;
  interview_id?: string;
  overall_rating: number;
  technical_score: number | null;
  communication_score: number | null;
  culture_fit_score: number | null;
  strengths: string | null;
  concerns: string | null;
  recommendation: string;
  detailed_notes: string | null;
  submitted_by?: string | null;
  submitted_at?: string | null;
};

type FormState = {
  interviewRound: string;
  scheduledDate: string;
  scheduledTime: string;
  durationMinutes: string;
  timezone: string;
  interviewMode: InterviewMode;
  meetingLink: string;
  location: string;
  candidateMessage: string;
};

type FeedbackFormState = {
  overallRating: string;
  technicalScore: string;
  communicationScore: string;
  jobReadinessScore: string;
  recommendation: string;
  strengths: string;
  concerns: string;
  detailedNotes: string;
};

const emptyForm: FormState = {
  interviewRound: "Initial Interview",
  scheduledDate: "",
  scheduledTime: "",
  durationMinutes: "30",
  timezone: "Asia/Kolkata",
  interviewMode: "phone",
  meetingLink: "",
  location: "",
  candidateMessage: "",
};

const emptyFeedbackForm: FeedbackFormState = {
  overallRating: "4",
  technicalScore: "8",
  communicationScore: "8",
  jobReadinessScore: "8",
  recommendation: "hire",
  strengths: "",
  concerns: "",
  detailedNotes: "",
};

function toLocalDateTimeValue(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function splitLocalDateTime(value: string) {
  const localValue = toLocalDateTimeValue(value);
  if (!localValue) return { scheduledDate: "", scheduledTime: "" };
  const [date, time = ""] = localValue.split("T");
  return { scheduledDate: date, scheduledTime: time.slice(0, 5) };
}

function parseDateValue(value: string): Date | null {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
    ? parsed
    : null;
}

function dateToInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDateForPicker(value: string) {
  const date = parseDateValue(value);
  if (!date) return "Choose interview date";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

const interviewTimeOptions = Array.from({ length: 65 }, (_, index) => {
  const totalMinutes = 6 * 60 + index * 15;
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const label = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(2020, 0, 1, hour, minute));
  return { value, label };
});

function formatInterviewDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function statusLabel(status: InterviewStatus) {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function InterviewScheduler({
  applicationId,
}: {
  applicationId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [proposedSlots, setProposedSlots] = useState<ProposedSlot[]>([]);
  const [feedbackByInterview, setFeedbackByInterview] = useState<
    Record<string, InterviewFeedbackRecord | null>
  >({});
  const [activeFeedbackId, setActiveFeedbackId] = useState<string | null>(null);
  const [feedbackForm, setFeedbackForm] = useState<FeedbackFormState>(emptyFeedbackForm);
  const [savingFeedback, setSavingFeedback] = useState(false);

  const [scheduleMode, setScheduleMode] = useState<"direct" | "propose">("direct");
  const [stagedSlots, setStagedSlots] = useState<
    Array<{
      interview_round: string;
      scheduled_at: string;
      duration_minutes: number;
      timezone: string;
      interview_mode: InterviewMode;
      meeting_link: string | null;
      location: string | null;
      candidate_message: string | null;
    }>
  >([]);

  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmReschedule, setConfirmReschedule] = useState(false);
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    interview: Interview;
    nextStatus: InterviewStatus;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  async function loadInterviews() {
    setLoadingList(true);
    setError("");
    try {
      const [intRes, slotsRes] = await Promise.all([
        fetch(`/api/interviews?applicationId=${encodeURIComponent(applicationId)}`, {
          cache: "no-store",
        }),
        fetch(`/api/interviews/slots?application_id=${encodeURIComponent(applicationId)}`, {
          cache: "no-store",
        }),
      ]);
      const result = await intRes.json();
      if (!intRes.ok) {
        throw new Error(result.error || "Unable to load interview records.");
      }
      const list: Interview[] = Array.isArray(result.interviews) ? result.interviews : [];
      setInterviews(list);

      if (slotsRes.ok) {
        const slotsData = await slotsRes.json().catch(() => ({}));
        setProposedSlots(Array.isArray(slotsData.slots) ? slotsData.slots : []);
      }

      // Load saved feedback for each interview
      const fbEntries = await Promise.all(
        list.map(async (iv) => {
          try {
            const fbRes = await fetch(`/api/interviews/${iv.id}/feedback`, { cache: "no-store" });
            if (!fbRes.ok) return [iv.id, null] as const;
            const fbJson = await fbRes.json().catch(() => ({}));
            const record = fbJson.feedback ?? (Array.isArray(fbJson.items) ? fbJson.items[0] : null);
            return [iv.id, record ?? null] as const;
          } catch {
            return [iv.id, null] as const;
          }
        })
      );
      setFeedbackByInterview(Object.fromEntries(fbEntries));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load interviews.");
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    if (open) void loadInterviews();
    // Load only when the scheduler is opened. applicationId is stable per row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, applicationId]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function startReschedule(interview: Interview) {
    setScheduleMode("direct");
    setEditingId(interview.id);
    setConfirmReschedule(false);
    const localSchedule = splitLocalDateTime(interview.scheduled_at);
    setForm({
      interviewRound: interview.interview_round,
      scheduledDate: localSchedule.scheduledDate ?? "",
      scheduledTime: localSchedule.scheduledTime ?? "",
      durationMinutes: String(interview.duration_minutes),
      timezone: interview.timezone ?? "Asia/Kolkata",
      interviewMode: interview.interview_mode,
      meetingLink: interview.meeting_link ?? "",
      location: interview.location ?? "",
      candidateMessage: interview.candidate_message ?? "",
    });
    const existingDate = parseDateValue(localSchedule.scheduledDate ?? "");
    if (existingDate) {
      setCalendarMonth(new Date(existingDate.getFullYear(), existingDate.getMonth(), 1));
    }
    setCalendarOpen(false);
    setError("");
    setNotice("");
  }

  function resetForm() {
    setEditingId(null);
    setConfirmReschedule(false);
    setForm(emptyForm);
    setCalendarOpen(false);
    setError("");
  }

  function validateCurrentForm(): { scheduledIso: string; duration: number } | null {
    if (!form.scheduledDate || !form.scheduledTime) {
      setError("Choose an interview date from the calendar and a time from the list.");
      return null;
    }
    const scheduledDate = new Date(`${form.scheduledDate}T${form.scheduledTime}:00`);
    if (Number.isNaN(scheduledDate.getTime())) {
      setError("Choose a valid interview date and time.");
      return null;
    }
    if (scheduledDate.getTime() <= Date.now()) {
      setError("The interview date and time must be in the future.");
      return null;
    }
    const duration = Number(form.durationMinutes);
    if (!Number.isInteger(duration) || duration < 15 || duration > 240) {
      setError("Interview duration must be between 15 and 240 minutes.");
      return null;
    }
    if (!form.interviewRound.trim() || form.interviewRound.trim().length > 100) {
      setError("Enter an interview round name (maximum 100 characters).");
      return null;
    }
    if (form.interviewMode === "online" && !form.meetingLink.trim()) {
      setError("Enter the online meeting link.");
      return null;
    }
    if (form.interviewMode === "onsite" && !form.location.trim()) {
      setError("Enter the interview location.");
      return null;
    }
    return { scheduledIso: scheduledDate.toISOString(), duration };
  }

  function stageProposedSlot() {
    setError("");
    setNotice("");
    const validated = validateCurrentForm();
    if (!validated) return;
    if (stagedSlots.length >= 10) {
      setError("You can propose up to 10 time slots at once.");
      return;
    }
    setStagedSlots((prev) => [
      ...prev,
      {
        interview_round: form.interviewRound.trim(),
        scheduled_at: validated.scheduledIso,
        duration_minutes: validated.duration,
        timezone: form.timezone,
        interview_mode: form.interviewMode,
        meeting_link: form.meetingLink.trim() || null,
        location: form.location.trim() || null,
        candidate_message: form.candidateMessage.trim() || null,
      },
    ]);
    setForm((prev) => ({ ...prev, scheduledTime: "" }));
  }

  async function publishProposedSlots() {
    setError("");
    setNotice("");
    let slotsToSend = [...stagedSlots];

    if (slotsToSend.length === 0) {
      const validated = validateCurrentForm();
      if (!validated) return;
      slotsToSend = [
        {
          interview_round: form.interviewRound.trim(),
          scheduled_at: validated.scheduledIso,
          duration_minutes: validated.duration,
          timezone: form.timezone,
          interview_mode: form.interviewMode,
          meeting_link: form.meetingLink.trim() || null,
          location: form.location.trim() || null,
          candidate_message: form.candidateMessage.trim() || null,
        },
      ];
    }

    setLoading(true);
    try {
      const response = await fetch("/api/interviews/slots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          application_id: applicationId,
          slots: slotsToSend,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Unable to publish proposed slots.");
      }
      setNotice(
        `${slotsToSend.length} interview slot${slotsToSend.length > 1 ? "s" : ""} sent to candidate for self-selection.`
      );
      setStagedSlots([]);
      resetForm();
      await loadInterviews();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to publish proposed slots.");
    } finally {
      setLoading(false);
    }
  }

  async function executeSaveInterview(scheduledIso: string, duration: number) {
    setLoading(true);
    try {
      const payload = {
        interviewRound: form.interviewRound.trim(),
        scheduledAt: scheduledIso,
        durationMinutes: duration,
        timezone: form.timezone,
        interviewMode: form.interviewMode,
        meetingLink: form.meetingLink.trim() || null,
        location: form.location.trim() || null,
        candidateMessage: form.candidateMessage.trim() || null,
        ...(editingId ? { interviewStatus: "scheduled" } : {}),
      };
      const response = await fetch(
        editingId ? `/api/interviews/${editingId}` : "/api/interviews",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(editingId ? payload : { applicationId, ...payload }),
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Unable to save interview.");
      }

      setNotice(
        editingId ? "Interview rescheduled successfully." : "Interview scheduled successfully."
      );
      resetForm();
      await loadInterviews();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save interview.");
    } finally {
      setLoading(false);
    }
  }

  async function submitInterview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (scheduleMode === "propose" && !editingId) {
      await publishProposedSlots();
      return;
    }

    const validated = validateCurrentForm();
    if (!validated) return;

    if (editingId && !confirmReschedule) {
      setConfirmReschedule(true);
      return;
    }

    await executeSaveInterview(validated.scheduledIso, validated.duration);
  }

  async function executeChangeInterviewStatus(
    interview: Interview,
    nextStatus: InterviewStatus
  ) {
    setPendingStatusChange(null);
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/interviews/${interview.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interviewStatus: nextStatus }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Unable to update interview status.");
      }
      setNotice(`Interview marked ${statusLabel(nextStatus).toLowerCase()}.`);
      await loadInterviews();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update interview.");
    } finally {
      setLoading(false);
    }
  }

  function openFeedbackForm(interview: Interview) {
    const existing = feedbackByInterview[interview.id];
    if (existing) {
      setFeedbackForm({
        overallRating: String(existing.overall_rating ?? 4),
        technicalScore:
          existing.technical_score !== null && existing.technical_score !== undefined
            ? String(existing.technical_score)
            : "",
        communicationScore:
          existing.communication_score !== null && existing.communication_score !== undefined
            ? String(existing.communication_score)
            : "",
        jobReadinessScore:
          existing.culture_fit_score !== null && existing.culture_fit_score !== undefined
            ? String(existing.culture_fit_score)
            : "",
        recommendation: existing.recommendation || "hire",
        strengths: existing.strengths || "",
        concerns: existing.concerns || "",
        detailedNotes: existing.detailed_notes || "",
      });
    } else {
      setFeedbackForm(emptyFeedbackForm);
    }
    setActiveFeedbackId(interview.id);
    setError("");
    setNotice("");
  }

  async function saveInterviewFeedback(interviewId: string) {
    setSavingFeedback(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/interviews/${interviewId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overall_rating: Number(feedbackForm.overallRating),
          technical_score: feedbackForm.technicalScore === "" ? null : Number(feedbackForm.technicalScore),
          communication_score:
            feedbackForm.communicationScore === "" ? null : Number(feedbackForm.communicationScore),
          job_readiness_score:
            feedbackForm.jobReadinessScore === "" ? null : Number(feedbackForm.jobReadinessScore),
          recommendation: feedbackForm.recommendation,
          strengths: feedbackForm.strengths,
          concerns: feedbackForm.concerns,
          detailed_notes: feedbackForm.detailedNotes,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Unable to save interview feedback.");
      }
      setNotice("Structured interview feedback saved.");
      setActiveFeedbackId(null);
      await loadInterviews();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save interview feedback.");
    } finally {
      setSavingFeedback(false);
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const calendarYear = calendarMonth.getFullYear();
  const calendarMonthIndex = calendarMonth.getMonth();
  const firstWeekday = new Date(calendarYear, calendarMonthIndex, 1).getDay();
  const calendarDays = Array.from(
    { length: 42 },
    (_, index) => new Date(calendarYear, calendarMonthIndex, index - firstWeekday + 1)
  );
  const monthFormatter = new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
  });
  const minimumCalendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const canGoToPreviousMonth =
    calendarYear > minimumCalendarMonth.getFullYear() ||
    (calendarYear === minimumCalendarMonth.getFullYear() &&
      calendarMonthIndex > minimumCalendarMonth.getMonth());

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
      >
        Schedule / Manage Interview
      </button>

      {open && typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-[2px] sm:p-6"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !loading && !savingFeedback) {
                setOpen(false);
              }
            }}
          >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="interview-dialog-title"
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl sm:p-7"
          >
            <header className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 id="interview-dialog-title" className="text-xl font-bold">
                  Interview Scheduling &amp; Feedback
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Schedule directly, propose time slots for candidate self-selection, or record job-related interview feedback.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={loading || savingFeedback}
                aria-label="Close interview scheduling"
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-40"
              >
                <X size={16} aria-hidden="true" /> Close
              </button>
            </header>

            {notice && (
              <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">
                {notice}
              </p>
            )}
            {error && (
              <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}

            {/* Existing Interviews */}
            <section className="mb-6">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="font-semibold">Existing interviews</h3>
                <button
                  type="button"
                  onClick={() => void loadInterviews()}
                  disabled={loadingList || loading}
                  className="text-sm font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                >
                  {loadingList ? "Refreshing..." : "Refresh"}
                </button>
              </div>

              {loadingList ? (
                <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                  Loading interview records...
                </p>
              ) : interviews.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-500">
                  No interviews have been scheduled for this application yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {interviews.map((interview) => {
                    const savedFeedback = feedbackByInterview[interview.id];
                    const isFeedbackOpen = activeFeedbackId === interview.id;
                    const isPendingThis = pendingStatusChange?.interview.id === interview.id;

                    return (
                      <article key={interview.id} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold">{interview.interview_round}</p>
                            <p className="mt-1 text-sm text-slate-600">
                              {formatInterviewDate(interview.scheduled_at)} - {interview.duration_minutes} minutes ({interview.timezone ?? "Asia/Kolkata"})
                            </p>
                            <p className="mt-1 text-sm text-slate-600">
                              {interview.interview_mode === "online"
                                ? "Online"
                                : interview.interview_mode === "onsite"
                                  ? "Onsite"
                                  : "Telephone"}
                              {interview.location ? ` - ${interview.location}` : ""}
                            </p>
                            {interview.meeting_link && (
                              <a
                                href={interview.meeting_link}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-1 inline-block break-all text-sm text-blue-700 underline"
                              >
                                Open meeting link
                              </a>
                            )}
                            {interview.candidate_message && (
                              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                                Candidate instructions: {interview.candidate_message}
                              </p>
                            )}
                            {Array.isArray(interview.reminders) && interview.reminders.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {interview.reminders.map((rem) => (
                                  <span
                                    key={rem.id}
                                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                      rem.status === "cancelled"
                                        ? "bg-slate-100 text-slate-500 line-through"
                                        : "bg-indigo-50 text-indigo-700"
                                    }`}
                                  >
                                    {rem.reminder_type === "24h_before" ? "24h reminder" : "1h reminder"}: {rem.status}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              interview.interview_status === "scheduled"
                                ? "bg-blue-100 text-blue-800"
                                : interview.interview_status === "completed"
                                  ? "bg-green-100 text-green-800"
                                  : interview.interview_status === "cancelled"
                                    ? "bg-red-100 text-red-700"
                                    : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {statusLabel(interview.interview_status)}
                          </span>
                        </div>

                        {savedFeedback && !isFeedbackOpen && (
                          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                            <p className="font-semibold">
                              Feedback recorded: {savedFeedback.overall_rating}/5 · Recommendation:{" "}
                              <span className="uppercase">{savedFeedback.recommendation.replace(/_/g, " ")}</span>
                            </p>
                            {savedFeedback.strengths && (
                              <p className="mt-1">
                                <strong>Strengths:</strong> {savedFeedback.strengths}
                              </p>
                            )}
                            {savedFeedback.concerns && (
                              <p className="mt-0.5">
                                <strong>Concerns:</strong> {savedFeedback.concerns}
                              </p>
                            )}
                          </div>
                        )}

                        {isPendingThis && pendingStatusChange && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                            <span>
                              Confirm updating this interview status to{" "}
                              <strong>{statusLabel(pendingStatusChange.nextStatus)}</strong>?
                            </span>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setPendingStatusChange(null)}
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700"
                              >
                                Keep current
                              </button>
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() =>
                                  void executeChangeInterviewStatus(
                                    pendingStatusChange.interview,
                                    pendingStatusChange.nextStatus
                                  )
                                }
                                className="rounded-md bg-amber-700 px-2.5 py-1 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                              >
                                Confirm update
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          {interview.interview_status === "scheduled" && (
                            <>
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() => startReschedule(interview)}
                                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                Reschedule
                              </button>
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() =>
                                  setPendingStatusChange({ interview, nextStatus: "completed" })
                                }
                                className="rounded-lg bg-green-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                              >
                                Mark completed
                              </button>
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() =>
                                  setPendingStatusChange({ interview, nextStatus: "no_show" })
                                }
                                className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                              >
                                Mark no-show
                              </button>
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() =>
                                  setPendingStatusChange({ interview, nextStatus: "cancelled" })
                                }
                                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          {(interview.interview_status === "scheduled" ||
                            interview.interview_status === "completed") && (
                            <button
                              type="button"
                              disabled={loading || savingFeedback}
                              onClick={() =>
                                isFeedbackOpen
                                  ? setActiveFeedbackId(null)
                                  : openFeedbackForm(interview)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                            >
                              <ClipboardCheck size={14} aria-hidden="true" />
                              {isFeedbackOpen
                                ? "Hide feedback form"
                                : savedFeedback
                                  ? "Edit feedback"
                                  : "Record HR feedback"}
                            </button>
                          )}
                        </div>

                        {isFeedbackOpen && (
                          <div className="mt-3 space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
                            <p className="text-xs font-semibold text-indigo-900">
                              Structured Job-Related Interview Feedback (HR only — evaluate role competencies, not personal traits)
                            </p>
                            <div className="grid gap-3 sm:grid-cols-4">
                              <label className="block text-xs font-medium text-slate-700">
                                Overall (1-5)
                                <select
                                  value={feedbackForm.overallRating}
                                  onChange={(e) =>
                                    setFeedbackForm((prev) => ({
                                      ...prev,
                                      overallRating: e.target.value,
                                    }))
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                >
                                  {[5, 4, 3, 2, 1].map((n) => (
                                    <option key={n} value={n}>
                                      {n} / 5
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="block text-xs font-medium text-slate-700">
                                Clinical/Technical (0-10)
                                <input
                                  type="number"
                                  min={0}
                                  max={10}
                                  step={0.5}
                                  value={feedbackForm.technicalScore}
                                  onChange={(e) =>
                                    setFeedbackForm((prev) => ({
                                      ...prev,
                                      technicalScore: e.target.value,
                                    }))
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </label>
                              <label className="block text-xs font-medium text-slate-700">
                                Communication (0-10)
                                <input
                                  type="number"
                                  min={0}
                                  max={10}
                                  step={0.5}
                                  value={feedbackForm.communicationScore}
                                  onChange={(e) =>
                                    setFeedbackForm((prev) => ({
                                      ...prev,
                                      communicationScore: e.target.value,
                                    }))
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </label>
                              <label className="block text-xs font-medium text-slate-700">
                                Role Readiness (0-10)
                                <input
                                  type="number"
                                  min={0}
                                  max={10}
                                  step={0.5}
                                  value={feedbackForm.jobReadinessScore}
                                  onChange={(e) =>
                                    setFeedbackForm((prev) => ({
                                      ...prev,
                                      jobReadinessScore: e.target.value,
                                    }))
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </label>
                            </div>
                            <label className="block text-xs font-medium text-slate-700">
                              Interviewer Recommendation
                              <select
                                value={feedbackForm.recommendation}
                                onChange={(e) =>
                                  setFeedbackForm((prev) => ({
                                    ...prev,
                                    recommendation: e.target.value,
                                  }))
                                }
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              >
                                <option value="strong_hire">Strong Hire / Strongly Recommend</option>
                                <option value="hire">Hire / Recommend</option>
                                <option value="undecided">Undecided / Needs Follow-up</option>
                                <option value="no_hire">Do Not Advance</option>
                                <option value="strong_no_hire">Strong Do Not Advance</option>
                              </select>
                            </label>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className="block text-xs font-medium text-slate-700">
                                Job-Related Strengths
                                <textarea
                                  rows={2}
                                  value={feedbackForm.strengths}
                                  onChange={(e) =>
                                    setFeedbackForm((prev) => ({ ...prev, strengths: e.target.value }))
                                  }
                                  placeholder="Verified clinical/technical competencies demonstrated..."
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </label>
                              <label className="block text-xs font-medium text-slate-700">
                                Skill Gaps / Concerns
                                <textarea
                                  rows={2}
                                  value={feedbackForm.concerns}
                                  onChange={(e) =>
                                    setFeedbackForm((prev) => ({ ...prev, concerns: e.target.value }))
                                  }
                                  placeholder="Areas requiring onboarding or verification..."
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </label>
                            </div>
                            <label className="block text-xs font-medium text-slate-700">
                              Detailed Notes
                              <textarea
                                rows={2}
                                value={feedbackForm.detailedNotes}
                                onChange={(e) =>
                                  setFeedbackForm((prev) => ({
                                    ...prev,
                                    detailedNotes: e.target.value,
                                  }))
                                }
                                placeholder="Objective examples from interview questions..."
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setActiveFeedbackId(null)}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingFeedback}
                                onClick={() => void saveInterviewFeedback(interview.id)}
                                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                              >
                                {savingFeedback ? "Saving..." : "Save feedback"}
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Proposed Candidate Slots */}
            {proposedSlots.length > 0 && (
              <section className="mb-6 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
                <h3 className="text-sm font-semibold text-blue-950">
                  HR-Proposed Slots (Candidate Self-Selection)
                </h3>
                <ul className="mt-2 space-y-2 text-xs text-slate-700">
                  {proposedSlots.map((slot) => (
                    <li
                      key={slot.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 shadow-sm"
                    >
                      <span>
                        <strong>{slot.interview_round}</strong> ·{" "}
                        {formatInterviewDate(slot.scheduled_at)} ({slot.duration_minutes}m,{" "}
                        {slot.timezone}) · {slot.interview_mode}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold uppercase ${
                          slot.status === "available"
                            ? "bg-blue-100 text-blue-800"
                            : slot.status === "booked"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {slot.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Schedule or Propose Slots Form */}
            <form onSubmit={submitInterview} className="space-y-4 border-t border-slate-200 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  {editingId
                    ? "Reschedule interview"
                    : scheduleMode === "propose"
                      ? "Propose interview slots for candidate choice"
                      : "Schedule a new interview"}
                </h3>
                {!editingId ? (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleMode("direct");
                        setError("");
                      }}
                      className={`rounded-md px-3 py-1 font-semibold transition ${
                        scheduleMode === "direct"
                          ? "bg-blue-600 text-white"
                          : "text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      Direct Book
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleMode("propose");
                        setError("");
                      }}
                      className={`inline-flex items-center gap-1 rounded-md px-3 py-1 font-semibold transition ${
                        scheduleMode === "propose"
                          ? "bg-blue-600 text-white"
                          : "text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <CalendarPlus size={13} aria-hidden="true" />
                      Propose Slots
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={resetForm}
                    disabled={loading}
                    className="text-sm font-medium text-slate-600 underline"
                  >
                    Cancel rescheduling
                  </button>
                )}
              </div>

              {scheduleMode === "propose" && !editingId && (
                <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-900">
                  Add one or more candidate time options below, then click <strong>Send proposed slots</strong>. When the candidate books one slot, conflicting slots are prevented automatically and 24h &amp; 1h reminders are scheduled.
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
                  Interview round
                  <input
                    value={form.interviewRound}
                    onChange={(event) => setField("interviewRound", event.target.value)}
                    required
                    maxLength={100}
                    placeholder="Initial Interview"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  />
                </label>

                <div className="block text-sm font-medium text-slate-700">
                  <span>Interview date</span>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={calendarOpen}
                    aria-label="Choose interview date from calendar"
                    onClick={() => {
                      if (!calendarOpen) {
                        const existingDate = parseDateValue(form.scheduledDate);
                        const monthToShow = existingDate ?? new Date();
                        setCalendarMonth(
                          new Date(monthToShow.getFullYear(), monthToShow.getMonth(), 1)
                        );
                      }
                      setCalendarOpen((value) => !value);
                    }}
                    className="mt-1 flex w-full items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-left text-slate-900 transition hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-200"
                  >
                    <span className={form.scheduledDate ? "text-slate-900" : "text-slate-400"}>
                      {formatDateForPicker(form.scheduledDate)}
                    </span>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="h-5 w-5 shrink-0 text-blue-700"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    >
                      <rect x="3.5" y="5" width="17" height="16" rx="2" />
                      <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" />
                      <path
                        d="M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>

                  {calendarOpen && (
                    <div
                      role="dialog"
                      aria-label="Interview date calendar"
                      className="mt-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
                    >
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={!canGoToPreviousMonth}
                          onClick={() =>
                            setCalendarMonth(
                              (current) =>
                                new Date(current.getFullYear(), current.getMonth() - 1, 1)
                            )
                          }
                          aria-label="Previous month"
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ChevronLeft size={18} aria-hidden="true" />
                        </button>
                        <p className="font-semibold text-slate-900">
                          {monthFormatter.format(calendarMonth)}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setCalendarMonth(
                              (current) =>
                                new Date(current.getFullYear(), current.getMonth() + 1, 1)
                            )
                          }
                          aria-label="Next month"
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
                        >
                          <ChevronRight size={18} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="mb-1 grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-500">
                        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
                          <div key={day} className="py-1">
                            {day}
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-1">
                        {calendarDays.map((day) => {
                          const inCurrentMonth = day.getMonth() === calendarMonthIndex;
                          const dayValue = dateToInputValue(day);
                          const isPast = day < today;
                          const isSelected = form.scheduledDate === dayValue;

                          return (
                            <button
                              key={dayValue}
                              type="button"
                              disabled={!inCurrentMonth || isPast}
                              onClick={() => {
                                setField("scheduledDate", dayValue);
                                setCalendarOpen(false);
                              }}
                              aria-pressed={isSelected}
                              className={`h-9 rounded-lg text-sm transition disabled:cursor-not-allowed ${
                                isSelected
                                  ? "bg-blue-600 font-semibold text-white"
                                  : inCurrentMonth && !isPast
                                    ? "text-slate-800 hover:bg-blue-50 hover:text-blue-700"
                                    : "text-slate-300"
                              }`}
                            >
                              {day.getDate()}
                            </button>
                          );
                        })}
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2">
                        <span className="text-xs text-slate-500">Past dates are unavailable.</span>
                        <button
                          type="button"
                          onClick={() => {
                            setField("scheduledDate", dateToInputValue(today));
                            setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                            setCalendarOpen(false);
                          }}
                          className="text-xs font-semibold text-blue-700 hover:text-blue-900"
                        >
                          Today
                        </button>
                      </div>
                    </div>
                  )}
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    Choose a date from the calendar.
                  </span>
                </div>

                <label className="block text-sm font-medium text-slate-700">
                  Interview time
                  <select
                    value={form.scheduledTime}
                    onChange={(event) => setField("scheduledTime", event.target.value)}
                    required={scheduleMode === "direct" || stagedSlots.length === 0}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  >
                    <option value="">Select an interview time</option>
                    {form.scheduledTime &&
                      !interviewTimeOptions.some((slot) => slot.value === form.scheduledTime) && (
                        <option value={form.scheduledTime}>
                          {new Intl.DateTimeFormat("en-IN", {
                            hour: "numeric",
                            minute: "2-digit",
                          }).format(new Date(`2020-01-01T${form.scheduledTime}:00`))}{" "}
                          (existing time)
                        </option>
                      )}
                    {interviewTimeOptions.map((slot) => (
                      <option key={slot.value} value={slot.value}>
                        {slot.label}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    Choose a time in 15-minute intervals.
                  </span>
                </label>

                <label className="block text-sm font-medium text-slate-700">
                  Duration
                  <select
                    value={form.durationMinutes}
                    onChange={(event) => setField("durationMinutes", event.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  >
                    {[15, 30, 45, 60, 90, 120, 180, 240].map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {minutes} minutes
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm font-medium text-slate-700">
                  Interview mode
                  <select
                    value={form.interviewMode}
                    onChange={(event) =>
                      setField("interviewMode", event.target.value as InterviewMode)
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  >
                    <option value="phone">Telephone</option>
                    <option value="online">Online</option>
                    <option value="onsite">Onsite</option>
                  </select>
                </label>

                <label className="block text-sm font-medium text-slate-700">
                  Timezone
                  <select
                    value={form.timezone}
                    onChange={(event) => setField("timezone", event.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="UTC">UTC</option>
                    <option value="America/New_York">America/New_York (EST/EDT)</option>
                    <option value="Europe/London">Europe/London (GMT/BST)</option>
                    <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                  </select>
                </label>
              </div>

              {form.interviewMode === "online" && (
                <label className="block text-sm font-medium text-slate-700">
                  Meeting link (HTTPS)
                  <input
                    type="url"
                    value={form.meetingLink}
                    onChange={(event) => setField("meetingLink", event.target.value)}
                    required={scheduleMode === "direct" || stagedSlots.length === 0}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  />
                </label>
              )}

              {form.interviewMode === "onsite" && (
                <label className="block text-sm font-medium text-slate-700">
                  Interview location
                  <input
                    value={form.location}
                    onChange={(event) => setField("location", event.target.value)}
                    required={scheduleMode === "direct" || stagedSlots.length === 0}
                    maxLength={500}
                    placeholder="Hospital name, building and room"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  />
                </label>
              )}

              <label className="block text-sm font-medium text-slate-700">
                Instructions for candidate (visible to candidate)
                <textarea
                  value={form.candidateMessage}
                  onChange={(event) => setField("candidateMessage", event.target.value)}
                  maxLength={2000}
                  rows={3}
                  placeholder="Please bring your original qualification and registration documents..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </label>

              {scheduleMode === "propose" && !editingId && (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Staged slot options ({stagedSlots.length})
                    </span>
                    <button
                      type="button"
                      onClick={stageProposedSlot}
                      className="rounded-lg border border-blue-300 bg-white px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      + Add option to list
                    </button>
                  </div>
                  {stagedSlots.length > 0 && (
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {stagedSlots.map((slot, index) => (
                        <li
                          key={`${slot.scheduled_at}-${index}`}
                          className="flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5"
                        >
                          <span>
                            {slot.interview_round} · {formatInterviewDate(slot.scheduled_at)} (
                            {slot.duration_minutes}m, {slot.timezone})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setStagedSlots((prev) => prev.filter((_, idx) => idx !== index))
                            }
                            className="font-semibold text-red-600 hover:underline"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {confirmReschedule && editingId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  <span>
                    Confirm rescheduling this interview? The candidate&apos;s appointment and 24h/1h reminders will be updated.
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReschedule(false)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="rounded-md bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      Yes, reschedule
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={loading}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={loading || loadingList}
                  className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading
                    ? "Saving..."
                    : editingId
                      ? "Save reschedule"
                      : scheduleMode === "propose"
                        ? "Send proposed slots"
                        : "Schedule interview"}
                </button>
              </div>
            </form>
          </section>
        </div>,
        document.body
      )}
    </>
  );
}