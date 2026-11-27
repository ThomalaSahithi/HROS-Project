import { redirect } from "next/navigation";
import { hrosFetch } from "@/lib/hros-api";
import DashboardLayout from "@/components/dashboard-layout";
import HRProfile from "@/components/hr-profile";

export default async function HRProfilePage() {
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
          <p className="mt-2 text-slate-600">Your account does not have HR profile-management permission.</p>
        </div>
      </main>
    );
  }

  return (
    <DashboardLayout
      role="hr"
      name={profile.fullName || "HR Manager"}
      email={profile.email || ""}
    >
      <HRProfile />
    </DashboardLayout>
  );
}