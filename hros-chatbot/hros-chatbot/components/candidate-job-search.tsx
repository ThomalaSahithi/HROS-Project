"use client";

import { useMemo, useState } from "react";
import ApplyButton from "@/components/apply-button";
import { Search, X } from "lucide-react";

type Job = {
  id: string;
  title: string;
  department: string | null;
  description: string | null;
  qualifications: string | null;
  experience_required: string | null;
  employment_type: string | null;
  application_deadline: string | null;
};

function formatDate(value: string | null) {
  if (!value) return "Not specified";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not specified";

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export default function CandidateJobSearch({ jobs }: { jobs: Job[] }) {
  const [search, setSearch] = useState("");

  const filteredJobs = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return jobs;

    return jobs.filter((job) =>
      [
        job.title,
        job.department,
        job.description,
        job.qualifications,
        job.experience_required,
        job.employment_type,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }, [jobs, search]);

  return (
    <div>
      <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label
          htmlFor="candidate-job-search"
          className="mb-2 block text-sm font-semibold text-slate-700"
        >
          Search vacancies
        </label>

        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
          <Search size={19} className="shrink-0 text-slate-400" />

          <input
            id="candidate-job-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by job title, department, qualification or keyword..."
            className="min-w-0 flex-1 bg-transparent py-3 text-sm text-slate-800 outline-none placeholder:text-slate-400"
          />

          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-200 hover:text-slate-800"
            >
              <X size={17} />
            </button>
          )}
        </div>

        <p className="mt-2 text-xs text-slate-500" aria-live="polite">
          Showing {filteredJobs.length} of {jobs.length} vacancies
        </p>
      </div>

      {filteredJobs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <Search size={30} className="mx-auto text-slate-400" />
          <h3 className="mt-3 text-lg font-semibold text-slate-800">
            No matching vacancies
          </h3>
          <p className="mt-2 text-sm text-slate-500">
            Try another job title, department or keyword.
          </p>
          <button
            type="button"
            onClick={() => setSearch("")}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {filteredJobs.map((job) => (
            <article
              key={job.id}
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-xl font-bold text-slate-900">
                    {job.title}
                  </h3>
                  <p className="mt-1 text-sm font-medium text-blue-600">
                    {job.department || "General Department"}
                  </p>
                </div>

                <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                  Published
                </span>
              </div>

              <p className="mt-4 text-sm leading-6 text-slate-600">
                {job.description || "No job description available."}
              </p>

              <div className="mt-5 space-y-3 border-t pt-4 text-sm">
                <div>
                  <span className="font-semibold text-slate-800">
                    Qualification:
                  </span>
                  <p className="mt-1 text-slate-600">
                    {job.qualifications || "Not specified"}
                  </p>
                </div>

                <div>
                  <span className="font-semibold text-slate-800">
                    Experience:
                  </span>
                  <p className="mt-1 text-slate-600">
                    {job.experience_required || "Not specified"}
                  </p>
                </div>

                <div className="flex flex-wrap justify-between gap-2">
                  <p className="text-slate-600">
                    <span className="font-semibold text-slate-800">
                      Employment:
                    </span>{" "}
                    {job.employment_type || "Not specified"}
                  </p>

                  <p className="text-slate-500">
                    Deadline: {formatDate(job.application_deadline)}
                  </p>
                </div>
              </div>

              <ApplyButton jobId={job.id} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
