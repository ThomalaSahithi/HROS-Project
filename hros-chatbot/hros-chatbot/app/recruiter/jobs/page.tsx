"use client";

import Link from "next/link";
import DashboardLayout from "@/components/dashboard-layout";
import VacancyRequirementsModal from "@/components/vacancy-requirements-modal";
import { useCallback, useEffect, useMemo, useState } from "react";

type JobStatus = "draft" | "published" | "closed";

type Job = {
  id: string;
  title: string;
  department: string | null;
  description: string | null;
  qualifications: string | null;
  experience_required: string | null;
  employment_type: string | null;
  salary_range: string | null;
  status: JobStatus;
  application_deadline: string | null;
  created_at: string;
};

type JobForm = {
  title: string;
  department: string;
  description: string;
  qualifications: string;
  experience_required: string;
  employment_type: string;
  salary_range: string;
  application_deadline: string;
};

type StatusFilter = "all" | JobStatus;

const emptyForm: JobForm = {
  title: "",
  department: "",
  description: "",
  qualifications: "",
  experience_required: "",
  employment_type: "",
  salary_range: "",
  application_deadline: "",
};

const statusLabels: Record<JobStatus, string> = {
  draft: "Draft",
  published: "Published",
  closed: "Closed",
};

const statusStyles: Record<JobStatus, string> = {
  draft: "bg-amber-50 text-amber-800 ring-amber-200",
  published: "bg-green-50 text-green-800 ring-green-200",
  closed: "bg-slate-100 text-slate-700 ring-slate-200",
};

function toForm(job: Job): JobForm {
  return {
    title: job.title ?? "",
    department: job.department ?? "",
    description: job.description ?? "",
    qualifications: job.qualifications ?? "",
    experience_required: job.experience_required ?? "",
    employment_type: job.employment_type ?? "",
    salary_range: job.salary_range ?? "",
    application_deadline: job.application_deadline ?? "",
  };
}

