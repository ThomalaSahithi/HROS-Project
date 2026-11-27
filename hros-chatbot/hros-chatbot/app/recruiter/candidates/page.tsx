import Link from "next/link";
import { redirect } from "next/navigation";
import { hrosFetch } from "@/lib/hros-api";
import CandidateDirectory from "./candidate-directory";
import DashboardLayout from "@/components/dashboard-layout";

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

export default async function CandidateDirectoryPage() {
  const profileResponse = await hrosFetch("/chat/me", { method: "GET" });

  if (profileResponse.status === 401) redirect("/auth/login");

  if (!profileResponse.ok) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-5xl rounded-xl border border-red-200 bg-white p-6">
          <h1 className="text-xl font-bold text-red-700">Unable to load HR profile</h1>
          <p className="mt-2 text-slate-600">Please sign in again or contact your HROS administrator.</p>
        </div>
      </main>
    );
  }

  const profilePayload = await profileResponse.json();
  const profile = profilePayload.profile;
  const role = String(profile?.role ?? "").trim().toLowerCase();

  if (!["recruiter", "hr_manager", "admin"].includes(role)) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-5xl rounded-xl border border-red-200 bg-white p-6">
          <h1 className="text-xl font-bold text-red-700">Access denied</h1>
          <p className="mt-2 text-slate-600">Your account does not have HR candidate-management permission.</p>
        </div>
      </main>
    );
  }

  const candidatesResponse = await hrosFetch("/candidates?per_page=100", { method: "GET" });

  if (candidatesResponse.status === 401) redirect("/auth/login");

  if (!candidatesResponse.ok) {
    const errorPayload = await candidatesResponse.json().catch(() => ({}));
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-5xl rounded-xl border border-red-200 bg-white p-6">
          <h1 className="text-xl font-bold text-red-700">Unable to load candidates</h1>
          <p className="mt-2 text-slate-600">
            {errorPayload.detail || errorPayload.error || "The candidate service returned an error."}
          </p>
        </div>
      </main>
    );
  }

  const candidatesPayload = await candidatesResponse.json();
  const candidates: CandidateRecord[] = (candidatesPayload.data ?? []).map(
    (candidate: Record<string, unknown>) => ({
      id: String(candidate.id),
      full_name: String(candidate.full_name ?? "Unnamed candidate"),
      email: (candidate.email as string | null) ?? null,
      phone: (candidate.phone as string | null) ?? null,
      qualifications: (candidate.qualifications as string | null) ?? null,
      experience_years: (candidate.experience_years as number | null) ?? null,
      applications: Array.isArray(candidate.applications)
        ? candidate.applications.map((application: Record<string, unknown>) => ({
            id: String(application.id),
            status: String(application.status ?? "submitted"),
            applied_at: (application.applied_at as string | null) ?? null,
            updated_at: (application.updated_at as string | null) ?? null,
            job_id: String(application.job_id),
            job_title: String(application.job_title ?? "Untitled vacancy"),
            department: (application.department as string | null) ?? null,
          }))
        : [],
    })
  );

  const allApplications = candidates.flatMap((candidate) => candidate.applications);
  const totalApplications = allApplications.length;
  const shortlisted = allApplications.filter((application) => application.status === "shortlisted").length;
  const pending = allApplications.filter((application) =>
    ["submitted", "under_review"].includes(application.status)
  ).length;
  const interviewScheduled = allApplications.filter(
    (application) => application.status === "interview_scheduled"
  ).length;
  return (
    <DashboardLayout role="hr" name={profile.fullName || "HR Manager"} email={profile.email || ""}>


      <div className="mx-auto max-w-7xl space-y-8 px-6 py-8">
        <section>
          <Link href="/recruiter" className="text-sm font-semibold text-blue-600 hover:text-blue-800">Back to HR Dashboard</Link>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold text-slate-900">Candidate Directory</h1>
              <p className="mt-2 text-slate-600">Review candidates who have applied to your hospital&apos;s vacancies.</p>
              <p className="mt-1 text-sm text-slate-500">Signed in as {profile.fullName || profile.email || "HR user"}</p>
            </div>
            <Link href="/recruiter/applications" className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">
              Manage Applications
            </Link>
          </div>
        </section>

        <section aria-label="Candidate statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Unique Candidates", value: candidates.length, color: "text-blue-700" },
            { label: "Total Applications", value: totalApplications, color: "text-indigo-700" },
            { label: "Pending Review", value: pending, color: "text-amber-600" },
            { label: "Shortlisted / Interview", value: `${shortlisted} / ${interviewScheduled}`, color: "text-green-700" },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm text-slate-500">{item.label}</p>
              <p className={`mt-2 text-3xl font-bold ${item.color}`}>{item.value}</p>
            </div>
          ))}
        </section>

        <CandidateDirectory candidates={candidates} />

        <section className="rounded-xl border border-blue-100 bg-blue-50 p-5">
          <h2 className="font-semibold text-blue-900">Candidate documents and interviews</h2>
          <p className="mt-2 text-sm leading-6 text-blue-800">Candidate resumes are uploaded securely against their applications. Interview schedules and application history are available through the relevant recruitment sections.</p>
        </section>
      </div>
    </DashboardLayout>
  );
}


