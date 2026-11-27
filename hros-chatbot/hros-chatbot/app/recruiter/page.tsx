import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BriefcaseBusiness,
  ClipboardList,
  Clock3,
  Users,
  CalendarDays,
  CheckCircle2,
  XCircle,
  FileText,
  ArrowRight,
} from "lucide-react";

import DashboardLayout from "@/components/dashboard-layout";
import SupportNotifications from "./support-notifications";
import { hrosFetch } from "@/lib/hros-api";

type JobSummary = {
  job_id: string;
  job_title: string;
  department?: string | null;
  total_applications?: number;
  pending_review?: number;
  shortlisted?: number;
  selected?: number;
  rejected?: number;
};

type HRSummary = {
  total_applications?: number;
  submitted?: number;
  under_review?: number;
  pending_review?: number;
  shortlisted?: number;
  interview_scheduled?: number;
  selected?: number;
  rejected?: number;
  withdrawn?: number;
  by_job?: JobSummary[];
};

export default async function RecruiterDashboard() {
  let profileResponse: Response;

  try {
    profileResponse = await hrosFetch("/chat/me", {
      method: "GET",
    });
  } catch {
    return (
      <main className="min-h-screen bg-slate-100 p-10">
        <h1 className="text-2xl font-bold text-red-600">
          Unable to connect to HROS
        </h1>
        <p className="mt-3 text-slate-700">
          Please try again when the backend is available.
        </p>
      </main>
    );
  }

  if (profileResponse.status === 401) {
    redirect("/auth/login?role=admin");
  }

  const profileResult = await profileResponse.json().catch(() => ({}));

  if (!profileResponse.ok || !profileResult.success || !profileResult.profile) {
    return (
      <main className="min-h-screen bg-slate-100 p-10">
        <h1 className="text-2xl font-bold text-red-600">
          Profile loading error
        </h1>
        <p className="mt-3 text-slate-700">
          {profileResult.error || "Unable to load your HROS profile."}
        </p>
      </main>
    );
  }

  const profile = profileResult.profile as {
    fullName?: string;
    email?: string;
    role?: string;
  };

  const role = String(profile.role || "").trim().toLowerCase();
  const allowedRoles = ["recruiter", "hr_manager", "admin"];

  if (!allowedRoles.includes(role)) {
    return (
      <main className="min-h-screen bg-slate-100 p-10">
        <h1 className="text-2xl font-bold text-red-600">Access denied</h1>
        <p className="mt-3">
          Your account does not have HR dashboard permission.
        </p>
        <p className="mt-2">Current database role: {role || "Not assigned"}</p>
      </main>
    );
  }

  let summary: HRSummary = {};
  let summaryError = "";

  try {
    const summaryResponse = await hrosFetch("/hr/summary");
    const summaryResult = await summaryResponse.json().catch(() => ({}));

    if (!summaryResponse.ok) {
      summaryError =
        summaryResult.detail ||
        summaryResult.error ||
        "Unable to load recruitment statistics.";
    } else {
      summary = summaryResult as HRSummary;
    }
  } catch {
    summaryError = "Unable to connect to recruitment statistics.";
  }

  const stats = [
    {
      label: "Total Applications",
      value: summary.total_applications ?? 0,
      Icon: ClipboardList,
      color: "from-blue-500 to-indigo-600",
      background: "bg-blue-50",
      text: "text-blue-700",
    },
    {
      label: "Pending Review",
      value: summary.pending_review ?? 0,
      Icon: Clock3,
      color: "from-amber-400 to-orange-500",
      background: "bg-amber-50",
      text: "text-amber-700",
    },
    {
      label: "Under Review",
      value: summary.under_review ?? 0,
      Icon: FileText,
      color: "from-cyan-400 to-blue-600",
      background: "bg-cyan-50",
      text: "text-cyan-700",
    },
    {
      label: "Shortlisted",
      value: summary.shortlisted ?? 0,
      Icon: Users,
      color: "from-emerald-400 to-green-600",
      background: "bg-emerald-50",
      text: "text-emerald-700",
    },
    {
      label: "Scheduled Interviews",
      value: summary.interview_scheduled ?? 0,
      Icon: CalendarDays,
      color: "from-violet-500 to-purple-600",
      background: "bg-violet-50",
      text: "text-violet-700",
    },
    {
      label: "Selected",
      value: summary.selected ?? 0,
      Icon: CheckCircle2,
      color: "from-teal-400 to-cyan-600",
      background: "bg-teal-50",
      text: "text-teal-700",
    },
    {
      label: "Rejected",
      value: summary.rejected ?? 0,
      Icon: XCircle,
      color: "from-rose-400 to-red-600",
      background: "bg-rose-50",
      text: "text-rose-700",
    },
    {
      label: "Withdrawn",
      value: summary.withdrawn ?? 0,
      Icon: BriefcaseBusiness,
      color: "from-slate-400 to-slate-600",
      background: "bg-slate-100",
      text: "text-slate-700",
    },
  ];

  const managementCards = [
    {
      title: "Job Vacancies",
      description:
        "Create, edit, publish and close your hospital recruitment positions.",
      href: "/recruiter/jobs",
      action: "Manage vacancies",
      Icon: BriefcaseBusiness,
      color: "bg-blue-100 text-blue-700",
    },
    {
      title: "Candidate Management",
      description:
        "Search candidates, review their profiles and view application history.",
      href: "/recruiter/candidates",
      action: "Open candidate directory",
      Icon: Users,
      color: "bg-violet-100 text-violet-700",
    },
    {
      title: "Application Tracking",
      description:
        "Review applications, examine ranking information and update candidate progress.",
      href: "/recruiter/applications",
      action: "Review applications",
      Icon: ClipboardList,
      color: "bg-emerald-100 text-emerald-700",
    },
    {
      title: "HR Support Management",
      description:
        "Review support requests, manage assignments and track request history.",
      href: "/recruiter/support",
      action: "Open support centre",
      Icon: FileText,
      color: "bg-orange-100 text-orange-700",
    },
  ];

  return (
    <DashboardLayout
      role="hr"
      name={profile.fullName || "HR Manager"}
      email={profile.email || ""}
      headerAction={<SupportNotifications />}
    >
      <div className="space-y-8">
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-900 p-7 text-white shadow-xl sm:p-9">
          <div className="relative z-10 max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-300">
              HROS Human Resources
            </p>
            <h1 className="mt-3 text-3xl font-bold sm:text-4xl">
              Welcome back, {profile.fullName || "HR Manager"}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-blue-100 sm:text-base">
              Manage hospital recruitment, review applications and track
              candidate progress from one workspace.
            </p>
            <Link
              href="/recruiter/applications"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-blue-900 shadow-lg transition hover:bg-blue-50"
            >
              Review applications
              <ArrowRight size={17} />
            </Link>
          </div>
          <div className="pointer-events-none absolute -right-12 -top-24 h-72 w-72 rounded-full border-[35px] border-white/5" />
          <div className="pointer-events-none absolute -bottom-32 right-36 h-64 w-64 rounded-full bg-blue-500/10 blur-2xl" />
        </section>

        <section>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Recruitment Overview
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Live application statistics for your hospital.
              </p>
            </div>
            <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700">
              Recruitment summary
            </span>
          </div>

          {summaryError && (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
            >
              {summaryError}
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => {
              const Icon = stat.Icon;

              return (
                <article
                  key={stat.label}
                  className="group relative overflow-hidden rounded-2xl border border-slate-100 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-lg"
                >
                  <div
                    className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${stat.color}`}
                  />
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-slate-500">
                      {stat.label}
                    </p>
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${stat.background} ${stat.text}`}
                    >
                      <Icon size={19} />
                    </span>
                  </div>
                  <p className="mt-4 text-3xl font-bold tracking-tight text-slate-900">
                    {stat.value}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Hospital recruitment activity
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        <section>
          <div className="mb-5">
            <h2 className="text-xl font-bold text-slate-900">
              Recruitment Management
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Access your recruitment tools and workflows.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {managementCards.map((card) => {
              const Icon = card.Icon;

              return (
                <article
                  key={card.title}
                  className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-lg"
                >
                  <div className="flex items-start gap-4">
                    <span
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${card.color}`}
                    >
                      <Icon size={23} />
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">
                        {card.title}
                      </h3>
                      <p className="mt-2 text-sm leading-6 text-slate-500">
                        {card.description}
                      </p>
                      <Link
                        href={card.href}
                        className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-700 transition hover:text-blue-900"
                      >
                        {card.action}
                        <ArrowRight size={16} />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section>
          <div className="mb-5">
            <h2 className="text-xl font-bold text-slate-900">
              Applications by Vacancy
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Application activity across your published recruitment positions.
            </p>
          </div>

          {summary.by_job && summary.by_job.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
              <div className="divide-y divide-slate-100">
                {summary.by_job.map((job) => (
                  <div
                    key={job.job_id}
                    className="flex flex-wrap items-center justify-between gap-4 p-5"
                  >
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-900">
                        {job.job_title}
                      </h3>
                      <p className="mt-1 text-sm text-slate-500">
                        {job.department || "General department"}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-4 text-sm">
                      <span className="text-slate-600">
                        Total: <strong className="text-slate-900">{job.total_applications ?? 0}</strong>
                      </span>
                      <span className="text-amber-700">
                        Pending: <strong>{job.pending_review ?? 0}</strong>
                      </span>
                      <span className="text-emerald-700">
                        Shortlisted: <strong>{job.shortlisted ?? 0}</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <BriefcaseBusiness className="mx-auto text-slate-400" size={28} />
              <p className="mt-3 font-semibold text-slate-800">
                No vacancy activity to display
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Application summaries will appear here when vacancies have applications.
              </p>
            </div>
          )}
        </section>

        <footer className="border-t border-slate-200 pt-6 text-center text-sm text-slate-400">
          HROS - Hospital Recruitment Operating System
        </footer>
      </div>
    </DashboardLayout>
  );
}