function formatDate(value: string | null) {
  if (!value) return "Not specified";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "Not specified";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export default function RecruiterJobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [changingId, setChangingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<JobForm>(emptyForm);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/recruiter/jobs", {
        method: "GET",
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to load vacancies.");
      }
      setJobs(Array.isArray(result.jobs) ? result.jobs : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load vacancies.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const counts = useMemo(
    () => ({
      total: jobs.length,
      draft: jobs.filter((job) => job.status === "draft").length,
      published: jobs.filter((job) => job.status === "published").length,
      closed: jobs.filter((job) => job.status === "closed").length,
    }),
    [jobs]
  );

  const visibleJobs = useMemo(() => {
    const term = search.trim().toLowerCase();
    return jobs.filter((job) => {
      const matchesStatus = filter === "all" || job.status === filter;
      const matchesSearch =
        !term ||
        job.title.toLowerCase().includes(term) ||
        (job.department ?? "").toLowerCase().includes(term) ||
        (job.description ?? "").toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [jobs, filter, search]);

  function openCreateForm() {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
    setSuccess("");
    setFormOpen(true);
  }

  function openEditForm(job: Job) {
    setEditingId(job.id);
    setForm(toForm(job));
    setError("");
    setSuccess("");
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeForm() {
    if (saving) return;
    setFormOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  }

  function updateField(field: keyof JobForm, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }));
  }

  async function submitForm(status: "draft" | "published") {
    if (form.title.trim().length === 0) {
      setError("Enter a job title before saving the vacancy.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const payload = {
        ...form,
        application_deadline: form.application_deadline || null,
        status,
      };
      const response = await fetch("/api/recruiter/jobs", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { ...payload, jobId: editingId } : payload),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to save the vacancy.");
      }

      setSuccess(
        editingId
          ? `"${result.job.title}" updated successfully.`
          : status === "published"
            ? `"${result.job.title}" published successfully.`
            : `"${result.job.title}" saved as a draft.`
      );
      setFormOpen(false);
      setEditingId(null);
      setForm(emptyForm);
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the vacancy.");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(job: Job, status: JobStatus) {
    const action = status === "published" ? "publish" : status === "closed" ? "close" : "reopen";
    if (
      status === "closed" &&
      !window.confirm(`Close the vacancy "${job.title}"? Candidates will no longer be able to apply.`)
    ) {
      return;
    }

    setChangingId(job.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/recruiter/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: job.id, status }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Unable to ${action} this vacancy.`);
      }
      setSuccess(
        `"${job.title}" ${status === "published" ? "published" : status === "closed" ? "closed" : "reopened and published"} successfully.`
      );
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Unable to ${action} this vacancy.`);
    } finally {
      setChangingId(null);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100";

  const labelClass = "mb-2 block text-sm font-semibold text-slate-700";

  return (
    <DashboardLayout role="hr" name="HR Manager" email="">
      <div className="mx-auto max-w-7xl space-y-7 px-5 py-7 sm:px-7">
        <Link
          href="/recruiter"
          className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900"
        >
          <span aria-hidden="true">←</span> Back to HR Dashboard
        </Link>

        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-blue-700 via-indigo-700 to-violet-700 p-6 text-white shadow-lg sm:p-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-100">
              Recruitment workspace
            </p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">
              Job Vacancy Management
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-blue-100">
              Create, publish and manage your hospital&apos;s recruitment opportunities.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadJobs()}
              disabled={loading}
              className="rounded-xl border border-white/40 bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              {loading ? "Refreshing..." : "Refresh Vacancies"}
            </button>
            <button
              type="button"
              onClick={openCreateForm}
              className="rounded-xl bg-white px-4 py-3 text-sm font-bold text-blue-800 shadow-sm transition hover:bg-blue-50"
            >
              + Create Vacancy
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </div>
        )}
        {success && (
          <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
            {success}
          </div>
        )}

        <section aria-label="Vacancy statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Total Vacancies", count: counts.total, color: "text-blue-700", bg: "bg-blue-50", icon: "▦" },
            { label: "Drafts", count: counts.draft, color: "text-amber-700", bg: "bg-amber-50", icon: "✎" },
            { label: "Published", count: counts.published, color: "text-green-700", bg: "bg-green-50", icon: "✓" },
            { label: "Closed", count: counts.closed, color: "text-slate-700", bg: "bg-slate-100", icon: "▣" },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">{item.label}</p>
                <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.bg} text-lg font-bold ${item.color}`}>
                  {item.icon}
                </span>
              </div>
              <p className={`mt-3 text-3xl font-bold ${item.color}`}>{item.count}</p>
            </div>
          ))}
        </section>

        {formOpen && (
          <section aria-label={editingId ? "Edit vacancy form" : "Create vacancy form"} className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-blue-50/60 p-5 sm:p-6">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  Vacancy details
                </p>
                <h2 className="mt-1 text-xl font-bold text-slate-900">
                  {editingId ? "Edit Vacancy" : "Create New Vacancy"}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Only published vacancies are visible to candidates.
                </p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                disabled={saving}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>

            <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
              <div>
                <label htmlFor="job-title" className={labelClass}>Job Title *</label>
                <input id="job-title" maxLength={150} required value={form.title} onChange={(event) => updateField("title", event.target.value)} placeholder="e.g. Staff Nurse" className={inputClass} />
              </div>
              <div>
                <label htmlFor="job-department" className={labelClass}>Department</label>
                <input id="job-department" maxLength={120} value={form.department} onChange={(event) => updateField("department", event.target.value)} placeholder="e.g. Nursing" className={inputClass} />
              </div>
              <div>
                <label htmlFor="job-employment" className={labelClass}>Employment Type</label>
                <select id="job-employment" value={form.employment_type} onChange={(event) => updateField("employment_type", event.target.value)} className={inputClass}>
                  <option value="">Select employment type</option>
                  <option value="Full-time">Full-time</option>
                  <option value="Part-time">Part-time</option>
                  <option value="Contract">Contract</option>
                  <option value="Temporary">Temporary</option>
                  <option value="Internship">Internship</option>
                </select>
              </div>
              <div>
                <label htmlFor="job-experience" className={labelClass}>Experience Required</label>
                <input id="job-experience" maxLength={300} value={form.experience_required} onChange={(event) => updateField("experience_required", event.target.value)} placeholder="e.g. 2-4 years" className={inputClass} />
              </div>
              <div>
                <label htmlFor="job-salary" className={labelClass}>Salary Range</label>
                <input id="job-salary" maxLength={120} value={form.salary_range} onChange={(event) => updateField("salary_range", event.target.value)} placeholder="e.g. Rs. 25,000 - Rs. 35,000 per month" className={inputClass} />
              </div>
              <div>
                <label htmlFor="job-deadline" className={labelClass}>Application Deadline</label>
                <input id="job-deadline" type="date" value={form.application_deadline} onChange={(event) => updateField("application_deadline", event.target.value)} className={inputClass} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="job-description" className={labelClass}>Job Description</label>
                <textarea id="job-description" maxLength={10000} rows={5} value={form.description} onChange={(event) => updateField("description", event.target.value)} placeholder="Describe the role, responsibilities and working environment..." className={`${inputClass} resize-y`} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="job-qualifications" className={labelClass}>Qualifications</label>
                <textarea id="job-qualifications" maxLength={5000} rows={3} value={form.qualifications} onChange={(event) => updateField("qualifications", event.target.value)} placeholder="List required education, registration or certifications..." className={`${inputClass} resize-y`} />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 border-t border-slate-100 bg-slate-50/70 p-5 sm:px-6">
              <button type="button" disabled={saving} onClick={() => void submitForm("draft")} className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50">
                {saving ? "Saving..." : editingId ? "Save as Draft" : "Save Draft"}
              </button>
              <button type="button" disabled={saving} onClick={() => void submitForm("published")} className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50">
                {saving ? "Saving..." : editingId ? "Save & Publish" : "Publish Vacancy"}
              </button>
            </div>
            <p className="px-5 pb-5 text-xs text-slate-500 sm:px-6">
              The hospital ID is assigned securely from your signed-in HR profile; it is not entered in this form.
            </p>
          </section>
        )}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Your Hospital Vacancies</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Manage vacancy details, publication status and candidate rankings.
                </p>
              </div>
              <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700">
                {visibleJobs.length} shown
              </span>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-[1fr_230px]">
              <input
                aria-label="Search vacancies"
                type="search"
                placeholder="Search by title, department or description..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className={inputClass}
              />
              <select
                aria-label="Filter vacancies by status"
                value={filter}
                onChange={(event) => setFilter(event.target.value as StatusFilter)}
                className={inputClass}
              >
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Loading vacancies...
            </div>
          ) : visibleJobs.length === 0 ? (
            <div className="p-10 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-2xl text-slate-500">
                +
              </div>
              <h3 className="mt-4 font-semibold text-slate-800">No vacancies found</h3>
              <p className="mt-2 text-sm text-slate-500">
                Create a vacancy or adjust your search and status filter.
              </p>
              {search || filter !== "all" ? (
                <button type="button" onClick={() => { setSearch(""); setFilter("all"); }} className="mt-3 text-sm font-semibold text-blue-700 hover:text-blue-900">
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-4 bg-slate-50/60 p-4 sm:p-5 xl:grid-cols-2">
              {visibleJobs.map((job) => (
                <article key={job.id} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words text-lg font-bold text-slate-900">{job.title}</h3>
                      <p className="mt-1 text-sm font-medium text-blue-700">{job.department || "General Department"}</p>
                    </div>
                    <span className={`inline-flex shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${statusStyles[job.status]}`}>
                      {statusLabels[job.status]}
                    </span>
                  </div>

                  {job.description && (
                    <p className="mt-4 line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                      {job.description}
                    </p>
                  )}

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {[
                      { label: "Employment", value: job.employment_type },
                      { label: "Experience", value: job.experience_required },
                      { label: "Salary range", value: job.salary_range },
                      { label: "Application deadline", value: formatDate(job.application_deadline) },
                    ].map((item) => (
                      <div key={item.label} className="rounded-xl bg-slate-50 p-3">
                        <p className="text-xs font-medium text-slate-500">{item.label}</p>
                        <p className="mt-1 break-words text-sm font-semibold text-slate-800">
                          {item.value || "Not specified"}
                        </p>
                      </div>
                    ))}
                  </div>

                  {job.qualifications && (
                    <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
                      <p className="text-xs font-semibold text-blue-800">Qualifications</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-700">
                        {job.qualifications}
                      </p>
                    </div>
                  )}

                  <div className="mt-auto flex flex-wrap gap-2 border-t border-slate-100 pt-4 mt-5">
                    <Link
                      href={`/recruiter/jobs/${job.id}/applicants`}
                      className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
                    >
                      View Applicants & Rankings
                    </Link>
                    <VacancyRequirementsModal vacancyId={job.id} vacancyTitle={job.title} />
                    <button type="button" onClick={() => openEditForm(job)} className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
                      Edit
                    </button>
                    {job.status !== "published" && (
                      <button
                        type="button"
                        disabled={changingId === job.id}
                        onClick={() => void changeStatus(job, "published")}
                        className="rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
                      >
                        {changingId === job.id ? "Updating..." : job.status === "closed" ? "Reopen & Publish" : "Publish"}
                      </button>
                    )}
                    {job.status === "published" && (
                      <button
                        type="button"
                        disabled={changingId === job.id}
                        onClick={() => void changeStatus(job, "closed")}
                        className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        {changingId === job.id ? "Updating..." : "Close Vacancy"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <p className="pb-4 text-center text-xs text-slate-400">
          HROS - Hospital Recruitment Operating System
        </p>
      </div>
    </DashboardLayout>
  );
}