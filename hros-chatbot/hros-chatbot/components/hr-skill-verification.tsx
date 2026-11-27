"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type SkillEvidence = {
  source?: string;
  excerpt?: string;
};

type CandidateSkill = {
  display_name: string;
  evidence: SkillEvidence[];
  verification_status: "unverified" | "verified" | "rejected";
  verified_by: string | null;
  verified_at: string | null;
  source_count: number;
};

type Props = {
  candidateId: string;
  skills: CandidateSkill[];
};

export default function HRSkillVerification({ candidateId, skills }: Props) {
  const router = useRouter();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function decide(skillName: string, status: "verified" | "rejected") {
    setSaving(skillName);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch(
        `/api/recruiter/candidates/${candidateId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            skill_decisions: [
              {
                skill_name: skillName,
                status,
                reason: reasons[skillName]?.trim() || `Marked ${status} by HR`,
              },
            ],
          }),
        }
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(result.detail || "Could not save the skill decision.");
      }

      setSuccess(`${skillName} marked ${status}.`);
      setReasons((current) => ({ ...current, [skillName]: "" }));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSaving(null);
    }
  }

  function formatDate(value: string | null) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;

    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  return (
    <div className="space-y-3">
      {skills.length === 0 ? (
        <p className="text-sm text-slate-500">No extracted skills are available.</p>
      ) : (
        skills.map((skill) => (
          <article
            key={skill.display_name.toLowerCase()}
            className="rounded-lg border border-slate-200 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-slate-900">
                {skill.display_name}
              </h4>

              <span
                className={`rounded-full px-2 py-1 text-xs font-semibold ${
                  skill.verification_status === "verified"
                    ? "bg-green-100 text-green-800"
                    : skill.verification_status === "rejected"
                      ? "bg-red-100 text-red-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {skill.verification_status === "verified"
                  ? "Verified"
                  : skill.verification_status === "rejected"
                    ? "Rejected"
                    : "Unverified"}
              </span>
            </div>

            <p className="mt-1 text-xs text-slate-500">
              Found in {skill.source_count} resume record(s)
            </p>

            {skill.evidence?.length > 0 && (
              <div className="mt-3 space-y-2">
                {skill.evidence.map((item, index) => (
                  <p
                    key={index}
                    className="rounded-md bg-slate-50 p-3 text-xs leading-5 text-slate-600 whitespace-pre-wrap break-words"
                  >
                    {item.excerpt || "No evidence excerpt available."}
                  </p>
                ))}
              </div>
            )}

            {skill.verified_at && (
              <p className="mt-2 text-xs text-slate-500">
                Last reviewed: {formatDate(skill.verified_at) || "Date unavailable"}
              </p>
            )}

            <label className="mt-3 block text-xs font-medium text-slate-600">
              HR decision reason (optional)
              <textarea
                value={reasons[skill.display_name] || ""}
                onChange={(event) =>
                  setReasons((current) => ({
                    ...current,
                    [skill.display_name]: event.target.value,
                  }))
                }
                rows={2}
                maxLength={1000}
                placeholder="Add a reason for this decision..."
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
              />
            </label>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => decide(skill.display_name, "verified")}
                className="rounded-md bg-green-700 px-3 py-2 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50"
              >
                {saving === skill.display_name ? "Saving..." : "Verify"}
              </button>

              <button
                type="button"
                disabled={saving !== null}
                onClick={() => decide(skill.display_name, "rejected")}
                className="rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          </article>
        ))
      )}

      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {success && (
        <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-700">
          {success}
        </p>
      )}
    </div>
  );
}