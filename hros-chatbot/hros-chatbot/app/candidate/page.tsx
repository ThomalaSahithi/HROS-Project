import ApplyButton from "@/components/apply-button";
import CandidateResumeUpload from "@/components/candidate-resume-upload";
import CandidateScreening from "@/components/candidate-screening";
import CandidateProfile from "@/components/candidate-profile";
import CandidateSlotPicker from "@/components/candidate-slot-picker";
import CandidateSupportPanel from "@/components/candidate-support-panel";
import DashboardLayout from "@/components/dashboard-layout";
import { redirect } from "next/navigation";
import { hrosFetch } from "@/lib/hros-api";
import { BriefcaseBusiness, Clock3, BookmarkCheck, CalendarDays, CheckCircle2, XCircle } from "lucide-react";



// Database result types
type Job = {
  id: string;
  title: string;
  department: string | null;
  description: string | null;
  qualifications: string | null;
  experience_required: string | null;
  employment_type: string | null;
  application_deadline: string | null;
};

type Application = {
  id: string;
  job_id: string;
  status: string;
  applied_at: string;
  updated_at: string;
  job_title?: string;
  department?: string | null;
  screening_id?: string | null;
  screening_status?: string | null;
  screening_invited_at?: string | null;
  screening_submitted_at?: string | null;
};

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
};

type FAQ = {
  id: string;
  question: string;
  answer: string;
  category: string | null;
};

