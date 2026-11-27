"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Columns3, Search, Filter } from "lucide-react";

export type BoardApplication = {
  id: string;
  status: string;
  applied_at: string;
  updated_at: string;
  candidate_id: string;
  candidate_name: string;
  candidate_email: string | null;
  qualifications: string | null;
  experience_years: number | null;
  match_score: number | null;
  match_stale?: boolean;
  missing_mandatory_count?: number;
  resume_status?: string;
  interview_status?: string;
  has_human_decision?: boolean;
  screening_status?: string | null;
  skills?: string[];
};

export type BoardRanking = {
  application_id?: string;
  candidate_name?: string;
  position?: number;
  ranking_score?: number | null;
  match_score?: number | null;
  match_stale?: boolean;
  requirement_version?: string | null;
  screening_status?: string | null;
  screening_score?: number | null;
  interview_status?: string | null;
  provisional?: boolean;
  provisional_reason?: string | null;
  human_review_required?: boolean;
  human_decision_required?: boolean;
  warnings?: unknown[];
  gaps?: {
    matched?: unknown[];
    missing_mandatory?: unknown[];
    partial_or_unknown?: unknown[];
  };
};

type Props = {
  vacancyId: string;
  applications: BoardApplication[];
  initialRankings: BoardRanking[];
};

function formatStatus(value?: string | null) {
  if (!value) return "Pending";
  return value.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
}

function statusClass(value?: string | null) {
  const s = (value || "").toLowerCase();
  if (["selected", "shortlisted", "completed"].includes(s)) {
    return "bg-emerald-50 text-emerald-700";
  }
  if (["rejected", "not_advanced", "cancelled"].includes(s)) {
    return "bg-rose-50 text-rose-700";
  }
  if (["needs_hr_review", "under_review", "submitted", "applied", "pending", "invited"].includes(s)) {
    return "bg-amber-50 text-amber-700";
  }
  return "bg-slate-100 text-slate-600";
}

