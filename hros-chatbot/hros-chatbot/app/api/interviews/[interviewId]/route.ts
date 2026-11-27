import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_STATUSES = ["scheduled", "completed", "cancelled", "no_show"] as const;
const ALLOWED_MODES = ["online", "onsite", "phone"] as const;

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

function isFutureDate(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getTime() > Date.now();
}

function validMeetingLink(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ interviewId: string }> }
) {
  try {
    const { interviewId } = await params;

    if (!UUID_PATTERN.test(interviewId)) {
      return jsonError("Invalid interview ID.", 400);
    }

    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return jsonError("Request body must be valid JSON.", 400);
    }

    const update: Record<string, unknown> = {};

    if (body.interviewStatus !== undefined) {
      if (
        typeof body.interviewStatus !== "string" ||
        !ALLOWED_STATUSES.includes(body.interviewStatus as (typeof ALLOWED_STATUSES)[number])
      ) {
        return jsonError("Invalid interview status.", 400);
      }
      update.interview_status = body.interviewStatus;
    }

    if (body.interviewRound !== undefined) {
      if (
        typeof body.interviewRound !== "string" ||
        !body.interviewRound.trim() ||
        body.interviewRound.trim().length > 100
      ) {
        return jsonError("Interview round must contain 1-100 characters.", 400);
      }
      update.interview_round = body.interviewRound.trim();
    }

    if (body.scheduledAt !== undefined) {
      if (!isFutureDate(body.scheduledAt)) {
        return jsonError("Choose a valid future interview date and time.", 400);
      }
      update.scheduled_at = new Date(body.scheduledAt).toISOString();
    }

    if (body.durationMinutes !== undefined) {
      const duration = Number(body.durationMinutes);
      if (!Number.isInteger(duration) || duration < 15 || duration > 240) {
        return jsonError("Interview duration must be between 15 and 240 minutes.", 400);
      }
      update.duration_minutes = duration;
    }

    if (body.interviewMode !== undefined) {
      if (
        typeof body.interviewMode !== "string" ||
        !ALLOWED_MODES.includes(body.interviewMode as (typeof ALLOWED_MODES)[number])
      ) {
        return jsonError("Choose online, onsite or phone interview mode.", 400);
      }
      update.interview_mode = body.interviewMode;
    }

    if (body.meetingLink !== undefined) {
      if (body.meetingLink !== null && typeof body.meetingLink !== "string") {
        return jsonError("Invalid meeting link.", 400);
      }

      const link = typeof body.meetingLink === "string" ? body.meetingLink.trim() : "";

      if (link && !validMeetingLink(link)) {
        return jsonError("Meeting links must use HTTPS.", 400);
      }

      update.meeting_link = link || null;
    }

    if (body.location !== undefined) {
      if (body.location !== null && typeof body.location !== "string") {
        return jsonError("Invalid interview location.", 400);
      }

      const location = typeof body.location === "string" ? body.location.trim() : "";

      if (location.length > 500) {
        return jsonError("Interview location cannot exceed 500 characters.", 400);
      }

      update.location = location || null;
    }

    if (body.candidateMessage !== undefined) {
      if (body.candidateMessage !== null && typeof body.candidateMessage !== "string") {
        return jsonError("Invalid candidate instructions.", 400);
      }

      const message = typeof body.candidateMessage === "string"
        ? body.candidateMessage.trim()
        : "";

      if (message.length > 2000) {
        return jsonError("Candidate instructions cannot exceed 2,000 characters.", 400);
      }

      update.candidate_message = message || null;
    }

    if (body.reason !== undefined) {
      if (body.reason !== null && typeof body.reason !== "string") {
        return jsonError("Invalid update reason.", 400);
      }

      const reason = typeof body.reason === "string" ? body.reason.trim() : "";

      if (reason.length > 1000) {
        return jsonError("Update reason cannot exceed 1,000 characters.", 400);
      }

      update.reason = reason || null;
    }

    if (body.timezone !== undefined) {
      if (typeof body.timezone !== "string" || !body.timezone.trim() || body.timezone.trim().length > 64) {
        return jsonError("Invalid timezone.", 400);
      }
      update.timezone = body.timezone.trim();
    }

    if (Object.keys(update).length === 0) {
      return jsonError("No interview changes were provided.", 400);
    }

    if (
      update.interview_mode === "online" &&
      (typeof update.meeting_link !== "string" || !validMeetingLink(update.meeting_link))
    ) {
      return jsonError("Online interviews require a valid HTTPS meeting link.", 400);
    }

    if (
      update.interview_mode === "onsite" &&
      (typeof update.location !== "string" || !update.location.trim())
    ) {
      return jsonError("Onsite interviews require a location.", 400);
    }

    const response = await hrosFetch(`/interviews/${interviewId}`, {
      method: "PATCH",
      body: JSON.stringify(update),
    });

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      const detail = result?.detail;
      const message =
        typeof detail === "string"
          ? detail
          : typeof result?.error === "string"
            ? result.error
            : "Unable to update interview.";

      return jsonError(message, response.status);
    }

    return NextResponse.json(
      {
        success: true,
        message: result?.message ?? "Interview updated successfully.",
        interview: result?.interview ?? null,
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  } catch {
    return jsonError(
      "An unexpected error occurred while updating the interview.",
      500
    );
  }
}