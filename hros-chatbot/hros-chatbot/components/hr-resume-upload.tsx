"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type ApplicationOption = {
  id: string;
  job_title: string;
  status: string;
};

type Props = {
  applications: ApplicationOption[];
};

export default function HRResumeUpload({ applications }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [applicationId, setApplicationId] = useState(
    applications[0]?.id || "",
  );
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [uploadedFilename, setUploadedFilename] = useState("");

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setMessage("");
    setStatus("");

    if (!applicationId) {
      setMessage("Please select an application first.");
      event.target.value = "";
      return;
    }

    const allowed = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    const extension = file.name.split(".").pop()?.toLowerCase();

    if (
      !allowed.includes(file.type) ||
      !["pdf", "docx"].includes(extension || "")
    ) {
      setMessage("Please select a valid PDF or DOCX file.");
      event.target.value = "";
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setMessage("Resume must be smaller than 10 MB.");
      event.target.value = "";
      return;
    }

    setLoading(true);
    setUploadedFilename(file.name);

    try {
      const form = new FormData();
      form.append("file", file);

      const uploadResponse = await fetch(
        `/api/recruiter/applications/${applicationId}/resumes`,
        { method: "POST", body: form },
      );
      const uploadResult = await uploadResponse.json();

      if (!uploadResponse.ok) {
        throw new Error(
          uploadResult.detail || uploadResult.error || "Resume upload failed.",
        );
      }

      const resumeId = uploadResult.resume_id;
      if (!resumeId) {
        throw new Error("The server did not return a resume ID.");
      }

      if (uploadResult.status !== "duplicate_existing") {
        const processResponse = await fetch(
          `/api/recruiter/resumes/${resumeId}/complete-upload`,
          { method: "POST" },
        );
        const processResult = await processResponse.json();

        if (!processResponse.ok) {
          throw new Error(
            processResult.detail ||
              processResult.error ||
              "Could not start resume processing.",
          );
        }
      }

      setStatus("queued");
      setMessage("Resume uploaded. Processing has started.");

      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));

        const statusResponse = await fetch(
          `/api/recruiter/resumes/${resumeId}/status`,
          { cache: "no-store" },
        );
        const statusResult = await statusResponse.json();

        if (!statusResponse.ok) {
          throw new Error(
            statusResult.detail ||
              statusResult.error ||
              "Could not retrieve resume status.",
          );
        }

        setStatus(statusResult.status);

        if (
          ["parsed", "needs_review", "failed"].includes(statusResult.status)
        ) {
          if (statusResult.status === "failed") {
            setMessage("Resume processing failed. Please contact support.");
          } else if (statusResult.status === "needs_review") {
            setMessage("Resume parsed. HR review is required.");
            router.refresh();
          } else {
            setMessage("Resume successfully uploaded and parsed.");
            router.refresh();
          }
          return;
        }
      }

      setMessage(
        "Resume is still processing. Please refresh the profile later.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Something went wrong.",
      );
    } finally {
      setLoading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <label
          htmlFor="hr-resume-application"
          className="mb-1 block text-sm font-medium text-slate-700"
        >
          Select application
        </label>
        <select
          id="hr-resume-application"
          value={applicationId}
          onChange={(event) => setApplicationId(event.target.value)}
          disabled={loading || applications.length === 0}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {applications.length === 0 && (
            <option value="">No applications available</option>
          )}
          {applications.map((application) => (
            <option key={application.id} value={application.id}>
              {application.job_title} — {application.status.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </div>

      {uploadedFilename && (
        <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
          <p className="text-xs font-semibold text-blue-800">
            Uploaded file
          </p>
          <p className="mt-1 break-all text-sm text-slate-700">
            {uploadedFilename}
          </p>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={handleUpload}
        disabled={loading || !applicationId}
        className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:font-semibold file:text-blue-700 hover:file:bg-blue-100 disabled:opacity-50"
      />

      {loading && (
        <p className="text-sm text-blue-700">Uploading / processing...</p>
      )}

      {status && (
        <p className="text-sm font-medium text-slate-600">
          Status: {status.replace(/_/g, " ")}
        </p>
      )}

      {message && (
        <p role="status" aria-live="polite" className="text-sm text-slate-600">
          {message}
        </p>
      )}
    </div>
  );
}