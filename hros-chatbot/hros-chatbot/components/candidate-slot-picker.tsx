"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, Clock, CheckCircle2 } from "lucide-react";

type ProposedSlot = {
  id: string;
  application_id: string;
  interview_round: string;
  scheduled_at: string;
  duration_minutes: number;
  timezone?: string;
  interview_mode: "online" | "onsite" | "phone";
  meeting_link?: string | null;
  location?: string | null;
  candidate_message?: string | null;
  status: "available" | "booked" | "expired";
  job_title?: string;
  department?: string | null;
};

function formatSlotTime(value: string, tz?: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: tz || undefined,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  }
}

export default function CandidateSlotPicker() {
  const router = useRouter();
  const [slots, setSlots] = useState<ProposedSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [confirmSlotId, setConfirmSlotId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadSlots() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/interviews/slots", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (response.ok && Array.isArray(data.slots)) {
        setSlots(data.slots.filter((s: ProposedSlot) => s.status === "available"));
      }
    } catch {
      // Gracefully hide if unavailable
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSlots();
  }, []);

  async function bookSlot(slotId: string) {
    setBookingId(slotId);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/interviews/slots/${encodeURIComponent(slotId)}/book`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to book this interview slot.");
      }
      setConfirmSlotId(null);
      setMessage("Interview slot confirmed! Reminders (24h and 1h before) have been scheduled automatically.");
      await loadSlots();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Slot booking failed.");
    } finally {
      setBookingId(null);
    }
  }

  if (loading) {
    return null;
  }

  if (slots.length === 0 && !message && !error) {
    return null;
  }

  return (
    <div className="mb-6 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-indigo-950">
            <Calendar size={18} className="text-indigo-700" aria-hidden="true" />
            Proposed Interview Slots — Choose Your Time
          </h3>
          <p className="mt-1 text-xs text-indigo-900/80">
            Hospital HR has proposed the following time slots. Confirming one slot books your interview immediately and schedules 24h and 1h reminders.
          </p>
        </div>
      </div>

      {message && (
        <p role="status" className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 size={16} aria-hidden="true" />
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {slots.length > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {slots.map((slot) => (
            <div key={slot.id} className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900">{slot.interview_round}</p>
                  <p className="text-xs font-medium text-blue-700">
                    {slot.job_title || "Your application"}
                    {slot.department ? ` · ${slot.department}` : ""}
                  </p>
                </div>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-indigo-800">
                  {slot.interview_mode}
                </span>
              </div>

              <div className="mt-3 space-y-1 text-xs text-slate-700">
                <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <Clock size={13} className="text-indigo-600" aria-hidden="true" />
                  {formatSlotTime(slot.scheduled_at, slot.timezone)} ({slot.timezone || "Asia/Kolkata"})
                </p>
                <p>Duration: {slot.duration_minutes} minutes</p>
                {slot.location && <p>Location: {slot.location}</p>}
                {slot.candidate_message && (
                  <p className="mt-1 rounded bg-slate-50 p-2 text-slate-600">
                    {slot.candidate_message}
                  </p>
                )}
              </div>

              <div className="mt-4">
                {confirmSlotId === slot.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={bookingId === slot.id}
                      onClick={() => void bookSlot(slot.id)}
                      className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                    >
                      {bookingId === slot.id ? "Booking..." : "Yes, book this slot"}
                    </button>
                    <button
                      type="button"
                      disabled={bookingId === slot.id}
                      onClick={() => setConfirmSlotId(null)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={bookingId !== null}
                    onClick={() => setConfirmSlotId(slot.id)}
                    className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    Select &amp; Confirm Slot
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
