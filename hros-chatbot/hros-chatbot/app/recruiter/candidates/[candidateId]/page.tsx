import Link from "next/link";
import { redirect } from "next/navigation";
import { type ReactNode } from "react";
import { hrosFetch } from "@/lib/hros-api";
import HRNotesForm from "./hr-notes-form";
import HRResumeUpload from "@/components/hr-resume-upload";
import HRSkillVerification from "@/components/hr-skill-verification";

type CandidateProfile = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  created_at: string | null;
  applications: Array<{
    id: string;
    job_id: string;
    status: string;
    applied_at: string | null;
    job_title: string;
    match_score: number | null;
  }>;
  resume_profile: {
    extracted_json: unknown;
    warnings: unknown;
    processed_at: string | null;
    filename: string | null;
    status: string | null;
  } | null;
  resume_history: Array<{
    id: string;
    application_id: string;
    filename: string;
    status: string;
    size_bytes: number;
    uploaded_at: string | null;
    processed_at: string | null;
    warnings: unknown;
  }>;  interviews: Array<{
    id: string;
    interview_round: string | null;
    scheduled_at: string | null;
    interview_mode: string | null;
    interview_status: string | null;
    duration_minutes: number | null;
    job_title: string;
  }>;
  hr_notes: Array<{
    id: string;
    action: string;
    after_state: unknown;
    reason: string | null;
    created_at: string | null;
  }>;
  skills: Array<{
    display_name: string;
    evidence: Array<{
      source?: string;
      excerpt?: string;
    }>;
    verification_status: "unverified" | "verified" | "rejected";
    verified_by: string | null;
    verified_at: string | null;
    source_count: number;
  }>;
};

