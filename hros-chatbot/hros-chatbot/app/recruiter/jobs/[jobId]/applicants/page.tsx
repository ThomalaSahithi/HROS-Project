import Link from "next/link";
import { redirect } from "next/navigation";
import DashboardLayout from "@/components/dashboard-layout";
import { hrosFetch } from "@/lib/hros-api";

type ProfileDetails = {
  fullName?: string;
  email?: string;
  role?: string;
};

type ChatProfile = ProfileDetails & {
  profile?: ProfileDetails;
};

type Job = {
  id: string;
  title: string;
  department?: string | null;
  status?: string;
};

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
  screening_id?: string | null;
  screening_status?: string | null;
  screening_submitted_at?: string | null;
};

type ApplicationsResponse = {
  data?: ApiApplication[];
  total?: number;
};

type RankingRecord = {
  application_id?: string;
  candidate_name?: string;
  position?: number;
  ranking_score?: number | null;
  match_score?: number | null;
  screening_status?: string | null;
  screening_evaluation?: unknown;
  provisional?: boolean;
  human_review_required?: boolean;
  human_decision_required?: boolean;
  warnings?: unknown[];
  gaps?: {
    matched?: unknown[];
    missing_mandatory?: unknown[];
    partial_or_unknown?: unknown[];
  };
  component_scores?: Record<string, unknown> | null;
  explanation?: Record<string, unknown> | null;
  model_version?: string;
  generated_at?: string;
};

