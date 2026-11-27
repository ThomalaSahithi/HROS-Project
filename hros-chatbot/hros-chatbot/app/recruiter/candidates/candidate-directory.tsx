"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

type CandidateApplication = {
  id: string;
  status: string;
  applied_at: string | null;
  updated_at: string | null;
  job_id: string;
  job_title: string;
  department: string | null;
};

type CandidateRecord = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  qualifications: string | null;
  experience_years: number | null;
  applications: CandidateApplication[];
};

const statusLabels: Record<string, string> = {
  submitted: "Submitted",
  under_review: "Under Review",
  shortlisted: "Shortlisted",
  interview_scheduled: "Interview Scheduled",
  selected: "Selected",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

const statusClasses: Record<string, string> = {
  submitted: "bg-blue-50 text-blue-700 ring-blue-200",
  under_review: "bg-amber-50 text-amber-700 ring-amber-200",
  shortlisted: "bg-green-50 text-green-700 ring-green-200",
  interview_scheduled: "bg-purple-50 text-purple-700 ring-purple-200",
  selected: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  rejected: "bg-red-50 text-red-700 ring-red-200",
  withdrawn: "bg-slate-100 text-slate-600 ring-slate-200",
};

const statusOptions = [
  "submitted",
  "under_review",
  "shortlisted",
  "interview_scheduled",
  "selected",
  "rejected",
  "withdrawn",
];

function formatDate(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function candidateInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "C";
}

function statusLabel(status: string) {
  return statusLabels[status] ?? status.replace(/_/g, " ");
}

function statusClass(status: string) {
  return statusClasses[status] ?? "bg-slate-100 text-slate-700 ring-slate-200";
}

export default function CandidateDirectory({ candidates }: { candidates: CandidateRecord[] }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filteredCandidates = useMemo(() => {
    const term = search.trim().toLowerCase();

    return candidates.filter((candidate) => {
      const matchesSearch = !term || [
        candidate.full_name,
        candidate.email ?? "",
        candidate.phone ?? "",
        candidate.qualifications ?? "",
        ...candidate.applications.flatMap((application) => [
          application.job_title,
          application.department ?? "",
        ]),
      ].some((value) => value.toLowerCase().includes(term));

      const matchesStatus =
        statusFilter === "all" ||
        candidate.applications.some((application) => application.status === statusFilter);

      return matchesSearch && matchesStatus;
    });
  }, [candidates, search, statusFilter]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 bg-gradient-to-r from-white to-blue-50/60 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Candidate Directory</h2>
            <p className="mt-1 text-sm text-slate-500">
              Showing {filteredCandidates.length} of {candidates.length} candidates
            </p>
          </div>
          <Link
            href="/recruiter/applications"
            className="inline-flex items-center rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
          >
            Open application management <span className="ml-2" aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_260px]">
          <label className="block">
            <span className="sr-only">Search candidates</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, email, phone, qualification or vacancy..."
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
            />
          </label>

          <label className="block">
            <span className="sr-only">Filter by application status</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
            >
              <option value="all">All application statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>{statusLabel(status)}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {filteredCandidates.length === 0 ? (
        <div className="p-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-2xl">
            <span aria-hidden="true">⌕</span>
          </div>
          <h3 className="mt-4 font-semibold text-slate-800">No candidates found</h3>
          <p className="mt-2 text-sm text-slate-500">
            {candidates.length === 0
              ? "Candidates will appear here after they apply to your hospital's published vacancies."
              : "Try changing your search term or application-status filter."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 bg-slate-50/70 p-4 sm:p-5 xl:grid-cols-2">
          {filteredCandidates.map((candidate) => {
            const expanded = expandedId === candidate.id;
            const latestApplication = candidate.applications[0];

            return (
              <article
                key={candidate.id}
                className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
              >
                <div className="p-5">
                  <div className="flex items-start gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-sm font-bold text-white shadow-sm">
                      {candidateInitials(candidate.full_name)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-base font-bold text-slate-900">
                        {candidate.full_name}
                      </h3>
                      <p className="mt-1 break-all text-sm text-slate-600">
                        {candidate.email || "No email provided"}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {candidate.phone || "No phone provided"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-blue-50/80 p-3">
                      <p className="text-xs font-medium text-blue-700">Applications</p>
                      <p className="mt-1 text-xl font-bold text-blue-950">
                        {candidate.applications.length}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs font-medium text-slate-500">Experience</p>
                      <p className="mt-1 text-xl font-bold text-slate-900">
                        {candidate.experience_years == null
                          ? "—"
                          : `${candidate.experience_years} yrs`}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                        Qualification
                      </p>
                      <p className="mt-1 text-sm leading-5 text-slate-700">
                        {candidate.qualifications || "Not provided"}
                      </p>
                    </div>

                    {latestApplication && (
                      <div className="border-t border-slate-100 pt-3">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Latest application status
                        </p>
                        <span className={`inline-flex rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${statusClass(latestApplication.status)}`}>
                          {statusLabel(latestApplication.status)}
                        </span>
                        <p className="mt-2 text-sm text-slate-600">
                          {latestApplication.job_title}
                        </p>
                        {latestApplication.department && (
                          <p className="mt-1 text-xs text-slate-500">
                            {latestApplication.department}
                          </p>
                        )}
                      </div>
                    )}

                    {!latestApplication && (
                      <p className="border-t border-slate-100 pt-3 text-sm text-slate-500">
                        No applications recorded.
                      </p>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                    <Link
                      href={`/recruiter/candidates/${encodeURIComponent(candidate.id)}`}
                      className="inline-flex flex-1 items-center justify-center rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
                    >
                      View full profile
                    </Link>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : candidate.id)}
                      aria-expanded={expanded}
                      className="inline-flex flex-1 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                    >
                      {expanded ? "Hide history" : "Application history"}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="border-t border-blue-100 bg-blue-50/40 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold text-slate-900">Application history</h4>
                      <span className="text-xs text-slate-500">
                        {candidate.applications.length} records
                      </span>
                    </div>

                    {candidate.applications.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-500">
                        No application history is available.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-3">
                        {candidate.applications.map((application) => (
                          <div
                            key={application.id}
                            className="rounded-xl border border-slate-200 bg-white p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="break-words font-semibold text-slate-900">
                                  {application.job_title}
                                </p>
                                <p className="mt-1 text-sm text-slate-500">
                                  {application.department || "General department"}
                                </p>
                                <p className="mt-2 text-xs text-slate-500">
                                  Applied: {formatDate(application.applied_at)}
                                </p>
                              </div>
                              <span className={`inline-flex shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${statusClass(application.status)}`}>
                                {statusLabel(application.status)}
                              </span>
                            </div>
                            <div className="mt-3 border-t border-slate-100 pt-3">
                              <Link
                                href={`/recruiter/applications/${encodeURIComponent(application.id)}`}
                                className="text-sm font-semibold text-blue-700 hover:text-blue-900"
                              >
                                Review application →
                              </Link>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-slate-500">
                        Profile details are read-only in this version.
                      </p>
                      <Link
                        href="/recruiter/applications"
                        className="rounded-lg border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50"
                      >
                        Manage application statuses
                      </Link>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}