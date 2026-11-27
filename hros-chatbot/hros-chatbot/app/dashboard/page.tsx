import Link from "next/link";
import { redirect } from "next/navigation";
import { hrosFetch } from "@/lib/hros-api";
import { ArrowRight, BriefcaseBusiness, Users, Sparkles } from "lucide-react";

export default async function DashboardPage() {
  let response: Response;

  try {
    response = await hrosFetch("/chat/me", { method: "GET" });
  } catch {
    redirect("/auth/login");
  }

  if (!response.ok) {
    redirect("/auth/login");
  }

  const data = await response.json();
  const role = String(data?.profile?.role ?? "").trim().toLowerCase();

  const isCandidate = role === "candidate";
  const isHR = ["recruiter", "hr_manager", "admin"].includes(role);

  if (!isCandidate && !isHR) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-lg rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-xl">
          <h1 className="text-2xl font-bold text-slate-900">HROS account not configured</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Your account does not have a recognized workspace role. Please contact your administrator.
          </p>
        </div>
      </main>
    );
  }

  const workspaceUrl = isCandidate ? "/candidate" : "/recruiter";
  const workspaceName = isCandidate ? "Candidate Workspace" : "HR Workspace";
  const description = isCandidate
    ? "Discover healthcare opportunities, manage your applications, prepare for assessments and stay updated on interviews."
    : "Manage vacancies, review applications, evaluate candidates and coordinate your recruitment activities.";
  const Icon = isCandidate ? BriefcaseBusiness : Users;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-5 py-16">
      <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-blue-600/20 blur-3xl" />
      <div className="absolute -bottom-40 -right-20 h-[30rem] w-[30rem] rounded-full bg-violet-600/20 blur-3xl" />

      <div className="relative w-full max-w-4xl">
        <header className="mb-12 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3 text-white">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-violet-500 text-xl font-black shadow-lg">
              H
            </span>
            <span>
              <span className="block text-xl font-bold tracking-wide">HROS</span>
              <span className="block text-[10px] uppercase tracking-[0.2em] text-slate-400">
                Hospital Recruitment Operating System
              </span>
            </span>
          </Link>
          <span className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-300">
            Secure workspace
          </span>
        </header>

        <section className="rounded-[2rem] border border-white/10 bg-white/[0.07] p-7 shadow-2xl backdrop-blur-xl sm:p-12">
          <div className="mb-8 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-violet-500 text-white shadow-lg">
            <Sparkles size={26} />
          </div>

          <p className="text-sm font-bold uppercase tracking-[0.22em] text-blue-300">
            Welcome to HROS
          </p>

          <h1 className="mt-4 max-w-2xl text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl">
            Your recruitment journey starts here.
          </h1>

          <p className="mt-5 max-w-2xl text-base leading-8 text-slate-300">
            Welcome to the Hospital Recruitment Operating System — one connected place for healthcare recruitment, career opportunities and people management.
          </p>

          <div className="mt-10 rounded-2xl border border-white/10 bg-slate-900/60 p-6 sm:flex sm:items-center sm:justify-between sm:gap-8">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
                <Icon size={24} />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Your access
                </p>
                <h2 className="mt-1 text-xl font-bold text-white">{workspaceName}</h2>
                <p className="mt-2 max-w-lg text-sm leading-6 text-slate-400">
                  {description}
                </p>
              </div>
            </div>

            <Link
              href={workspaceUrl}
              className="mt-6 inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-950/40 transition hover:-translate-y-0.5 hover:brightness-110 sm:mt-0"
            >
              Enter Workspace
              <ArrowRight size={18} />
            </Link>
          </div>

          <p className="mt-8 text-center text-xs text-slate-500">
            Your account is protected. Workspace access is based on your assigned role.
          </p>
        </section>

        <footer className="mt-8 text-center text-xs text-slate-500">
          HROS · Connecting healthcare talent with opportunity
        </footer>
      </div>
    </main>
  );
}