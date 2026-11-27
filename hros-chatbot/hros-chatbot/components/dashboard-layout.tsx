"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import ProfileMenu from "@/components/profile-menu";
import NotificationBell from "@/components/notification-bell";
import {
  Activity,
  BriefcaseBusiness,
  CalendarDays,
  ClipboardList,
  FileSearch,
  HelpCircle,
  LayoutDashboard,
  LifeBuoy,
  Menu,
  UserRound,
  Users,
  X,
} from "lucide-react";

type NavItem = {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
};

type DashboardLayoutProps = {
  role: "candidate" | "hr";
  name: string;
  email: string;
  children: ReactNode;
  headerAction?: ReactNode;
};

const candidateNav: NavItem[] = [
  { label: "Dashboard", href: "/candidate?view=dashboard", icon: LayoutDashboard },
  { label: "Browse Jobs", href: "/candidate?view=jobs", icon: BriefcaseBusiness },
  { label: "My Applications", href: "/candidate?view=applications", icon: ClipboardList },
  { label: "Interviews", href: "/candidate?view=interviews", icon: CalendarDays },
  { label: "Screening Assessments", href: "/candidate?view=screenings", icon: FileSearch },
  { label: "HR Support", href: "/candidate?view=support", icon: LifeBuoy },
  { label: "Recruitment FAQs", href: "/candidate?view=faqs", icon: HelpCircle },
  { label: "My Profile", href: "/candidate?view=profile", icon: UserRound },
];

const hrNav: NavItem[] = [
  { label: "HR Dashboard", href: "/recruiter", icon: LayoutDashboard },
  { label: "Candidate Management", href: "/recruiter/candidates", icon: Users },
  { label: "Applications & Ranking", href: "/recruiter/applications", icon: ClipboardList },
  { label: "Job Vacancies", href: "/recruiter/jobs", icon: BriefcaseBusiness },
  { label: "Interview Management", href: "/recruiter/interviews", icon: CalendarDays },
  { label: "HR Support", href: "/recruiter/support", icon: LifeBuoy },
  { label: "My Profile", href: "/recruiter/profile", icon: UserRound },
];

function DashboardLayoutContent({
  role,
  name,
  email,
  children,
  headerAction,
}: DashboardLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const currentView = searchParams.get("view") ?? "dashboard";
  const isCandidate = role === "candidate";
  const navItems = isCandidate ? candidateNav : hrNav;

  return (
    <div className="min-h-screen bg-slate-50">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[270px] flex-col bg-gradient-to-b from-slate-950 via-slate-900 to-indigo-950 text-white shadow-2xl transition-transform duration-300 lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-20 items-center justify-between border-b border-white/10 px-6">
          <Link
            href={isCandidate ? "/candidate" : "/recruiter"}
            className="flex items-center gap-3"
            onClick={() => setMobileOpen(false)}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-violet-500 text-lg font-black shadow-lg">
              H
            </span>
            <span>
              <span className="block text-lg font-bold tracking-wide">HROS</span>
              <span className="block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">
                Recruitment platform
              </span>
            </span>
          </Link>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 lg:hidden"
          >
            <X size={20} />
          </button>
        </div>

        <div className="px-5 pb-3 pt-7">
          <p className="px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
            {isCandidate ? "Candidate workspace" : "HR workspace"}
          </p>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-4 pb-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isCandidate
              ? item.href === `/candidate?view=${currentView}`
              : item.href === pathname || (item.href !== "/recruiter" && pathname.startsWith(`${item.href}/`));

            return (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`group flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition ${
                  active
                    ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-950/30"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon
                  size={18}
                  className={active ? "text-white" : "text-slate-400 group-hover:text-blue-300"}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="m-4 rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Activity size={16} className="text-emerald-400" />
            HROS workspace
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            Your recruitment activity and updates in one place.
          </p>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[270px]">
        <header className="sticky top-0 z-30 flex min-h-20 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 shadow-sm backdrop-blur-xl sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-200 p-2.5 text-slate-600 transition hover:bg-slate-100 lg:hidden"
            >
              <Menu size={20} />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.15em] text-blue-600">
                {isCandidate ? "Candidate portal" : "Human resources"}
              </p>
              <p className="truncate text-sm font-semibold text-slate-800 sm:text-base">
                {isCandidate ? "Your career dashboard" : "Recruitment dashboard"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {headerAction}
            <NotificationBell role={role} />
            <ProfileMenu name={name} email={email} role={role} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] p-4 sm:p-7 lg:p-9">
          {children}
        </main>
      </div>
    </div>
  );
}
export default function DashboardLayout(props: DashboardLayoutProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50" aria-busy="true">
          {props.children}
        </div>
      }
    >
      <DashboardLayoutContent {...props} />
    </Suspense>
  );
}