function formatDate(value?: string | null) {
  if (!value) return "Not available";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function itemLabel(item: unknown): string {
  if (typeof item === "string") return item;
  if (item && typeof item === "object") {
    const rec = item as Record<string, unknown>;
    return String(rec.requirement ?? rec.name ?? "Requirement");
  }
  return "Requirement";
}

export default function VacancyApplicantsBoard({
  vacancyId,
  applications,
  initialRankings,
}: Props) {
  const router = useRouter();
  const [rankings, setRankings] = useState<BoardRanking[]>(initialRankings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [search, setSearch] = useState("");
  const [skillFilter, setSkillFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [scoreFilter, setScoreFilter] = useState("all");
  const [gapFilter, setGapFilter] = useState("all");
  const [screeningFilter, setScreeningFilter] = useState("all");
  const [interviewFilter, setInterviewFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"ranking" | "applied_desc" | "status">("ranking");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const rankingsByApp = useMemo(() => {
    const map = new Map<string, BoardRanking>();
    for (const r of rankings) {
      if (r.application_id) map.set(r.application_id, r);
    }
    return map;
  }, [rankings]);

  async function regenerateRankings() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/recruiter/vacancies/${vacancyId}/rankings`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || data.error || "Unable to regenerate rankings.");
      }
      if (Array.isArray(data.rankings)) {
        setRankings(data.rankings);
      }
      setNotice("Rankings refreshed against approved vacancy criteria. Incomplete screenings remain marked Pending.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ranking refresh failed.");
    } finally {
      setBusy(false);
    }
  }

  function toggleCompare(appId: string) {
    setCompareIds((prev) => {
      if (prev.includes(appId)) return prev.filter((id) => id !== appId);
      if (prev.length >= 3) return [...prev.slice(1), appId];
      return [...prev, appId];
    });
  }

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const skillTerm = skillFilter.trim().toLowerCase();

    const rows = applications.filter((app) => {
      const ranking = rankingsByApp.get(app.id);
      const score = ranking?.ranking_score ?? ranking?.match_score ?? app.match_score ?? null;
      const missingCount = Array.isArray(ranking?.gaps?.missing_mandatory)
        ? ranking.gaps.missing_mandatory.length
        : (app.missing_mandatory_count ?? 0);
      const screeningStatus = (app.screening_status || ranking?.screening_status || "pending").toLowerCase();
      const interviewStatus = (app.interview_status || ranking?.interview_status || "not_scheduled").toLowerCase();

      if (
        term &&
        !app.candidate_name.toLowerCase().includes(term) &&
        !(app.candidate_email ?? "").toLowerCase().includes(term)
      ) {
        return false;
      }

      if (skillTerm) {
        const candidateSkills = [
          ...(Array.isArray(app.skills) ? app.skills : []),
          app.qualifications ?? "",
          ...(Array.isArray(ranking?.gaps?.matched)
            ? ranking.gaps.matched.map(itemLabel)
            : []),
        ]
          .join(" ")
          .toLowerCase();
        if (!candidateSkills.includes(skillTerm)) return false;
      }

      if (stageFilter !== "all" && app.status !== stageFilter) return false;

      if (scoreFilter === "80+" && (score === null || score < 80)) return false;
      if (scoreFilter === "60-79" && (score === null || score < 60 || score >= 80)) return false;
      if (scoreFilter === "<60" && (score === null || score >= 60)) return false;
      if (scoreFilter === "unscored" && score !== null) return false;

      if (gapFilter === "none" && missingCount > 0) return false;
      if (gapFilter === "has_gaps" && missingCount === 0) return false;

      if (screeningFilter !== "all") {
        if (screeningFilter === "pending" && !["pending", "invited", "in_progress", "incomplete"].includes(screeningStatus)) {
          return false;
        } else if (screeningFilter !== "pending" && screeningStatus !== screeningFilter) {
          return false;
        }
      }

      if (interviewFilter !== "all" && interviewStatus !== interviewFilter) return false;

      return true;
    });

    rows.sort((a, b) => {
      if (sortBy === "applied_desc") {
        return new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime();
      }
      if (sortBy === "status") {
        return a.status.localeCompare(b.status);
      }
      const ra = rankingsByApp.get(a.id);
      const rb = rankingsByApp.get(b.id);
      const sa = ra?.ranking_score ?? ra?.match_score ?? a.match_score ?? -1;
      const sb = rb?.ranking_score ?? rb?.match_score ?? b.match_score ?? -1;
      return sb - sa;
    });

    return rows;
  }, [
    applications,
    rankingsByApp,
    search,
    skillFilter,
    stageFilter,
    scoreFilter,
    gapFilter,
    screeningFilter,
    interviewFilter,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRows, safePage]
  );

  const comparisonItems = useMemo(
    () =>
      compareIds
        .map((id) => {
          const app = applications.find((a) => a.id === id);
          if (!app) return null;
          return { app, ranking: rankingsByApp.get(id) };
        })
        .filter((x): x is { app: BoardApplication; ranking: BoardRanking | undefined } => Boolean(x)),
    [compareIds, applications, rankingsByApp]
  );

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Filter size={18} className="text-blue-700" aria-hidden="true" />
              Applicant Pipeline, Filtering &amp; Comparison
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Filter by stage, score band, mandatory gaps, screening, or interview status. Select up to 3 applicants to compare side by side.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void regenerateRankings()}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50"
          >
            <RefreshCw size={15} className={busy ? "animate-spin" : ""} aria-hidden="true" />
            {busy ? "Refreshing Rankings..." : "Generate / Refresh Rankings"}
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
            {notice}
          </p>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          <label className="relative block xl:col-span-2">
            <Search size={15} className="absolute left-3 top-3 text-slate-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search candidate name or email..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900"
            />
          </label>
          <input
            aria-label="Filter by skill"
            value={skillFilter}
            onChange={(e) => {
              setSkillFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by skill (e.g. Python, FHIR)"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <select
            aria-label="Filter by stage"
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="all">All Stages</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under Review</option>
            <option value="needs_hr_review">Needs HR Review</option>
            <option value="shortlisted">Shortlisted</option>
            <option value="interview_scheduled">Interview Scheduled</option>
            <option value="selected">Selected</option>
            <option value="rejected">Not Advanced</option>
          </select>
          <select
            aria-label="Filter by score band"
            value={scoreFilter}
            onChange={(e) => setScoreFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="all">All Scores</option>
            <option value="80+">80% and above</option>
            <option value="60-79">60% – 79%</option>
            <option value="<60">Below 60%</option>
            <option value="unscored">Not Scored</option>
          </select>
          <select
            aria-label="Filter by mandatory gaps"
            value={gapFilter}
            onChange={(e) => setGapFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="all">All Gap Profiles</option>
            <option value="none">No Mandatory Gaps</option>
            <option value="has_gaps">Has Mandatory Gaps</option>
          </select>
          <select
            aria-label="Filter by screening status"
            value={screeningFilter}
            onChange={(e) => setScreeningFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="all">All Screening</option>
            <option value="needs_hr_review">Needs HR Review</option>
            <option value="completed">Completed</option>
            <option value="pending">Pending / Invited</option>
          </select>
          <select
            aria-label="Sort applicants"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="ranking">Sort: Composite Rank</option>
            <option value="applied_desc">Sort: Applied Date</option>
            <option value="status">Sort: Stage</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Showing {filteredRows.length} of {applications.length} applicants
            {interviewFilter !== "all" ? ` · Interview: ${interviewFilter}` : ""}
          </span>
          <div className="flex items-center gap-3">
            <select
              aria-label="Filter by interview status"
              value={interviewFilter}
              onChange={(e) => setInterviewFilter(e.target.value)}
              className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700"
            >
              <option value="all">Interview: Any</option>
              <option value="scheduled">Interview: Scheduled</option>
              <option value="completed">Interview: Completed</option>
              <option value="not_scheduled">Interview: Not Scheduled</option>
            </select>
            {compareIds.length > 0 && (
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="font-semibold text-blue-700 hover:underline"
              >
                Clear comparison ({compareIds.length})
              </button>
            )}
          </div>
        </div>
      </section>

      {comparisonItems.length > 0 && (
        <section className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Columns3 size={18} className="text-indigo-700" aria-hidden="true" />
            <h3 className="text-base font-bold text-slate-900">
              Side-by-Side Candidate Comparison ({comparisonItems.length} selected)
            </h3>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {comparisonItems.map(({ app, ranking }) => {
              const matched = Array.isArray(ranking?.gaps?.matched) ? ranking.gaps.matched : [];
              const missing = Array.isArray(ranking?.gaps?.missing_mandatory)
                ? ranking.gaps.missing_mandatory
                : [];
              const score = ranking?.ranking_score ?? ranking?.match_score ?? app.match_score;

              return (
                <article key={app.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h4 className="font-bold text-slate-900">{app.candidate_name}</h4>
                      <p className="text-xs text-slate-500">
                        {app.qualifications || "Qualifications in profile"}
                      </p>
                    </div>
                    <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-sm font-bold text-blue-800">
                      {score != null ? `${score.toFixed(1)}%` : "Pending"}
                    </span>
                  </div>

                  <dl className="mt-3 space-y-2 text-xs text-slate-700">
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Experience:</dt>
                      <dd className="font-semibold">{app.experience_years ?? "N/A"} yrs</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Screening:</dt>
                      <dd className="font-semibold">
                        {formatStatus(app.screening_status || ranking?.screening_status || "Pending")}
                        {ranking?.screening_score != null ? ` (${ranking.screening_score}%)` : ""}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Interview:</dt>
                      <dd className="font-semibold">{formatStatus(app.interview_status || "not_scheduled")}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Stage:</dt>
                      <dd className="font-semibold">{formatStatus(app.status)}</dd>
                    </div>
                  </dl>

                  <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs">
                    <div>
                      <p className="font-semibold text-emerald-800">Strengths ({matched.length})</p>
                      <p className="mt-0.5 text-slate-600">
                        {matched.slice(0, 3).map(itemLabel).join(", ") || "Pending match calculation"}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-rose-800">Missing Mandatory ({missing.length})</p>
                      <p className="mt-0.5 text-slate-600">
                        {missing.slice(0, 3).map(itemLabel).join(", ") || "None identified"}
                      </p>
                    </div>
                  </div>

                  <Link
                    href={`/recruiter/applications/${app.id}`}
                    className="mt-4 inline-block text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Open Full Review →
                  </Link>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center">
            <h3 className="font-semibold text-slate-800">No matching applicants</h3>
            <p className="mt-2 text-sm text-slate-500">
              Try clearing one or more filters above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-4">Compare</th>
                  <th className="px-5 py-4">Candidate</th>
                  <th className="px-5 py-4">Composite / Match</th>
                  <th className="px-5 py-4">Application Stage</th>
                  <th className="px-5 py-4">Screening</th>
                  <th className="px-5 py-4">Interview</th>
                  <th className="px-5 py-4">Rank</th>
                  <th className="px-5 py-4">Applied</th>
                  <th className="px-5 py-4">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedRows.map((app) => {
                  const ranking = rankingsByApp.get(app.id);
                  const score = ranking?.ranking_score ?? ranking?.match_score ?? app.match_score ?? null;
                  const screeningStatus =
                    app.screening_status || ranking?.screening_status || "pending";
                  const interviewStatus =
                    app.interview_status || ranking?.interview_status || "not_scheduled";
                  const isChecked = compareIds.includes(app.id);
                  const isProvisional = ranking?.provisional ?? true;

                  return (
                    <tr key={app.id} className="align-top hover:bg-slate-50">
                      <td className="px-4 py-4">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleCompare(app.id)}
                          aria-label={`Select ${app.candidate_name} for side-by-side comparison`}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700"
                        />
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{app.candidate_name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {app.candidate_email || "No email"}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        {score !== null ? (
                          <div>
                            <p className="font-bold text-slate-900">{score.toFixed(1)}%</p>
                            <span className="text-xs text-slate-500">
                              {ranking?.match_stale || app.match_stale
                                ? "Stale — recalculate"
                                : isProvisional
                                  ? "Provisional (Advisory)"
                                  : "Advisory composite"}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-500">Not calculated</span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusClass(app.status)}`}>
                          {formatStatus(app.status)}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusClass(screeningStatus)}`}>
                          {formatStatus(screeningStatus)}
                        </span>
                        {ranking?.screening_score != null ? (
                          <p className="mt-1 text-xs text-slate-600">{ranking.screening_score}% rubric</p>
                        ) : (
                          <p className="mt-1 text-xs text-slate-400">Pending (not 0)</p>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusClass(interviewStatus)}`}>
                          {formatStatus(interviewStatus)}
                        </span>
                      </td>
                      <td className="px-5 py-4 font-semibold text-slate-800">
                        {ranking?.position != null ? `#${ranking.position}` : "—"}
                      </td>
                      <td className="px-5 py-4 text-slate-600">{formatDate(app.applied_at)}</td>
                      <td className="px-5 py-4">
                        <Link
                          href={`/recruiter/applications/${app.id}`}
                          className="font-semibold text-blue-600 hover:text-blue-800"
                        >
                          View Review
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              <span>
                Page {safePage} of {totalPages} · Showing {paginatedRows.length} of {filteredRows.length} matching applicants
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
