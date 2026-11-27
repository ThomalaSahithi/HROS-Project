import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-16">
      <div className="w-full max-w-4xl">
        <header className="mb-20 flex items-center justify-between">
          <Link href="/" className="text-2xl font-bold tracking-tight">
            HROS
          </Link>

          <Link
            href="/auth/login"
            className="rounded-lg border px-5 py-2.5 text-sm font-medium transition hover:bg-accent"
          >
            Sign in
          </Link>
        </header>

        <section className="mx-auto max-w-3xl text-center">
          <p className="mb-5 text-sm font-semibold uppercase tracking-[0.2em] text-primary">
            Hospital Recruitment Management
          </p>

          <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">
            Find the right people.
            <span className="block text-primary">
              Build better healthcare teams.
            </span>
          </h1>

          <p className="mx-auto mt-7 max-w-2xl text-lg leading-8 text-muted-foreground">
            HROS helps hospitals manage vacancies, candidate applications,
            recruitment workflows, interviews and candidate profiles in one
            integrated platform.
          </p>

          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              href="/auth/login"
              className="w-full rounded-lg bg-primary px-7 py-3 text-center font-medium text-primary-foreground transition hover:opacity-90 sm:w-auto"
            >
              Sign in to HROS
            </Link>

            <Link
              href="/auth/sign-up"
              className="w-full rounded-lg border px-7 py-3 text-center font-medium transition hover:bg-accent sm:w-auto"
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