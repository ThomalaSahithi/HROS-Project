"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Profile = {
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  qualifications?: string | null;
  experience_years?: number | null;
  location?: string | null;
};

export default function ApplyButton({ jobId }: { jobId: string }) {
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    qualifications: "",
    experience_years: "",
    location: "",
  });

  useEffect(() => {
    if (!open) return;

    let active = true;

    async function loadProfile() {
      setLoadingProfile(true);
      setMessage("");

      try {
        const response = await fetch("/api/profile/me", {
          cache: "no-store",
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.detail || result.error || "Unable to load your profile.");
        }

        if (!active) return;

        const profile: Profile = result.profile || {};

        setForm({
          full_name: profile.full_name || "",
          email: profile.email || "",
          phone: profile.phone || "",
          qualifications: profile.qualifications || "",
          experience_years:
            profile.experience_years == null
              ? ""
              : String(profile.experience_years),
          location: profile.location || "",
        });
      } catch (error) {
        if (active) {
          setMessage(
            error instanceof Error ? error.message : "Unable to load your profile.",
          );
        }
      } finally {
        if (active) setLoadingProfile(false);
      }
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, [open]);

  function updateField(
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function readResponse(response: Response) {
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const detail = result.detail;
      const error =
        typeof detail === "string"
          ? detail
          : Array.isArray(detail)
            ? detail.map((item: { msg?: string }) => item.msg).join(", ")
            : result.error;

      throw new Error(error || "The request could not be completed.");
    }

    return result;
  }

  async function handleApply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setSuccess(false);

    if (!file) {
      setMessage("Please upload your resume before applying.");
      return;
    }

    const extension = file.name.toLowerCase().split(".").pop();

    if (!["pdf", "docx"].includes(extension || "")) {
      setMessage("Only PDF and DOCX resumes are accepted.");
      return;
    }

    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      setMessage("Please select a valid resume smaller than 10 MB.");
      return;
    }

    if (!form.full_name.trim() || !form.phone.trim() || !form.qualifications.trim()) {
      setMessage("Full name, phone and highest qualification are required.");
      return;
    }

    if (
      form.experience_years.trim() !== "" &&
      (!Number.isInteger(Number(form.experience_years)) ||
        Number(form.experience_years) < 0 ||
        Number(form.experience_years) > 80)
    ) {
      setMessage("Enter a valid number of years of experience (0 to 80).");
      return;
    }

    setLoading(true);

    try {
      const profileResponse = await fetch("/api/profile/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: form.full_name.trim(),
          phone: form.phone.trim(),
          qualifications: form.qualifications.trim(),
          experience_years:
            form.experience_years.trim() === ""
              ? null
              : Number(form.experience_years),
          location: form.location.trim() || null,
        }),
      });

      await readResponse(profileResponse);

      const applicationResponse = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });

      const applicationResult = await readResponse(applicationResponse);
      const applicationId = applicationResult.application?.id;

      if (!applicationId) {
        throw new Error("Application was created, but its ID was not returned. Please contact support before applying again.");
      }

      const uploadForm = new FormData();
      uploadForm.append("file", file);

      let uploadResponse: Response;

      try {
        uploadResponse = await fetch(
          `/api/applications/${applicationId}/resumes`,
          { method: "POST", body: uploadForm },
        );
      } catch {
        throw new Error(
          "Your application was created, but the resume upload failed. Please contact support with your application ID: " + applicationId,
        );
      }

      const uploadResult = await readResponse(uploadResponse);
      const resumeId = uploadResult.resume_id;

      if (!resumeId) {
        throw new Error(
          "Your application was created, but the resume ID was not returned. Please contact support with your application ID: " + applicationId,
        );
      }

      try {
        const processingResponse = await fetch(
          `/api/resumes/${resumeId}/complete-upload`,
          { method: "POST" },
        );

        await readResponse(processingResponse);
      } catch {
        throw new Error(
          "Your application and resume were uploaded, but resume processing could not start. Please contact support with your application ID: " + applicationId,
        );
      }

      setSuccess(true);
      setMessage("Your application and resume have been submitted successfully.");
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Something went wrong. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  return (
    <div className="mt-5">
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setMessage("");
          }}
          className="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700"
        >
          Apply Now
        </button>
      )}

      {open && (
        <form
          onSubmit={handleApply}
          className="mt-4 max-w-2xl space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              Job Application
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Review your details and upload your resume to apply.
            </p>
          </div>

          {loadingProfile ? (
            <p className="text-sm text-slate-600">Loading your profile...</p>
          ) : (
            <>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Full name *
                </label>
                <input
                  name="full_name"
                  value={form.full_name}
                  onChange={updateField}
                  required
                  maxLength={200}
                  disabled={loading || success}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Registered email
                </label>
                <input
                  value={form.email}
                  readOnly
                  className={`${inputClass} bg-slate-100`}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Phone number *
                </label>
                <input
                  name="phone"
                  type="tel"
                  value={form.phone}
                  onChange={updateField}
                  required
                  maxLength={30}
                  disabled={loading || success}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Highest qualification *
                </label>
                <textarea
                  name="qualifications"
                  value={form.qualifications}
                  onChange={updateField}
                  required
                  rows={2}
                  disabled={loading || success}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Years of experience
                </label>
                <input
                  name="experience_years"
                  type="number"
                  min="0"
                  max="80"
                  step="1"
                  value={form.experience_years}
                  onChange={updateField}
                  disabled={loading || success}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Current location
                </label>
                <input
                  name="location"
                  value={form.location}
                  onChange={updateField}
                  maxLength={200}
                  disabled={loading || success}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Resume (PDF or DOCX, maximum 10 MB) *
                </label>
                <input
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  required
                  disabled={loading || success}
                  onChange={(event) => {
                    const selected = event.target.files?.[0] || null;
                    setFile(selected);
                    setMessage("");
                  }}
                  className="mt-2 block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:font-medium file:text-blue-700 hover:file:bg-blue-100"
                />
                {file && (
                  <p className="mt-2 text-sm text-slate-600">
                    Selected file: {file.name}
                  </p>
                )}
              </div>

              {message && (
  <p
    role="alert"
    className={`text-sm ${success ? "text-green-700" : "text-red-600"}`}
  >
    {message}
  </p>
)}

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={loading || loadingProfile || success}
                  className="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {loading ? "Submitting application..." : success ? "Application Submitted" : "Submit Application"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setMessage("");
                  }}
                  disabled={loading}
                  className="rounded-lg border border-slate-300 px-5 py-3 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </>
          )}

          {message && loadingProfile && (
            <p role="alert" className="text-sm text-red-600">{message}</p>
          )}
        </form>
      )}

      {!open && message && (
        <p role="status" className="mt-3 text-sm text-red-600">
          {message}
        </p>
      )}
    </div>
  );
}
