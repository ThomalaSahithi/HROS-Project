import ApplicationsDirectory from "./applications-directory";
import DashboardLayout from "@/components/dashboard-layout";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hrosFetch } from "@/lib/hros-api";

type ApiApplication = {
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

type ApplicationsResponse = {
  data: ApiApplication[];
  total: number;
  page: number;
  per_page: number;
};

type ChatProfile = {
  fullName?: string;
  role?: string;
  email?: string;
};

export default async function ApplicationsPage() {
  const [applicationsResponse, profileResponse] = await Promise.all([
    hrosFetch("/applications?page=1&per_page=100"),
    hrosFetch("/chat/me"),
  ]);

  if (
    applicationsResponse.status === 401 ||
    profileResponse.status === 401
  ) {
    redirect("/auth/login");
  }

  if (!applicationsResponse.ok) {
    const error = await applicationsResponse.json().catch(() => ({}));

    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <h1 className="text-2xl font-bold text-red-600">
          Unable to load applications
        </h1>
        <p className="mt-3 text-slate-600">
          {error.detail || error.error || "Please try again later."}
        </p>
      </main>
    );
  }

  if (!profileResponse.ok) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <h1 className="text-2xl font-bold text-red-600">
          Unable to load HR profile
        </h1>
        <p className="mt-3 text-slate-600">
          Please check your account and try again.
        </p>
      </main>
    );
  }

  const result =
    (await applicationsResponse.json()) as ApplicationsResponse;

  const profile =
    (await profileResponse.json()) as ChatProfile;

  const applications = result.data ?? [];
  const total = result.total ?? applications.length;

  const shortlisted = applications.filter(
    (item) => item.status === "shortlisted"
  ).length;

  const pending = applications.filter(
    (item) =>
      ["submitted", "applied", "under_review"].includes(item.status)
  ).length;

  return (
    <DashboardLayout role="hr" name={profile.fullName || "HR Manager"} email={profile.email || ""}>


      <div className="mx-auto max-w-7xl space-y-8 p-6">
        <section>
          <Link
            href="/recruiter"
            className="text-sm font-semibold text-blue-600 hover:text-blue-800"
          >
            ← Back to HR Dashboard
          </Link>

          <h2 className="mt-5 text-3xl font-bold text-slate-900">
            Candidate Applications
          </h2>

          <p className="mt-2 text-slate-600">
            Welcome, {profile.fullName || "HR Manager"}.
            Review applications received by your hospital.
          </p>
        </section>

        <section className="grid gap-5 md:grid-cols-3">
          <div className="rounded-xl border bg-white p-6 shadow-sm">
            <p className="text-sm text-slate-500">
              Total Applications
            </p>

            <h3 className="mt-2 text-3xl font-bold text-blue-700">
              {total}
            </h3>
          </div>

          <div className="rounded-xl border bg-white p-6 shadow-sm">
            <p className="text-sm text-slate-500">
              Pending Review
            </p>

            <h3 className="mt-2 text-3xl font-bold text-yellow-600">
              {pending}
            </h3>
          </div>

          <div className="rounded-xl border bg-white p-6 shadow-sm">
            <p className="text-sm text-slate-500">
              Shortlisted
            </p>

            <h3 className="mt-2 text-3xl font-bold text-green-700">
              {shortlisted}
            </h3>
          </div>
        </section>

        <ApplicationsDirectory applications={applications} />
      </div>
    </DashboardLayout>
  );
}