type RankingsResponse = {
  vacancy_id?: string;
  rankings?: RankingRecord[];
  notice?: string;
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function formatStatus(value?: string | null) {
  if (!value) return "Not started";
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusClass(value?: string | null) {
  const status = (value || "").toLowerCase();

  if (["selected", "shortlisted", "published", "completed"].includes(status)) {
    return "bg-emerald-50 text-emerald-700";
  }

  if (["rejected", "not_advanced", "closed"].includes(status)) {
    return "bg-rose-50 text-rose-700";
  }

  if (["needs_hr_review", "under_review", "submitted", "applied"].includes(status)) {
    return "bg-amber-50 text-amber-700";
  }

  return "bg-slate-100 text-slate-600";
}

function formatDate(value?: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function displayValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  const record = asRecord(value);
  if (record) {
    return String(
      record.requirement ??
      record.name ??
      record.message ??
      record.reason ??
      record.code ??
      "Evidence detail"
    );
  }

  return "Evidence detail";
}

function scoreFor(record?: RankingRecord) {
  if (typeof record?.ranking_score === "number") return record.ranking_score;
  if (typeof record?.match_score === "number") return record.match_score;
  return null;
}

export default async function VacancyApplicantsPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const { jobId } = await params;

  if (!UUID.test(jobId)) {
    redirect("/recruiter/jobs");
  }

  const [
    profileResponse,
    jobsResponse,
    applicationsResponse,
    rankingsResponse,
  ] = await Promise.all([
    hrosFetch("/chat/me"),
    hrosFetch("/vacancies"),
    hrosFetch(`/applications?job_id=${encodeURIComponent(jobId)}&page=1&per_page=100`),
    hrosFetch(`/vacancies/${jobId}/rankings`),
  ]);

  if (
    profileResponse.status === 401 ||
    jobsResponse.status === 401 ||
    applicationsResponse.status === 401
  ) {
    redirect("/auth/login");
  }

  const profileData = (await profileResponse.json().catch(() => ({}))) as ChatProfile;
  const profile = profileData.profile ?? profileData;
  const userRole = String(profile.role ?? "").trim().toLowerCase();

  if (!["recruiter", "hr_manager", "admin", "hr"].includes(userRole)) {
    redirect("/dashboard");
  }

  const jobsResult = (await jobsResponse.json().catch(() => ({}))) as {
    jobs?: Job[];
  };

  const applicationsResult = (await applicationsResponse.json().catch(() => ({}))) as ApplicationsResponse;
  const rankingsResult = (await rankingsResponse.json().catch(() => ({}))) as RankingsResponse;

  const applications = applicationsResult.data ?? [];
  const total = applicationsResult.total ?? applications.length;

  const vacancy = (jobsResult.jobs ?? []).find((job) => job.id === jobId);
  const vacancyTitle =
    vacancy?.title || applications[0]?.job_title || "Vacancy Applicants";
  const department =
    vacancy?.department || applications[0]?.department || "";

  const rankingRecords = Array.isArray(rankingsResult.rankings)
    ? rankingsResult.rankings
    : [];

  const rankingsByApplication = new Map(
    rankingRecords
      .filter((item) => typeof item.application_id === "string")
      .map((item) => [item.application_id as string, item])
  );

  const scoreCounts = new Map<number, number>();
  for (const record of rankingRecords) {
    const score = scoreFor(record);
    if (score !== null) {
      const normalized = Math.round(score * 100) / 100;
      scoreCounts.set(normalized, (scoreCounts.get(normalized) ?? 0) + 1);
    }
  }

  const scoredCount = applications.filter((application) => {
    const ranking = rankingsByApplication.get(application.id);
    return application.match_score != null || scoreFor(ranking) != null;
  }).length;

  const awaitingCount = Math.max(total - scoredCount, 0);

  const reviewCount = applications.filter((application) => {
    const ranking = rankingsByApplication.get(application.id);
    const status = application.screening_status || ranking?.screening_status;
    return (
      ranking?.human_review_required === true ||
      ranking?.human_decision_required === true ||
      ranking?.provisional === true ||
      status === "needs_hr_review"
    );
  }).length;

  const shortlistedCount = applications.filter(
    (application) => application.status === "shortlisted"
  ).length;

  return (
    <DashboardLayout
      role="hr"
      name={profile.fullName || "HR Manager"}
      email={profile.email || ""}
    >
      <div className="mx-auto max-w-7xl space-y-7 p-5 md:p-7">
        <section>
          <Link
            href="/recruiter/jobs"
            className="text-sm font-semibold text-blue-600 hover:text-blue-800"
          >
            Back to Job Vacancies
          </Link>

          <div className="mt-5 rounded-2xl bg-gradient-to-r from-blue-700 via-indigo-700 to-violet-700 p-6 text-white shadow-lg">
            <p className="text-sm font-medium text-blue-100">
              Vacancy Applicants & Rankings
            </p>
            <h1 className="mt-2 text-2xl font-bold md:text-3xl">
              {vacancyTitle}
            </h1>
            {department && (
              <p className="mt-2 text-sm text-blue-100">{department}</p>
            )}
            <p className="mt-4 text-sm text-blue-100">
              Review applications, supporting evidence, missing requirements,
              and screening information. Scores are advisory and are not hiring decisions.
            </p>
          </div>
        </section>

        {!jobsResponse.ok && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Vacancy details could not be loaded. Applicant records are shown
            using the available application data.
          </div>
        )}

        {!applicationsResponse.ok && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            Unable to load applications for this vacancy. Please refresh the page.
          </div>
        )}

        {applicationsResponse.ok && (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">Total Applications</p>
                <p className="mt-2 text-3xl font-bold text-blue-700">{total}</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">Scores Available</p>
                <p className="mt-2 text-3xl font-bold text-emerald-700">{scoredCount}</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">Awaiting Matching</p>
                <p className="mt-2 text-3xl font-bold text-amber-600">{awaitingCount}</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">Shortlisted / HR Review</p>
                <p className="mt-2 text-3xl font-bold text-violet-700">
                  {shortlistedCount} / {reviewCount}
                </p>
              </div>
            </section>

            {!rankingsResponse.ok && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                Ranking details are currently unavailable. Individual application
                match scores, where calculated, are still shown below.
              </div>
            )}

            {rankingsResponse.ok && rankingsResult.notice && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                {rankingsResult.notice}
              </div>
            )}

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 p-5">
                <h2 className="text-lg font-bold text-slate-900">
                  Applicants for this vacancy
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Scores are linked to individual applications. Expand a candidate's
                  evidence details for the reasons behind the assessment.
                </p>
              </div>

              {applications.length === 0 ? (
                <div className="p-10 text-center">
                  <h3 className="font-semibold text-slate-800">
                    No applications received yet
                  </h3>
                  <p className="mt-2 text-sm text-slate-500">
                    Applications for this vacancy will appear here when candidates apply.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1050px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-4">Candidate</th>
                        <th className="px-5 py-4">Match Score</th>
                        <th className="px-5 py-4">Application Status</th>
                        <th className="px-5 py-4">Screening</th>
                        <th className="px-5 py-4">Ranking</th>
                        <th className="px-5 py-4">HR Review</th>
                        <th className="px-5 py-4">Applied</th>
                        <th className="px-5 py-4">Review</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {applications.map((application) => {
                        const ranking = rankingsByApplication.get(application.id);
                        const score = scoreFor(ranking) ?? application.match_score ?? null;
                        const provisional =
                          ranking?.provisional === true ||
                          ranking?.human_review_required === true ||
                          ranking?.human_decision_required === true;

                        const screeningStatus =
                          application.screening_status ||
                          ranking?.screening_status ||
                          "not_started";

                        const requiresReview =
                          provisional ||
                          ranking?.human_review_required === true ||
                          ranking?.human_decision_required === true ||
                          screeningStatus === "needs_hr_review";

                        const normalizedScore =
                          score === null ? null : Math.round(score * 100) / 100;
                        const isTie =
                          normalizedScore !== null &&
                          (scoreCounts.get(normalizedScore) ?? 0) > 1;

                        const components = asRecord(ranking?.component_scores);
                        const explanation = asRecord(ranking?.explanation);
                        const gaps = asRecord(ranking?.gaps);
                        const sourceResume = asRecord(components?.source_resume);
                        const matched = Array.isArray(components?.matched_requirements)
                          ? components.matched_requirements
                          : Array.isArray(gaps?.matched)
                            ? gaps.matched
                            : [];
                        const missing = Array.isArray(gaps?.missing_mandatory)
                          ? gaps.missing_mandatory
                          : [];
                        const partial = Array.isArray(gaps?.partial_or_unknown)
                          ? gaps.partial_or_unknown
                          : [];
                        const warnings = Array.isArray(ranking?.warnings)
                          ? ranking.warnings
                          : [];
                        const reviewFlags = Array.isArray(components?.hr_review_flags)
                          ? components.hr_review_flags
                          : [];

                        const screeningEvaluation = asRecord(ranking?.screening_evaluation);
                        const aiSummary = asRecord(screeningEvaluation?.ai_summary);

                        return (
                          <tr key={application.id} className="align-top hover:bg-slate-50">
                            <td className="px-5 py-4">
                              <p className="font-semibold text-slate-900">
                                {application.candidate_name || ranking?.candidate_name || "Candidate"}
                              </p>
                              <p className="mt-1 text-xs text-slate-500">
                                {application.candidate_email || "No email available"}
                              </p>
                            </td>

                            <td className="px-5 py-4">
                              {score !== null ? (
                                <>
                                  <p className="font-bold text-slate-900">
                                    {score.toFixed(1)}%
                                  </p>
                                  <span className="text-xs text-slate-500">
                                    {provisional ? "Provisional match score" : "Available score"}
                                  </span>
                                </>
                              ) : (
                                <span className="text-slate-500">Not calculated yet</span>
                              )}
                            </td>

                            <td className="px-5 py-4">
                              <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusClass(application.status)}`}>
                                {formatStatus(application.status)}
                              </span>
                            </td>

                            <td className="px-5 py-4">
                              <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusClass(screeningStatus)}`}>
                                {formatStatus(screeningStatus)}
                              </span>
                            </td>

                            <td className="px-5 py-4">
                              {ranking?.position != null ? (
                                <div>
                                  <span className="font-semibold text-slate-800">
                                    #{ranking.position}
                                  </span>
                                  {isTie && (
                                    <p className="mt-1 text-xs font-medium text-amber-700">
                                      Tied score
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">Not ranked</span>
                              )}
                            </td>

                            <td className="px-5 py-4">
                              {requiresReview ? (
                                <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                                  Required
                                </span>
                              ) : (
                                <span className="text-xs text-slate-500">No flag</span>
                              )}
                            </td>

                            <td className="px-5 py-4 text-slate-600">
                              {formatDate(application.applied_at)}
                            </td>

                            <td className="px-5 py-4">
                              <Link
                                href={`/recruiter/applications/${application.id}`}
                                className="font-semibold text-blue-600 hover:text-blue-800"
                              >
                                View Review
                              </Link>
                            </td>

                            <td colSpan={8} className="hidden" />
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {total > applications.length && (
                <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                  Showing {applications.length} of {total} applications. The list is
                  currently limited to the first 100 records.
                </p>
              )}
            </section>

            {rankingRecords.length > 0 && (
              <section className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Ranking explanations and evidence
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Review the evidence and gaps associated with each generated ranking.
                  </p>
                </div>

                {rankingRecords.map((ranking, index) => {
                  const application = applications.find(
                    (item) => item.id === ranking.application_id
                  );
                  const components = asRecord(ranking.component_scores);
                  const explanation = asRecord(ranking.explanation);
                  const gaps = asRecord(ranking.gaps);
                  const sourceResume = asRecord(components?.source_resume);

                  const matched = Array.isArray(components?.matched_requirements)
                    ? components.matched_requirements
                    : Array.isArray(gaps?.matched)
                      ? gaps.matched
                      : [];
                  const missing = Array.isArray(gaps?.missing_mandatory)
                    ? gaps.missing_mandatory
                    : [];
                  const partial = Array.isArray(gaps?.partial_or_unknown)
                    ? gaps.partial_or_unknown
                    : [];
                  const warnings = Array.isArray(ranking.warnings)
                    ? ranking.warnings
                    : [];
                  const reviewFlags = Array.isArray(components?.hr_review_flags)
                    ? components.hr_review_flags
                    : [];
                  const score = scoreFor(ranking);
                  const isTie =
                    score !== null &&
                    (scoreCounts.get(Math.round(score * 100) / 100) ?? 0) > 1;

                  const requiresReview =
                    ranking.human_review_required === true ||
                    ranking.human_decision_required === true ||
                    ranking.provisional === true;

                  const screeningEvaluation = asRecord(ranking.screening_evaluation);
                  const aiSummary = asRecord(screeningEvaluation?.ai_summary);

                  return (
                    <article
                      key={ranking.application_id ?? index}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-slate-50 p-4">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            {isTie ? "Tied ranking score" : "Ranking"} · Position {ranking.position ?? index + 1}
                          </p>
                          <h3 className="mt-1 text-lg font-bold text-slate-900">
                            {ranking.candidate_name || application?.candidate_name || "Candidate"}
                          </h3>
                          <p className="mt-1 text-xs text-slate-500">
                            {ranking.model_version || "Ranking model not specified"}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-2xl font-bold text-blue-800">
                            {score === null ? "Not scored" : `${score.toFixed(1)}%`}
                          </p>
                          {isTie && (
                            <p className="text-xs font-semibold text-amber-700">
                              Equal score shared by multiple applicants
                            </p>
                          )}
                          {requiresReview && (
                            <p className="mt-1 text-xs font-semibold text-amber-700">
                              HR review required
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="space-y-4 p-4">
                        {requiresReview && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                            <p className="text-sm font-semibold text-amber-900">
                              Provisional assessment — human review required
                            </p>
                            <p className="mt-1 text-sm text-amber-800">
                              This assessment is decision-support information only.
                              HR must verify candidate evidence and make the final decision.
                            </p>
                          </div>
                        )}

                        {typeof explanation?.summary === "string" && (
                          <div>
                            <h4 className="text-sm font-semibold text-slate-900">Assessment summary</h4>
                            <p className="mt-1 text-sm leading-6 text-slate-700">
                              {explanation.summary}
                            </p>
                          </div>
                        )}

                        {typeof explanation?.confidence_note === "string" && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                            <h4 className="text-sm font-semibold text-amber-900">Confidence and limitations</h4>
                            <p className="mt-1 text-sm text-amber-800">
                              {explanation.confidence_note}
                            </p>
                          </div>
                        )}

                        {typeof explanation?.scoring_method === "string" && (
                          <p className="text-xs text-slate-500">
                            Scoring method: {explanation.scoring_method.replace(/_/g, " ")}
                          </p>
                        )}

                        {sourceResume && (
                          <div className="rounded-lg bg-slate-50 p-3">
                            <h4 className="text-sm font-semibold text-slate-900">Source resume</h4>
                            <p className="mt-1 text-sm text-slate-700">
                              {String(sourceResume.filename ?? "Filename unavailable")}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              Parser: {String(sourceResume.parser_version ?? "Not available")}
                              {" · "}
                              Resume status: {String(components?.resume_status ?? "Not available")}
                            </p>
                          </div>
                        )}

                        {(matched.length > 0 || missing.length > 0 || partial.length > 0) && (
                          <div className="grid gap-3 md:grid-cols-3">
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                              <h4 className="text-sm font-semibold text-emerald-900">
                                Matched evidence
                              </h4>
                              {matched.length === 0 ? (
                                <p className="mt-2 text-sm text-emerald-800">No matched requirements recorded.</p>
                              ) : (
                                <ul className="mt-2 space-y-2 text-sm text-emerald-800">
                                  {matched.map((item, itemIndex) => {
                                    const detail = asRecord(item);
                                    return (
                                      <li key={itemIndex}>
                                        {displayValue(item)}
                                        {detail?.verification_status != null && (
                                          <span className="block text-xs">
                                            Verification: {String(detail.verification_status)}
                                          </span>
                                        )}
                                        {detail?.weight != null && (
                                          <span className="block text-xs">
                                            Weight: {String(detail.weight)}
                                          </span>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>

                            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                              <h4 className="text-sm font-semibold text-rose-900">
                                Missing mandatory evidence
                              </h4>
                              {missing.length === 0 ? (
                                <p className="mt-2 text-sm text-rose-800">No missing mandatory items recorded.</p>
                              ) : (
                                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-rose-800">
                                  {missing.map((item, itemIndex) => (
                                    <li key={itemIndex}>
                                      {displayValue(item)}
                                      {asRecord(item)?.reason != null && (
                                        <span className="block text-xs">
                                          {String(asRecord(item)?.reason)}
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>

                            <div className="rounded-lg border border-orange-200 bg-orange-50 p-3">
                              <h4 className="text-sm font-semibold text-orange-900">
                                Partial or unknown evidence
                              </h4>
                              {partial.length === 0 ? (
                                <p className="mt-2 text-sm text-orange-800">No partial or unknown items recorded.</p>
                              ) : (
                                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-orange-800">
                                  {partial.map((item, itemIndex) => (
                                    <li key={itemIndex}>
                                      {displayValue(item)}
                                      {asRecord(item)?.reason != null && (
                                        <span className="block text-xs">
                                          {String(asRecord(item)?.reason)}
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        )}

                        {warnings.length > 0 && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                            <h4 className="text-sm font-semibold text-amber-900">Resume and matching warnings</h4>
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
                              {warnings.map((warning, warningIndex) => (
                                <li key={warningIndex}>{displayValue(warning)}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {reviewFlags.length > 0 && (
                          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                            <h4 className="text-sm font-semibold text-rose-900">Profile verification flags</h4>
                            <ul className="mt-2 space-y-2 text-sm text-rose-800">
                              {reviewFlags.map((flag, flagIndex) => (
                                <li key={flagIndex}>{displayValue(flag)}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {typeof aiSummary?.summary === "string" && (
                          <div>
                            <h4 className="text-sm font-semibold text-slate-900">AI screening summary</h4>
                            <p className="mt-1 text-sm leading-6 text-slate-700">
                              {aiSummary.summary}
                            </p>
                          </div>
                        )}

                        {Array.isArray(explanation?.next_steps) && explanation.next_steps.length > 0 && (
                          <div>
                            <h4 className="text-sm font-semibold text-slate-900">Suggested HR verification steps</h4>
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                              {explanation.next_steps.map((step, stepIndex) => (
                                <li key={stepIndex}>{displayValue(step)}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                          <p className="text-xs text-slate-500">
                            Screening: {formatStatus(ranking.screening_status)}
                            {" · "}
                            Generated: {formatDate(ranking.generated_at)}
                          </p>
                          {ranking.application_id && (
                            <Link
                              href={`/recruiter/applications/${ranking.application_id}`}
                              className="text-sm font-semibold text-blue-700 hover:text-blue-900"
                            >
                              Open application review
                            </Link>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            <p className="text-xs leading-5 text-slate-500">
              Rankings and matching scores are decision-support information only.
              Resume evidence may be incomplete or unverified. Missing parsed evidence
              does not establish that a candidate lacks a qualification or skill.
              Qualified HR personnel must verify credentials and make all final decisions.
            </p>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}