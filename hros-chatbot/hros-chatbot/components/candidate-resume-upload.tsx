"use client";

import { useRef, useState } from "react";

type Props = {
  applicationId: string;
};

export default function CandidateResumeUpload({
  applicationId,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");

  async function handleUpload(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    if (!file) return;

    setMessage("");
    setStatus("");
    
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

      // Check processing status for up to one minute.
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
          ["parsed", "needs_review", "failed"].includes(
            statusResult.status,
          )
        ) {
          if (statusResult.status === "failed") {
            setMessage("Resume processing failed. Please contact HR.");
          } else if (statusResult.status === "needs_review") {
            setMessage("Resume parsed. HR review is required.");
          } else {
            setMessage("Resume successfully uploaded and parsed.");
          }
          return;
        }
      }

      setMessage(
        "Resume is still processing. Please refresh your dashboard later.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong.",
      );
    } finally {
      setLoading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  return (
    <div className="min-w-44 space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={handleUpload}
        disabled={loading}
        className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-700 hover:file:bg-blue-100 disabled:opacity-50"
      />

      {loading && (
        <p className="text-xs text-blue-700">
          Uploading / processing...
        </p>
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
          className="text-xs text-slate-600"
        >
          {message}
        </p>
      )}
    </div>
  );
}