import { redirect } from "next/navigation";
import DashboardLayout from "@/components/dashboard-layout";
import InterviewsDirectory from "./interviews-directory";
import { hrosFetch } from "@/lib/hros-api";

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

type ChatProfile = {
  fullName?: string;
  role?: string;
  email?: string;
};

type InterviewsResponse = {
  data?: Interview[];
  total?: number;
};

export default async function InterviewsPage() {
  const [interviewsResponse, profileResponse] = await Promise.all([
    hrosFetch("/interviews?page=1&per_page=100"),
    hrosFetch("/chat/me"),
  ]);

  if (interviewsResponse.status === 401 || profileResponse.status === 401) {
    redirect("/auth/login");
  }

  if (!profileResponse.ok) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <h1 className="text-2xl font-bold text-red-600">Unable to load HR profile</h1>
        <p className="mt-3 text-slate-600">Please check your account and try again.</p>
      </main>
    );
  }

  const profileResult = await profileResponse.json().catch(() => ({}));
  const profile = profileResult.profile as ChatProfile | undefined;

  if (!profileResult.success || !profile) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <h1 className="text-2xl font-bold text-red-600">Unable to load HR profile</h1>
        <p className="mt-3 text-slate-600">
          {profileResult.error || "Please check your account and try again."}
        </p>
      </main>
    );
  }

  const role = String(profile.role ?? "").trim().toLowerCase();

  if (!["recruiter", "hr_manager", "admin", "hr"].includes(role)) {
    redirect("/dashboard");
  }

  if (!interviewsResponse.ok) {
    const error = await interviewsResponse.json().catch(() => ({}));

    return (
      <DashboardLayout
        role="hr"
        name={profile.fullName || "HR Manager"}
        email={profile.email || ""}
      >
        <main className="min-h-screen bg-slate-50 p-8">
          <h1 className="text-2xl font-bold text-red-600">Unable to load interviews</h1>
          <p className="mt-3 text-slate-600">
            {error.detail || error.error || "Please try again later."}
          </p>
        </main>
      </DashboardLayout>
    );
  }

  const result = (await interviewsResponse.json()) as InterviewsResponse;
  const interviews = result.data ?? [];

  return (
    <DashboardLayout
      role="hr"
      name={profile.fullName || "HR Manager"}
      email={profile.email || ""}
    >
      <InterviewsDirectory interviews={interviews} />
    </DashboardLayout>
  );
}
