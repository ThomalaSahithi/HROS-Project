"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function HRNotesForm({
  candidateId,
}: {
  candidateId: string;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function saveNote() {
    const trimmedNote = note.trim();

    if (!trimmedNote) {
      setError("Please enter an HR note before saving.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `/api/recruiter/candidates/${encodeURIComponent(candidateId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ notes: trimmedNote }),
        }
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.detail || result.error || "Unable to save HR note."
        );
      }

      setNote("");
      setSuccess("HR note saved successfully.");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save HR note."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
      <label
        htmlFor="hr-candidate-note"
        className="mb-2 block text-sm font-semibold text-slate-800"
      >
        Add an HR note
      </label>

      <textarea
        id="hr-candidate-note"
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={5000}
        rows={4}
        placeholder="Record screening observations, verification details, or follow-up actions..."
        disabled={saving}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:opacity-60"
      />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-500">
          {note.length}/5000 characters
        </span>

        <button
          type="button"
          onClick={saveNote}
          disabled={saving || !note.trim()}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save HR note"}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {success && (
        <p role="status" className="mt-3 text-sm text-emerald-700">
          {success}
        </p>
      )}
    </div>
  );
}