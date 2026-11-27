"use client";

import { useEffect, useState, type FormEvent } from "react";
import CandidateResumeUpload from "@/components/candidate-resume-upload";

type ApplicationOption = {
  id: string;
  job_title?: string;
  status: string;
};

type ProfileData = {
  full_name: string;
  email: string;
  phone: string;
  qualifications: string;
  experience_years: number | "";
  location: string;
  linkedin_url: string;
  summary: string;
};

const emptyProfile: ProfileData = {
  full_name: "",
  email: "",
  phone: "",
  qualifications: "",
  experience_years: "",
  location: "",
  linkedin_url: "",
  summary: "",
};

export default function CandidateProfile({
  applications,
}: {
  applications: ApplicationOption[];
}) {
  const [profile, setProfile] = useState<ProfileData>(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [applicationId, setApplicationId] = useState(
    applications[0]?.id ?? "",
  );

  useEffect(() => {
    async function loadProfile() {
      try {
        const response = await fetch("/api/profile/me", {
          cache: "no-store",
        });
        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.detail || result.error || "Unable to load profile.");
        }

        setProfile({
          ...emptyProfile,
          ...result.profile,
          full_name: result.profile.full_name ?? "",
          email: result.profile.email ?? "",
          phone: result.profile.phone ?? "",
          qualifications: result.profile.qualifications ?? "",
          experience_years: result.profile.experience_years ?? "",
          location: result.profile.location ?? "",
          linkedin_url: result.profile.linkedin_url ?? "",
          summary: result.profile.summary ?? "",
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load profile.");
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, []);

  function updateField(
    field: keyof ProfileData,
    value: string | number,
  ) {
    setProfile((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch("/api/profile/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: profile.full_name,
          phone: profile.phone,
          qualifications: profile.qualifications,
          experience_years:
            profile.experience_years === ""
              ? null
              : Number(profile.experience_years),
          location: profile.location,
          linkedin_url: profile.linkedin_url,
          summary: profile.summary,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.detail || result.error || "Profile update failed.");
      }

      setMessage("Your profile has been updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Profile update failed.");
    } finally {
      setSaving(false);
    }
  }

  const fieldClass =
    "mt-1 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
        Loading your profile...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold text-blue-600">CANDIDATE ACCOUNT</p>
        <h2 className="mt-1 text-2xl font-bold text-slate-900">My Profile</h2>
        <p className="mt-1 text-sm text-slate-500">
          Keep your personal and professional information up to date.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h3 className="mb-5 text-lg font-semibold text-slate-900">
          Personal information
        </h3>

        <div className="grid gap-5 md:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Full name
            <input
              required
              maxLength={200}
              className={fieldClass}
              value={profile.full_name}
              onChange={(e) => updateField("full_name", e.target.value)}
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Email address
            <input
              type="email"
              readOnly
              className={`${fieldClass} cursor-not-allowed bg-slate-50`}
              value={profile.email}
            />
            <span className="mt-1 block text-xs text-slate-500">
              Email changes require verification.
            </span>
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Phone number
            <input
              type="tel"
              required
              maxLength={30}
              className={fieldClass}
              value={profile.phone}
              onChange={(e) => updateField("phone", e.target.value)}
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Location
            <input
              maxLength={200}
              className={fieldClass}
              value={profile.location}
              onChange={(e) => updateField("location", e.target.value)}
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Qualifications
            <input
              required
              maxLength={2000}
              className={fieldClass}
              value={profile.qualifications}
              onChange={(e) => updateField("qualifications", e.target.value)}
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Years of experience
            <input
              type="number"
              min="0"
              max="80"
              className={fieldClass}
              value={profile.experience_years}
              onChange={(e) =>
                updateField(
                  "experience_years",
                  e.target.value === "" ? "" : Number(e.target.value),
                )
              }
            />
          </label>

          <label className="block text-sm font-medium text-slate-700 md:col-span-2">
            LinkedIn profile URL
            <input
              type="url"
              maxLength={500}
              placeholder="https://www.linkedin.com/in/your-profile"
              className={fieldClass}
              value={profile.linkedin_url}
              onChange={(e) => updateField("linkedin_url", e.target.value)}
            />
          </label>

          <label className="block text-sm font-medium text-slate-700 md:col-span-2">
            Professional summary
            <textarea
              rows={5}
              className={fieldClass}
              value={profile.summary}
              onChange={(e) => updateField("summary", e.target.value)}
              placeholder="Briefly describe your experience, skills and professional interests."
            />
          </label>
        </div>

        {message && (
          <p role="status" className="mt-4 text-sm font-medium text-green-700">
            {message}
          </p>
        )}

        {error && (
          <p role="alert" className="mt-4 text-sm font-medium text-red-600">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save profile"}
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-slate-900">Resume management</h3>
        <p className="mt-1 text-sm text-slate-500">
          Upload a PDF or DOCX resume to one of your applications. A new upload
          is attached to the application you select.
        </p>

        {applications.length > 0 ? (
          <div className="mt-5 space-y-3">
            <label className="block text-sm font-medium text-slate-700">
              Select application
              <select
                className={fieldClass}
                value={applicationId}
                onChange={(e) => setApplicationId(e.target.value)}
              >
                {applications.map((application) => (
                  <option key={application.id} value={application.id}>
                    {application.job_title || "Job application"} â€” {application.status}
                  </option>
                ))}
              </select>
            </label>

            {applicationId && (
              <CandidateResumeUpload
                key={applicationId}
                applicationId={applicationId}
              />
            )}
          </div>
        ) : (
          <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
            You need an application before you can upload a resume here.
          </p>
        )}
      </section>
    </div>
  );
}