function formatDate(value: string | null) {
  if (!value) return "Not specified";

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function formatInterviewDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

function statusColor(status: string) {
  switch (status) {
    case "selected":
      return "bg-green-100 text-green-700";

    case "shortlisted":
      return "bg-blue-100 text-blue-700";

    case "interview_scheduled":
      return "bg-purple-100 text-purple-700";

    case "rejected":
      return "bg-red-100 text-red-700";

    case "under_review":
      return "bg-yellow-100 text-yellow-800";

    case "withdrawn":
      return "bg-gray-100 text-gray-700";

    default:
      return "bg-slate-100 text-slate-700";
  }
}

function readableStatus(status: string) {
  return status.replace(/_/g, " ").replace(/\b\w/g, (c) =>
    c.toUpperCase()
  );
}

export default async function CandidateDashboard({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; q?: string }>;
}) {
  const params = await searchParams;
  const searchQuery = (params.q ?? "").trim().toLowerCase();
  const requestedView = params.view ?? "dashboard";
  const activeView = ["dashboard", "jobs", "applications", "interviews", "screenings", "support", "faqs", "profile"].includes(requestedView)
    ? requestedView
    : "dashboard";
  // 1. Load the authenticated user profile from FastAPI.
  let profileResponse: Response;

  try {
    profileResponse = await hrosFetch("/chat/me", {
      method: "GET",
    });
  } catch {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <h1 className="text-2xl font-bold text-red-600">
          Unable to connect to HROS
        </h1>
        <p className="mt-2 text-slate-600">
          Please try again when the backend is available.
        </p>
      </main>
    );
  }

  if (profileResponse.status === 401) {
    redirect("/auth/login?role=candidate");
  }

  const profileResult = await profileResponse.json().catch(() => ({}));

  if (!profileResponse.ok || !profileResult.success || !profileResult.profile) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <h1 className="text-2xl font-bold text-red-600">
          Unable to load profile
        </h1>
        <p className="mt-2 text-slate-600">
          {profileResult.error || "Please contact your HROS administrator."}
        </p>
      </main>
    );
  }

  const profile = profileResult.profile as {
    fullName?: string;
    email?: string;
    hasCandidateProfile?: boolean;
    role?: string;
  };

  const role = String(profile.role || "").trim().toLowerCase();

  if (role !== "candidate") {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <h1 className="text-2xl font-bold text-red-600">
          Access denied
        </h1>
        <p className="mt-3 text-slate-600">
          Your account does not have candidate dashboard permission.
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Current role: {role || "Not assigned"}
        </p>
      </main>
    );
  }

  // 2. Load dashboard data from FastAPI.
  const safeFetch = async (path: string): Promise<Response | null> => {
    try {
      return await hrosFetch(path, { method: "GET" });
    } catch {
      return null;
    }
  };

  const [jobsResponse, applicationsResponse, interviewsResponse, faqsResponse] =
    await Promise.all([
      safeFetch("/jobs/published"),
      safeFetch("/applications?per_page=100"),
      safeFetch("/interviews?per_page=100"),
      safeFetch("/faqs"),
    ]);

  // 3. Parse vacancies.
  const jobsResult = jobsResponse
    ? await jobsResponse.json().catch(() => ({}))
    : {};

  const jobsError =
    !jobsResponse || !jobsResponse.ok
      ? "Unable to load vacancies. Please try again later."
      : null;

  const jobs = (jobsResult.jobs ?? []) as Job[];
  const filteredJobs = searchQuery
    ? jobs.filter((job) =>
        [
          job.title,
          job.department,
          job.description,
          job.qualifications,
          job.experience_required,
          job.employment_type,
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(searchQuery))
      )
    : jobs;

  // 4. Parse applications.
  const applicationsResult = applicationsResponse
    ? await applicationsResponse.json().catch(() => ({}))
    : {};

  const applicationError =
    !applicationsResponse || !applicationsResponse.ok
      ? "Unable to load applications. Please try again later."
      : null;

  const applicationRows = (applicationsResult.data ?? []) as (
    Application & { job_title?: string; department?: string | null }
  )[];

  const applications: Application[] = applicationRows;

  // 5. Parse interviews.
  const interviewsResult = interviewsResponse
    ? await interviewsResponse.json().catch(() => ({}))
    : {};

  const interviewError =
    !interviewsResponse || !interviewsResponse.ok
      ? "Unable to load interviews. Please try again later."
      : null;

  const interviews = (interviewsResult.data ?? []) as Interview[];

  // 6. Build job details for application and interview displays.
  const jobMap = new Map(
    applicationRows.map((application) => [
      application.job_id,
      {
        id: application.job_id,
        title: application.job_title || "Job listing",
        department: application.department || null,
      },
    ])
  );

  // 7. Parse recruitment FAQs.
  const faqsResult = faqsResponse
    ? await faqsResponse.json().catch(() => ({}))
    : {};

  const faqError =
    !faqsResponse || !faqsResponse.ok
      ? "Unable to load recruitment FAQs. Please try again later."
      : null;

  const faqs = (faqsResult.faqs ?? []) as FAQ[];

  // 8. Dashboard statistics.
  const totalJobs = jobs.length;
  const totalApplications = applications.length;

  const shortlistedApplications = applications.filter(
    (application) => application.status === "shortlisted"
  ).length;

  const underReviewApplications = applications.filter(
    (application) => application.status === "under_review"
  ).length;

  const selectedApplications = applications.filter(
    (application) => application.status === "selected"
  ).length;

  const rejectedApplications = applications.filter(
    (application) => application.status === "rejected"
  ).length;

  const scheduledInterviews = interviews.filter(
    (interview) => interview.interview_status === "scheduled"
  ).length;

  const candidateName = profile.fullName || "Candidate";
  const user = { email: profile.email || "Email unavailable" };
  const candidateRecord = Boolean(profile.hasCandidateProfile);
  // DASHBOARD UI
  // ==================================

  return (
    <DashboardLayout
      role="candidate"
      name={candidateName}
      email={user.email}
    >
      <div className="space-y-10">
        {activeView === "dashboard" && (
          <div id="overview" className="space-y-10">

        {/* WELCOME SECTION */}

        <section>
          <p className="text-sm font-semibold text-blue-600">
            CANDIDATE DASHBOARD
          </p>

          <h2 className="mt-2 text-3xl font-bold text-slate-900">
            Welcome, {candidateName}!
          </h2>

          <p className="mt-2 text-slate-600">
            Explore healthcare career opportunities and
            track your recruitment journey.
          </p>

          <p className="mt-2 text-sm text-slate-500">
            Logged in as: {user.email}
          </p>
        </section>

        {/* LIVE RECRUITMENT STATISTICS */}

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[
            {
              label: "Total Applications",
              value: totalApplications,
              color: "from-blue-500 to-indigo-600",
              background: "bg-blue-50",
              text: "text-blue-700",
              symbol: <BriefcaseBusiness size={18} />,
            },
            {
              label: "Under Review",
              value: underReviewApplications,
              color: "from-amber-400 to-orange-500",
              background: "bg-amber-50",
              text: "text-amber-700",
              symbol: <Clock3 size={18} />,
            },
            {
              label: "Shortlisted",
              value: shortlistedApplications,
              color: "from-emerald-400 to-green-600",
              background: "bg-emerald-50",
              text: "text-emerald-700",
              symbol: <BookmarkCheck size={18} />,
            },
            {
              label: "Scheduled Interviews",
              value: scheduledInterviews,
              color: "from-violet-500 to-purple-600",
              background: "bg-violet-50",
              text: "text-violet-700",
              symbol: <CalendarDays size={18} />,
            },
            {
              label: "Selected",
              value: selectedApplications,
              color: "from-teal-400 to-cyan-600",
              background: "bg-teal-50",
              text: "text-teal-700",
              symbol: <CheckCircle2 size={18} />,
            },
            {
              label: "Rejected",
              value: rejectedApplications,
              color: "from-rose-400 to-red-600",
              background: "bg-rose-50",
              text: "text-rose-700",
              symbol: <XCircle size={18} />,
            },
          ].map((stat) => (
            <article
              key={stat.label}
              className="group relative overflow-hidden rounded-2xl border border-slate-100 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-lg"
            >
              <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${stat.color}`} />
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${stat.background} ${stat.text} text-lg font-bold`}>
                  {stat.symbol}
                </span>
              </div>
              <p className="mt-4 text-3xl font-bold tracking-tight text-slate-900">
                {stat.value}
              </p>
              <p className="mt-1 text-xs text-slate-400">Your recruitment activity</p>
            </article>
          ))}
        </section>
          </div>
        )}

        {activeView === "jobs" && (
          <section id="jobs">

          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">

            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Available Job Vacancies
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Explore published healthcare opportunities.
              </p>
            </div>

            <span className="rounded-full bg-blue-100 px-4 py-2 text-sm font-semibold text-blue-700">
              {totalJobs} Jobs Available
            </span>

          </div>

          <form method="GET" action="/candidate" className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <input type="hidden" name="view" value="jobs" />
            <label htmlFor="candidate-job-search" className="mb-2 block text-sm font-semibold text-slate-700">
              Search vacancies
            </label>
            <div className="flex flex-wrap gap-3">
              <input
                id="candidate-job-search"
                type="search"
                name="q"
                defaultValue={params.q ?? ""}
                placeholder="Job title, department, qualification or keyword..."
                className="min-w-0 flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
              <button type="submit" className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-700">
                Search
              </button>
              {params.q && (
                <a href="/candidate?view=jobs" className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                  Clear
                </a>
              )}
            </div>
          </form>

          {searchQuery && !jobsError && jobs.length > 0 && filteredJobs.length === 0 && (
            <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              No vacancies match your search. Try another job title or keyword.
            </p>
          )}

          {jobsError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-700">
              Unable to load job vacancies.
              Please refresh the page or try again shortly.
            </div>
          ) : jobs.length === 0 ? (

            <div className="rounded-xl border bg-white p-8 text-center">
              <h3 className="text-lg font-semibold text-slate-800">
                No vacancies available
              </h3>

              <p className="mt-2 text-slate-500">
                There are currently no published job vacancies.
              </p>
            </div>

          ) : (

            <div className="grid gap-5 md:grid-cols-2">

              {filteredJobs.map((job) => (

                <article
                  key={job.id}
                  className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-md"
                >

                  <div className="flex items-start justify-between gap-3">

                    <div>
                      <h3 className="text-xl font-bold text-slate-900">
                        {job.title}
                      </h3>

                      <p className="mt-1 text-sm font-medium text-blue-600">
                        {job.department || "General Department"}
                      </p>
                    </div>

                    <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                      Published
                    </span>

                  </div>

                  <p className="mt-4 text-sm leading-6 text-slate-600">
                    {job.description || "No job description available."}
                  </p>

                  <div className="mt-5 space-y-3 border-t pt-4 text-sm">

                    <div>
                      <span className="font-semibold text-slate-800">
                        Qualification:
                      </span>

                      <p className="mt-1 text-slate-600">
                        {job.qualifications || "Not specified"}
                      </p>
                    </div>

                    <div>
                      <span className="font-semibold text-slate-800">
                        Experience:
                      </span>

                      <p className="mt-1 text-slate-600">
                        {job.experience_required || "Not specified"}
                      </p>
                    </div>

                    <div className="flex flex-wrap justify-between gap-2">

                      <p className="text-slate-600">
                        <span className="font-semibold text-slate-800">
                          Employment:
                        </span>{" "}
                        {job.employment_type || "Not specified"}
                      </p>

                      <p className="text-slate-500">
                        Deadline: {formatDate(job.application_deadline)}
                      </p>

                    </div>

                  </div>

                  {/* Candidate application action */}
                  <ApplyButton jobId={job.id} />

                </article>

              ))}

            </div>
          )}

        </section>
        )}

        {activeView === "interviews" && (
          <section id="interviews">
          <div className="mb-5">
            <h2 className="text-2xl font-bold text-slate-900">My Interviews</h2>
            <p className="mt-1 text-sm text-slate-500">
              View interview appointments, select from HR-proposed time slots, and read instructions shared by hospital HR teams.
            </p>
          </div>

          <CandidateSlotPicker />

          {interviewError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
              Interview details are temporarily unavailable. Please try again later.
            </div>
          ) : interviews.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              No interviews have been scheduled for your applications yet. If you are shortlisted, the hospital may share interview details here.
            </div>
          ) : (
            <div className="space-y-4">
              {interviews.map((interview) => {
                const application = applications.find((item) => item.id === interview.application_id);
                const linkedJob = application ? jobMap.get(application.job_id) : undefined;
                const statusClass = interview.interview_status === "scheduled"
                  ? "bg-blue-100 text-blue-800"
                  : interview.interview_status === "completed"
                    ? "bg-green-100 text-green-800"
                    : interview.interview_status === "cancelled"
                      ? "bg-red-100 text-red-700"
                      : "bg-amber-100 text-amber-800";

                return (
                  <article key={interview.id} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-semibold text-slate-900">
                          {interview.interview_round}
                        </h3>
                        <p className="mt-1 text-sm font-medium text-blue-700">
                          {linkedJob?.title || "Your application"}
                          {linkedJob?.department ? ` - ${linkedJob.department}` : ""}
                        </p>
                      </div>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass}`}>
                        {interview.interview_status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                      </span>
                    </div>

                    <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="font-semibold text-slate-800">Date and time</dt>
                        <dd className="mt-1 text-slate-600">{formatInterviewDate(interview.scheduled_at)}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-800">Duration</dt>
                        <dd className="mt-1 text-slate-600">{interview.duration_minutes} minutes</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-800">Interview mode</dt>
                        <dd className="mt-1 text-slate-600">
                          {interview.interview_mode === "online" ? "Online" : interview.interview_mode === "onsite" ? "Onsite" : "Telephone"}
                        </dd>
                      </div>
                      {interview.location && (
                        <div>
                          <dt className="font-semibold text-slate-800">Location</dt>
                          <dd className="mt-1 whitespace-pre-wrap text-slate-600">{interview.location}</dd>
                        </div>
                      )}
                    </dl>

                    {interview.meeting_link && (
                      <a
                        href={interview.meeting_link}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-4 inline-flex rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                      >
                        Join online interview
                      </a>
                    )}

                    {interview.candidate_message && (
                      <div className="mt-4 rounded-lg bg-slate-50 p-4">
                        <p className="text-sm font-semibold text-slate-800">Instructions from HR</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">{interview.candidate_message}</p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
        )}

        {activeView === "screenings" && (
          <section id="screenings">
          <div className="mb-5">
            <h2 className="text-2xl font-bold text-slate-900">
              My Screening Assessments
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Complete assessments assigned by your recruitment team.
            </p>
          </div>

          {applicationRows.filter((application) => application.screening_id).length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
              You don&apos;t have any screening assessments assigned yet.
            </div>
          ) : (
            <div className="space-y-4">
              {applicationRows
                .filter((application) => Boolean(application.screening_id))
                .map((application) => (
                  <CandidateScreening
                    key={application.screening_id}
                    screeningId={application.screening_id!}
                    jobTitle={application.job_title || "Job listing"}
                  />
                ))}
            </div>
          )}
        </section>
        )}

        {activeView === "applications" && (
          <section id="applications">

          <div className="mb-5">
            <h2 className="text-2xl font-bold text-slate-900">
              My Applications
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Track the status of your submitted applications.
            </p>
          </div>

          {(!candidateRecord && !profile.hasCandidateProfile) ? (

            <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-700">
              Unable to retrieve your candidate profile.
            </div>

          ) : applicationError ? (

            <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-700">
              Unable to retrieve your applications.
            </div>

          ) : !candidateRecord || applications.length === 0 ? (

            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">

              <h3 className="text-lg font-semibold text-slate-800">
                No applications yet
              </h3>

              <p className="mt-2 text-slate-500">
                Your submitted applications will appear here.
              </p>

              <a
                href="#jobs"
                className="mt-5 inline-block rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700"
              >
                Explore Vacancies
              </a>

              {!candidateRecord && (
                <p className="mt-4 text-xs text-slate-400">
                  Your candidate profile details will be required
                  when you submit your first application.
                </p>
              )}

            </div>

          ) : (

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">

              <table className="w-full text-left text-sm">

                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="p-4">Job Position</th>
                    <th className="p-4">Department</th>
                    <th className="p-4">Applied Date</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Resume</th>
                  </tr>
                </thead>

                <tbody>

                  {applications.map((application) => {

                    const linkedJob = jobMap.get(application.job_id);

                    return (
                      <tr
                        key={application.id}
                        className="border-t border-slate-100"
                      >

                        <td className="p-4 font-semibold text-slate-800">
                          {linkedJob?.title || "Job listing"}
                        </td>

                        <td className="p-4 text-slate-600">
                          {linkedJob?.department || "Not available"}
                        </td>

                        <td className="p-4 text-slate-600">
                          {formatDate(application.applied_at)}
                        </td>

                        <td className="p-4">
                          <span
                            className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${statusColor(application.status)}`}
                          >
                            {readableStatus(application.status)}
                          </span>
                        </td>
                        <td className="p-4">
                          <CandidateResumeUpload applicationId={application.id} />
                        </td>

                      </tr>
                    );

                  })}

                </tbody>

              </table>

            </div>

          )}

        </section>
        )}

        {activeView === "faqs" && (
          <section id="faqs">

          <div className="mb-5">
            <h2 className="text-2xl font-bold text-slate-900">
              Recruitment FAQs
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Answers to common recruitment questions.
            </p>
          </div>

          {faqError ? (

            <p className="rounded-lg bg-yellow-50 p-4 text-sm text-yellow-800">
              Recruitment FAQs are temporarily unavailable.
            </p>

          ) : faqs.length === 0 ? (

            <p className="rounded-lg border bg-white p-5 text-slate-500">
              No general FAQs have been added yet.
            </p>

          ) : (

            <div className="space-y-4">

              {faqs.map((faq) => (

                <details
                  key={faq.id}
                  className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                >

                  <summary className="cursor-pointer list-none font-semibold text-slate-900">

                    <div className="flex items-center justify-between gap-3">
                      <span>{faq.question}</span>

                      <span className="text-blue-600">
                        +
                      </span>
                    </div>

                  </summary>

                  <p className="mt-4 text-sm leading-7 text-slate-600">
                    {faq.answer}
                  </p>

                  {faq.category && (
                    <span className="mt-3 inline-block rounded-full bg-blue-50 px-3 py-1 text-xs text-blue-700">
                      {faq.category}
                    </span>
                  )}

                </details>

              ))}

            </div>

          )}

        </section>
        )}

        {activeView === "support" && (
          <section id="support">
            <CandidateSupportPanel />
          </section>
        )}

        {activeView === "profile" && (
          <section id="profile">
            <CandidateProfile applications={applications} />
          </section>
        )}

        {/* FOOTER */}

        <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-500">

          <p>
            HROS - Hospital Recruitment Operating System
          </p>

          <p className="mt-1">
            Recruitment assistance and career opportunities.
          </p>

        </footer>

      </div>
    </DashboardLayout>
  );
}


