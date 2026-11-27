import { Suspense } from "react";
import Link from "next/link";
import { LoginForm } from "@/components/login-form";
import { getInitialCaptcha } from "@/lib/hros-backend-url";

export const dynamic = "force-dynamic";

export default async function Page() {
  const initialCaptcha = await getInitialCaptcha();

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-slate-100 text-slate-900">
      {/* Institutional HROS portal backdrop using app slate/blue/indigo palette */}
      <div aria-hidden="true" className="pointer-events-none select-none">
        <div className="border-b border-slate-800 bg-slate-950 px-6 py-2 text-xs text-slate-300">
          <div className="mx-auto flex max-w-6xl items-center justify-between">
            <span>HROS Recruitment Portal · Hospital Network</span>
            <span>Candidate &amp; Admin Access</span>
          </div>
        </div>
        <div className="border-b border-slate-200 bg-white px-6 py-3.5">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-lg font-black text-white shadow">
                H
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">
                  Healthcare Recruitment Platform
                </p>
                <p className="text-sm font-bold text-slate-900">
                  Hospital Recruitment Operating System
                </p>
              </div>
            </div>
            <div className="hidden items-center gap-6 text-sm font-medium text-slate-700 md:flex">
              <span>Home</span>
              <span>Open Vacancies</span>
              <span>For Candidates</span>
              <span className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-1.5 text-sm font-semibold text-blue-700">
                Login or Register
              </span>
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-6 pt-10">
          <div className="h-64 rounded-2xl bg-gradient-to-br from-slate-200 via-blue-50 to-indigo-100 shadow-inner" />
        </div>
      </div>

      {/* Centered modal overlay */}
      <div className="fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-slate-950/55 p-3 backdrop-blur-[2px]">
        <div className="my-auto w-full max-w-[430px]">
          <Suspense
            fallback={
              <div className="h-[420px] w-full animate-pulse rounded-2xl bg-white shadow-2xl" />
            }
          >
            <LoginForm
              initialCaptchaText={initialCaptcha.text}
              initialCaptchaToken={initialCaptcha.token}
            />
          </Suspense>
          <p className="mt-2.5 text-center text-xs text-white/85">
            Hospital Recruitment Operating System ·{" "}
            <Link href="/" className="underline underline-offset-2 hover:text-white">
              Return to Home
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
