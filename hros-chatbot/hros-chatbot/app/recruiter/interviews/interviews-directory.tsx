"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Clock3, Search, Users, Video, MapPin, Phone, RefreshCw } from "lucide-react";
import { InterviewScheduler } from "@/components/interview-scheduler";

type Interview = {
  id: string;
  application_id: string;
  interview_round: string;
  scheduled_at: string;
  duration_minutes: number;
  interview_mode: "online" | "onsite" | "phone";
  meeting_link: string | null;
  location: string | null;
  candidate_message: string | null;
  interview_status: "scheduled" | "completed" | "cancelled" | "no_show";
  job_title: string;
  candidate_name: string;
};

const statusStyles: Record<string, string> = {
  scheduled: "bg-blue-100 text-blue-800",
  completed: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-red-100 text-red-700",
  no_show: "bg-amber-100 text-amber-800",
};

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function ModeIcon({ mode }: { mode: Interview["interview_mode"] }) {
  if (mode === "online") return <Video size={16} />;
  if (mode === "onsite") return <MapPin size={16} />;
  return <Phone size={16} />;
}

export default function InterviewsDirectory({
  interviews,
}: {
  interviews: Interview[];
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [mode, setMode] = useState("all");

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();

    return interviews.filter((interview) => {
      const matchesSearch =
        !term ||
        interview.candidate_name?.toLowerCase().includes(term) ||
        interview.job_title?.toLowerCase().includes(term) ||
        interview.interview_round?.toLowerCase().includes(term);

      const matchesStatus =
        status === "all" || interview.interview_status === status;

      const matchesMode =
        mode === "all" || interview.interview_mode === mode;

      return matchesSearch && matchesStatus && matchesMode;
    });
  }, [interviews, search, status, mode]);

  const counts = {
    scheduled: interviews.filter((item) => item.interview_status === "scheduled").length,
    completed: interviews.filter((item) => item.interview_status === "completed").length,
    cancelled: interviews.filter((item) => item.interview_status === "cancelled").length,
    noShow: interviews.filter((item) => item.interview_status === "no_show").length,
  };

  const sorted = [...filtered].sort(
    (a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
  );

  return (
    <div className="mx-auto max-w-7xl space-y-7 p-4 sm:p-6 lg:p-8">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-r from-indigo-700 via-blue-700 to-cyan-600 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-blue-100">HR WORKSPACE</p>
            <h1 className="mt-2 text-3xl font-bold">Interview Management</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">
              View interview appointments across your hospital, track outcomes and manage candidate schedules.
            </p>
          </div>
          <div className="rounded-2xl bg-white/15 p-4">
            <CalendarDays size={34} />
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
          <p className="text-sm font-medium text-slate-500">Scheduled</p>
          <p className="mt-2 text-3xl font-bold text-blue-700">{counts.scheduled}</p>
        </div>
        <div className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
          <p className="text-sm font-medium text-slate-500">Completed</p>
          <p className="mt-2 text-3xl font-bold text-emerald-700">{counts.completed}</p>
        </div>
        <div className="rounded-2xl border border-red-100 bg-white p-5 shadow-sm">
          <p className="text-sm font-medium text-slate-500">Cancelled</p>
          <p className="mt-2 text-3xl font-bold text-red-600">{counts.cancelled}</p>
        </div>
        <div className="rounded-2xl border border-amber-100 bg-white p-5 shadow-sm">
          <p className="text-sm font-medium text-slate-500">No-show</p>
          <p className="mt-2 text-3xl font-bold text-amber-600">{counts.noShow}</p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Interview appointments</h2>
            <p className="mt-1 text-sm text-slate-500">
              {filtered.length} of {interviews.length} interviews
            </p>
          </div>
          <span className="inline-flex items-center gap-2 text-sm text-slate-500">
            <Users size={16} /> Hospital interview records
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <label className="relative block md:col-span-1">
            <Search size={17} className="absolute left-3 top-3 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search candidate, vacancy or round"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </label>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700"
            aria-label="Filter by interview status"
          >
            <option value="all">All statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="no_show">No-show</option>
          </select>
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700"
            aria-label="Filter by interview mode"
          >
            <option value="all">All interview modes</option>
            <option value="online">Online</option>
            <option value="onsite">Onsite</option>
            <option value="phone">Telephone</option>
          </select>
        </div>
      </section>

      <section className="space-y-4">
        {sorted.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <CalendarDays size={34} className="mx-auto text-slate-300" />
            <h3 className="mt-3 font-semibold text-slate-800">No matching interviews</h3>
            <p className="mt-1 text-sm text-slate-500">
              Try changing your search or filters. Interviews can be scheduled from a candidate application.
            </p>
          </div>
        ) : (
          sorted.map((interview) => (
            <article
              key={interview.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold text-slate-900">
                      {interview.candidate_name || "Candidate"}
                    </h3>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusStyles[interview.interview_status] || "bg-slate-100 text-slate-700"}`}>
                      {interview.interview_status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-indigo-700">
                    {interview.job_title || "Vacancy"} · {interview.interview_round}
                  </p>
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800">
                  <CalendarDays size={16} />
                  {formatDate(interview.scheduled_at)}
                </div>
              </div>

              <div className="mt-5 grid gap-3 text-sm text-slate-600 sm:grid-cols-3">
                <p className="flex items-center gap-2">
                  <Clock3 size={16} className="shrink-0 text-slate-400" />
                  {interview.duration_minutes} minutes
                </p>
                <p className="flex items-center gap-2">
                  <ModeIcon mode={interview.interview_mode} />
                  {interview.interview_mode === "phone" ? "Telephone" : interview.interview_mode === "onsite" ? "Onsite" : "Online"}
                </p>
                {interview.location && (
                  <p className="flex items-center gap-2 break-words">
                    <MapPin size={16} className="shrink-0 text-slate-400" />
                    {interview.location}
                  </p>
                )}
              </div>

              {interview.candidate_message && (
                <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                  <strong className="text-slate-800">Candidate instructions:</strong> {interview.candidate_message}
                </p>
              )}

              {interview.meeting_link && (
                <a
                  href={interview.meeting_link}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block break-all text-sm font-semibold text-blue-700 underline"
                >
                  Open meeting link
                </a>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-xs text-slate-400">Application ID: {interview.application_id}</p>
                <div className="w-full sm:w-auto sm:min-w-56">
                  <InterviewScheduler applicationId={interview.application_id} />
                </div>
              </div>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
