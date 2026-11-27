"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import ApplicationStatusControl from "@/components/application-status-control";

type Application = {
  id: string;
  status: string;
  applied_at: string;
  updated_at: string;
  candidate_id: string;
  candidate_name: string;
  candidate_email: string | null;
  qualifications: string | null;
  experience_years: number | null;
  job_id: string;
  job_title: string;
  department: string | null;
  match_score: number | null;
};

const statuses = [
  "submitted",
  "applied",
  "under_review",
  "shortlisted",
  "interview_scheduled",
  "selected",
  "rejected",
  "withdrawn",
];

const labels: Record<string, string> = {
  submitted: "Submitted",
  applied: "Applied",
  under_review: "Under Review",
  shortlisted: "Shortlisted",
  interview_scheduled: "Interview Scheduled",
  selected: "Selected",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

const colors: Record<string, string> = {
  submitted: "bg-blue-50 text-blue-700 ring-blue-200",
  applied: "bg-blue-50 text-blue-700 ring-blue-200",
  under_review: "bg-amber-50 text-amber-700 ring-amber-200",
  shortlisted: "bg-green-50 text-green-700 ring-green-200",
  interview_scheduled: "bg-purple-50 text-purple-700 ring-purple-200",
  selected: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  rejected: "bg-red-50 text-red-700 ring-red-200",
  withdrawn: "bg-slate-100 text-slate-600 ring-slate-200",
};

function label(status: string) {
  return labels[status] ?? status.replace(/_/g, " ");
}

function badge(status: string) {
  return colors[status] ?? "bg-slate-100 text-slate-700 ring-slate-200";
}

function formatDate(value: string) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "Not available";

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function initials(name: string) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part[0]?.toUpperCase()).join("") || "C";
}

export default function ApplicationsDirectory({
  applications,
}: {
  applications: Application[];
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();

    return applications.filter((application) => {
      const matchesSearch = !term || [
        application.candidate_name,
        application.candidate_email ?? "",
        application.job_title,
        application.department ?? "",
        application.qualifications ?? "",
      ].some((value) => value.toLowerCase().includes(term));

      const matchesStatus =
        statusFilter === "all" || application.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [applications, search, statusFilter]);

  const scoredCount = applications.filter(
    (application) => application.match_score !== null &&
      Number.isFinite(application.match_score)
  ).length;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 bg-gradient-to-r from-white to-blue-50/60 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold text-slate-900">
              Applications & Ranking
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Search candidates, review evidence and manage application progress.
            </p>
          </div>
          <div className="rounded-xl bg-blue-50 px-4 py-2 text-sm text-blue-800">
            <span className="font-bold">{scoredCount}</span>
            <span className="ml-1">of {applications.length} scored</span>
          </div>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_250px]">
          <label className="block">
            <span className="sr-only">Search applications</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search candidate, email, vacancy or qualification..."
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
            />
          </label>

          <label className="block">
            <span className="sr-only">Filter application status</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
            >
              <option value="all">All application statuses</option>
              {statuses.map((status) => (
                <option key={status} value={status}>{label(status)}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="mt-3 text-xs text-slate-500">
          Showing {filtered.length} of {applications.length} applications
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className="p-10 text-center">
          <h4 className="font-semibold text-slate-800">
            No applications found
          </h4>
          <p className="mt-2 text-sm text-slate-500">
            {applications.length === 0
              ? "New candidate applications will appear here."
              : "Try another search term or application status."}
          </p>
          {(search || statusFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
              }}
              className="mt-4 text-sm font-semibold text-blue-700 hover:text-blue-900"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filtered.map((application) => (
            <article
              key={application.id}
              className="p-5 transition hover:bg-blue-50/30 sm:p-6"
            >
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex min-w-0 gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-sm font-bold text-white">
                    {initials(application.candidate_name)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h4 className="break-words font-bold text-slate-900">
                      {application.candidate_name}
                    </h4>
                    <p className="mt-1 break-all text-sm text-slate-500">
                      {application.candidate_email || "No email provided"}
                    </p>
                    <p className="mt-3 font-semibold text-slate-800">
                      {application.job_title}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      {application.department || "General department"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                  <span className={`inline-flex rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${badge(application.status)}`}>
                    {label(application.status)}
                  </span>

                  <Link
                    href={`/recruiter/applications/${encodeURIComponent(application.id)}`}
                    className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
                  >
                    Review application
                  </Link>
                </div>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">Qualification</p>
                  <p className="mt-1 text-sm font-semibold text-slate-800">
                    {application.qualifications || "Not provided"}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">Experience</p>
                  <p className="mt-1 text-sm font-semibold text-slate-800">
                    {application.experience_years == null
                      ? "Not provided"
                      : `${application.experience_years} years`}
                  </p>
                </div>

                <div className="rounded-xl bg-blue-50 p-3">
                  <p className="text-xs font-medium text-blue-700">Match score</p>
                  {application.match_score == null ||
                  !Number.isFinite(application.match_score) ? (
                    <p className="mt-1 text-sm font-semibold text-slate-600">
                      Not calculated
                    </p>
                  ) : (
                    <>
                      <p className="mt-1 text-lg font-bold text-blue-900">
                        {application.match_score.toFixed(1)}%
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-blue-100">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{
                            width: `${Math.max(0, Math.min(100, application.match_score))}%`,
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">Applied date</p>
                  <p className="mt-1 text-sm font-semibold text-slate-800">
                    {formatDate(application.applied_at)}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-500">
                  Application ID: {application.id}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    Update status
                  </span>
                  <ApplicationStatusControl
                    applicationId={application.id}
                    currentStatus={application.status}
                  />
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}