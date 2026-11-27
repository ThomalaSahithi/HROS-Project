"use client";

import { useRef, useState } from "react";

type Props = {
  applicationId: string;
};

export default function CandidateResumeUpload({
  applicationId,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const lastFileRef = useRef<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [canRetry, setCanRetry] = useState(false);

  async function uploadFile(file: File) {
    setMessage("");
    setStatus("");
    setCanRetry(false);

    const allowed = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "",
    ];

    const extension = file.name.split(".").pop()?.toLowerCase();

    if (
      !allowed.includes(file.type) ||
      !["pdf", "docx"].includes(extension || "")
    ) {
      setMessage("Please select a valid PDF or DOCX file.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setMessage("Resume must be smaller than 10 MB.");
      return;
    }

    lastFileRef.current = file;
    setLoading(true);
    setProgress(25);

    try {
      const form = new FormData();
      form.append("file", file);

      const uploadResponse = await fetch(
        `/api/recruiter/applications/${applicationId}/resumes`,
        {
          method: "POST",
          body: form,
        },
      );

      const uploadResult = await uploadResponse.json();

      if (!uploadResponse.ok) {
        throw new Error(
          uploadResult.detail ||
          uploadResult.error ||
          "Resume upload failed.",
        );
      }

      const resumeId = uploadResult.resume_id;

      if (!resumeId) {
        throw new Error("The server did not return a resume ID.");
      }

      setProgress(55);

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
      setProgress(75);
      setMessage("Resume uploaded securely. Extracting qualifications and skills...");

      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1500));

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
          ["parsed", "needs_review", "failed"].includes(
            statusResult.status,
          )
        ) {
          setProgress(100);
          if (statusResult.status === "failed") {
            setCanRetry(true);
            setMessage("Resume processing failed. You can retry safely below or upload a clearer PDF/DOCX.");
          } else if (statusResult.status === "needs_review") {
            setMessage("Resume parsed with warnings. HR will review and verify extracted details.");
          } else {
            setMessage("Resume uploaded and parsed. HR will verify extracted facts during review.");
          }
          return;
        }
      }

      setMessage(
        "Resume is still processing in the background. Please refresh your dashboard shortly.",
      );
    } catch (error) {
      setCanRetry(true);
      setStatus("failed");
      setMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong while uploading.",
      );
    } finally {
      setLoading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  async function handleUpload(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    if (!file) return;
    await uploadFile(file);
  }

  return (
    <div className="min-w-52 space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={handleUpload}
        disabled={loading}
        className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-700 hover:file:bg-blue-100 disabled:opacity-50"
      />
      <p className="text-[11px] leading-4 text-slate-500">
        PDF or DOCX, max 10 MB. Uploaded resumes are parsed to summarize skills and qualifications; HR reviews and verifies all extracted details.
      </p>

      {loading && (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-blue-600 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-xs text-blue-700">
            Uploading / processing ({progress}%)...
          </p>
        </div>
      )}

      {status && (
        <p className="text-xs font-medium text-slate-600">
          Status: {status.replace(/_/g, " ")}
        </p>
      )}

      {message && (
        <p
          role="status"
          aria-live="polite"
          className={`text-xs ${status === "failed" ? "text-rose-700" : "text-slate-600"}`}
        >
          {message}
        </p>
      )}

      {canRetry && lastFileRef.current && !loading && (
        <button
          type="button"
          onClick={() => lastFileRef.current && void uploadFile(lastFileRef.current)}
          className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
        >
          Retry upload
        </button>
      )}
    </div>
  );
}