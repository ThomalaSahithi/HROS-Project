import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-16">
      <div className="w-full max-w-4xl">
        <header className="mb-20 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-slate-900">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-base font-black text-white shadow">
              H
            </span>
            <span>HROS</span>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href="/auth/login?role=candidate"
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
            >
              Candidate Login
            </Link>
            <Link
              href="/auth/login?role=admin"
              className="rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
            >
              Admin Login
            </Link>
          </div>
        </header>

        <section className="mx-auto max-w-3xl text-center">
          <p className="mb-5 text-sm font-semibold uppercase tracking-[0.2em] text-blue-600">
            Hospital Recruitment Management
          </p>

          <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-6xl">
            Find the right people.
            <span className="block text-blue-600">
              Build better healthcare teams.
            </span>
          </h1>

          <p className="mx-auto mt-7 max-w-2xl text-lg leading-8 text-slate-600">
            HROS helps hospitals manage vacancies, candidate applications,
            recruitment workflows, interviews and candidate profiles in one
            integrated platform.
          </p>

          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              href="/auth/login"
              className="w-full rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-7 py-3 text-center font-semibold text-white shadow transition hover:brightness-110 sm:w-auto"
            >
              Sign in to HROS
            </Link>

            <Link
              href="/auth/sign-up"
              className="w-full rounded-lg border border-slate-300 px-7 py-3 text-center font-medium text-slate-800 transition hover:bg-slate-100 sm:w-auto"
            >
              Create an account
            </Link>
          </div>
        </section>

        <footer className="mt-24 border-t pt-8 text-center text-sm text-muted-foreground">
          HROS — Hospital Recruitment and Operations System
        </footer>
      </div>
    </main>
  );
}