function formatDate(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-xl font-bold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

export default async function CandidateProfilePage({
  params,
}: {
  params: Promise<{ candidateId: string }>;
}) {
  const { candidateId } = await params;

  const response = await hrosFetch(
    `/candidates/${encodeURIComponent(candidateId)}`,
    { method: "GET" }
  );

  if (response.status === 401) redirect("/auth/login");

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => ({}));
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-5xl rounded-xl border border-red-200 bg-white p-6">
          <h1 className="text-xl font-bold text-red-700">
            Unable to load candidate profile
          </h1>
          <p className="mt-2 text-slate-600">
            {errorPayload.detail || errorPayload.error || "The candidate could not be found."}
          </p>
          <Link
            href="/recruiter/candidates"
            className="mt-5 inline-block font-semibold text-blue-600"
          >
            Back to Candidate Directory
          </Link>
        </div>
      </main>
    );
  }

  const candidate = (await response.json()) as CandidateProfile;

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-6 py-5">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div>
            <p className="text-xl font-bold text-blue-700">HROS Recruitment</p>
            <p className="text-sm text-slate-500">Candidate Profile Management</p>
          </div>
          <Link
            href="/recruiter"
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            HR Dashboard
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <Link
          href="/recruiter/candidates"
          className="text-sm font-semibold text-blue-600 hover:text-blue-800"
        >
          ← Back to Candidate Directory
        </Link>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-3xl font-bold text-slate-900">
            {candidate.full_name}
          </h1>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
            <span>Email: {candidate.email || "Not provided"}</span>
            <span>Phone: {candidate.phone || "Not provided"}</span>
            <span>Candidate ID: {candidate.id}</span>
          </div>
          <p className="mt-3 text-sm text-slate-500">
            Registered: {formatDate(candidate.created_at)}
          </p>
        </section>

        <Section title="Application History">
          {candidate.applications.length === 0 ? (
            <p className="text-sm text-slate-500">No applications found.</p>
          ) : (
            <div className="space-y-3">
              {candidate.applications.map((application) => (
                <article
                  key={application.id}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-slate-900">
                        {application.job_title}
                      </h3>
                      <p className="mt-1 text-sm text-slate-500">
                        Applied: {formatDate(application.applied_at)}
                      </p>
                      {application.match_score != null && (
                        <p className="mt-1 text-sm text-slate-500">
                          Match score: {application.match_score}
                        </p>
                      )}
                    </div>
                    <span className="h-fit rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                      {application.status.replace(/_/g, " ")}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Section>

        <Section title="Resume Information">
          {!candidate.resume_profile ? (
            <p className="text-sm text-slate-500">
              No resume parsing record is available for this candidate.
            </p>
          ) : (
            <div className="space-y-3 text-sm text-slate-700">
              <p>File: {candidate.resume_profile.filename || "Not available"}</p>
              <p>Status: {candidate.resume_profile.status || "Not available"}</p>
              <p>Processed: {formatDate(candidate.resume_profile.processed_at)}</p>
              {(() => {
                const extracted = candidate.resume_profile?.extracted_json;

                if (!extracted || typeof extracted !== "object" || Array.isArray(extracted)) {
                  return (
                    <p className="rounded-lg bg-slate-50 p-4 text-slate-500">
                      No structured resume information is available.
                    </p>
                  );
                }

                const root = extracted as Record<string, unknown>;
                const rawProfile = root.profile;
                const profile =
                  rawProfile && typeof rawProfile === "object" && !Array.isArray(rawProfile)
                    ? rawProfile as Record<string, unknown>
                    : root;

                const display = (value: unknown) =>
                  typeof value === "string" && value.trim()
                    ? value
                    : "Not available";

                const displayEntries = (value: unknown, fields: string[]) => {
                  if (!Array.isArray(value) || value.length === 0) {
                    return "Not available";
                  }

                  return (
                    value
                      .map((item) => {
                        if (typeof item === "string") return item;

                        if (
                          !item ||
                          typeof item !== "object" ||
                          Array.isArray(item)
                        ) {
                          return "";
                        }

                        const record = item as Record<string, unknown>;

                        return fields
                          .filter(
                            (field) =>
                              record[field] !== null &&
                              record[field] !== undefined &&
                              String(record[field]).trim() !== ""
                          )
                          .map((field) => String(record[field]))
                          .join(" — ");
                      })
                      .filter(Boolean)
                      .join("\n\n") || "Not available"
                  );
                };

                const skills = Array.isArray(profile.skills) ? profile.skills : [];
                const projects = Array.isArray(profile.projects) ? profile.projects : [];

                const warnings = Array.isArray(candidate.resume_profile?.warnings)
                  ? candidate.resume_profile.warnings
                  : typeof candidate.resume_profile?.warnings === "string"
                    ? [candidate.resume_profile.warnings]
                    : [];

                return (
                  <div className="space-y-4">
                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-3 font-semibold text-slate-900">Contact Information</h3>
                      <p>Email: {display(profile.email)}</p>
                      <p className="mt-1">Phone: {display(profile.phone)}</p>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-3 font-semibold text-slate-900">Education and Qualifications</h3>
                      <p className="whitespace-pre-wrap">
                        {displayEntries(profile.education, [
                          "degree",
                          "field",
                          "institution",
                          "year",
                        ])}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap">
                        Qualifications: {display(profile.qualifications)}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-3 font-semibold text-slate-900">Work Experience</h3>
                      <p className="whitespace-pre-wrap">
                        {displayEntries(profile.experience, [
                          "title",
                          "company",
                          "start_date",
                          "end_date",
                          "description",
                        ])}
                      </p>
                      <p className="mt-2">
                        Experience duration: {profile.experience_years != null
                          ? `${String(profile.experience_years)} ${Number(profile.experience_years) === 1 ? "year" : "years"}`
                          : "Not available"}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-3 font-semibold text-slate-900">Extracted Skills and HR Verification</h3>
                      <HRSkillVerification
                        candidateId={candidate.id}
                        skills={candidate.skills || []}
                      />
                      <p className="mt-3 text-xs text-slate-500">
                        Resume-extracted skills must be independently checked by HR. Verification records an HR review decision; it does not independently validate professional credentials.
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-2 font-semibold text-slate-900">Certifications</h3>
                      <p className="whitespace-pre-wrap">
                        {displayEntries(profile.certifications, ["value"])}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-2 font-semibold text-slate-900">Projects</h3>
                      {projects.length === 0 ? (
                        <p className="text-slate-500">No projects were extracted.</p>
                      ) : (
                        <ul className="list-inside list-disc space-y-1">
                          {projects.map((project, index) => (
                            <li key={index}>
                              {typeof project === "string"
                                ? project
                                : JSON.stringify(project)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                      <h3 className="mb-2 font-semibold text-amber-900">Parsing Warnings</h3>
                      {warnings.length === 0 ? (
                        <p className="text-sm text-amber-800">No parsing warnings reported.</p>
                      ) : (
                        <ul className="list-inside list-disc space-y-1 text-sm text-amber-800">
                          {warnings.map((warning, index) => (
                            <li key={index}>
                              {typeof warning === "string" ? warning : JSON.stringify(warning)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </Section>

        <Section title="Uploaded Resume History">
          {candidate.resume_history.length === 0 ? (
            <p className="text-sm text-slate-500">
              No resumes have been uploaded for this candidate yet.
            </p>
          ) : (
            <div className="space-y-3">
              {candidate.resume_history.map((resume) => {
                const application = candidate.applications.find(
                  (item) => item.id === resume.application_id
                );

                return (
                  <article
                    key={resume.id}
                    className="rounded-lg border border-slate-200 p-4"
                  >
                    <h3 className="font-semibold text-slate-900">
                      {resume.filename}
                    </h3>
                    <p className="mt-1 text-sm text-slate-600">
                      Application: {application?.job_title || "Application record"}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      Uploaded: {formatDate(resume.uploaded_at)}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      Status: {resume.status.replace(/_/g, " ")}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      File size: {(resume.size_bytes / 1024).toFixed(1)} KB
                    </p>
                    {resume.processed_at && (
                      <p className="mt-1 text-sm text-slate-600">
                        Processed: {formatDate(resume.processed_at)}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </Section>
        <Section title="Upload Resume on Behalf of Candidate">
          <p className="mb-3 text-sm text-slate-600">
            Select the candidate's application and upload their resume for processing and HR review.
          </p>
          <HRResumeUpload
            applications={candidate.applications.map((application) => ({
              id: application.id,
              job_title: application.job_title,
              status: application.status,
            }))}
          />
        </Section>

        <Section title="Interviews">
          {candidate.interviews.length === 0 ? (
            <p className="text-sm text-slate-500">No interview records found.</p>
          ) : (
            <div className="space-y-3">
              {candidate.interviews.map((interview) => (
                <article
                  key={interview.id}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <h3 className="font-semibold text-slate-900">
                    {interview.job_title}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Round: {interview.interview_round || "Not specified"}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Scheduled: {formatDate(interview.scheduled_at)}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Mode: {interview.interview_mode || "Not specified"} · Status: {interview.interview_status || "Not specified"}
                  </p>
                  {interview.duration_minutes != null && (
                    <p className="mt-1 text-sm text-slate-600">
                      Duration: {interview.duration_minutes} minutes
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </Section>

        <Section title="HR Notes and Updates">
          <HRNotesForm candidateId={candidateId} />
          {candidate.hr_notes.length === 0 ? (
            <p className="text-sm text-slate-500">No HR notes recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {candidate.hr_notes.map((note) => (
                <article
                  key={note.id}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <p className="font-semibold text-slate-900">
                    {note.action.replace(/_/g, " ")}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {note.reason || "No reason provided"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatDate(note.created_at)}
                  </p>
                  {(() => {
                    const state = note.after_state;
                    if (
                      !state ||
                      typeof state !== "object" ||
                      !("notes" in state) ||
                      typeof state.notes !== "string"
                    ) {
                      return null;
                    }

                    return (
                      <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                        {state.notes}
                      </p>
                    );
                  })()}
                </article>
              ))}
            </div>
          )}
        </Section>
      </div>
    </main>
  );
}