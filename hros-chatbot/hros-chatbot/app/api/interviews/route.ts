import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

async function readApiResponse(response: Response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const applicationId = url.searchParams.get("applicationId");

    if (applicationId && !UUID_PATTERN.test(applicationId)) {
      return jsonError("Invalid application ID.", 400);
    }

    const query = new URLSearchParams({ per_page: "100" });
    if (applicationId) query.set("application_id", applicationId);

    const response = await hrosFetch(`/interviews?${query.toString()}`);
    const result = await readApiResponse(response);

    if (!response.ok) {
      return jsonError(
        result?.detail || result?.error || "Unable to load interview records.",
        response.status,
      );
    }

    return NextResponse.json(
      { success: true, interviews: result?.data ?? [] },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return jsonError("An unexpected error occurred while loading interviews.", 500);
  }
}

export async function POST(request: Request) {
  try {
    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return jsonError("Request body must be valid JSON.", 400);
    }

    const applicationId = body.applicationId;
    const interviewRound =
      typeof body.interviewRound === "string" ? body.interviewRound.trim() : "";
    const scheduledAt = body.scheduledAt;
    const durationMinutes = Number(body.durationMinutes);
    const interviewMode = body.interviewMode;
    const meetingLink =
      typeof body.meetingLink === "string" ? body.meetingLink.trim() : "";
    const location =
      typeof body.location === "string" ? body.location.trim() : "";
    const candidateMessage =
      typeof body.candidateMessage === "string" ? body.candidateMessage.trim() : "";

    if (typeof applicationId !== "string" || !UUID_PATTERN.test(applicationId)) {
      return jsonError("A valid application ID is required.", 400);
    }

    if (!interviewRound || interviewRound.length > 100) {
      return jsonError("Interview round must contain 1-100 characters.", 400);
    }

    if (
      typeof scheduledAt !== "string" ||
      !Number.isFinite(Date.parse(scheduledAt)) ||
      Date.parse(scheduledAt) <= Date.now()
    ) {
      return jsonError("Choose a valid future interview date and time.", 400);
    }

    if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 240) {
      return jsonError("Interview duration must be between 15 and 240 minutes.", 400);
    }

    if (!["online", "onsite", "phone"].includes(String(interviewMode))) {
      return jsonError("Choose online, onsite or telephone interview mode.", 400);
    }

    if (interviewMode === "online") {
      try {
        if (new URL(meetingLink).protocol !== "https:") {
          return jsonError("Online interviews require a valid HTTPS meeting link.", 400);
        }
      } catch {
        return jsonError("Online interviews require a valid HTTPS meeting link.", 400);
      }
    }

    if (interviewMode === "onsite" && (!location || location.length > 500)) {
      return jsonError("Onsite interviews require a location of up to 500 characters.", 400);
    }

    if (candidateMessage.length > 2000) {
      return jsonError("Candidate instructions cannot exceed 2,000 characters.", 400);
    }

    const timezone =
      typeof body.timezone === "string" && body.timezone.trim()
        ? body.timezone.trim().slice(0, 64)
        : "Asia/Kolkata";

    const response = await hrosFetch("/interviews", {
      method: "POST",
      body: JSON.stringify({
        application_id: applicationId,
        interview_round: interviewRound,
        scheduled_at: new Date(scheduledAt).toISOString(),
        duration_minutes: durationMinutes,
        timezone,
        interview_mode: interviewMode,
        meeting_link: meetingLink || null,
        location: location || null,
        candidate_message: candidateMessage || null,
      }),
    });

    const result = await readApiResponse(response);

    if (!response.ok) {
      return jsonError(
        result?.detail || result?.error || "Unable to schedule this interview.",
        response.status,
      );
    }

    // Fetch the created record so the existing scheduler receives
    // the same interview object shape it used before migration.
    const listResponse = await hrosFetch(
      `/interviews?application_id=${encodeURIComponent(applicationId)}&per_page=100`,
    );
    const listResult = await readApiResponse(listResponse);

    const interview = Array.isArray(listResult?.data)
      ? listResult.data.find(
          (item: { id?: string }) => item.id === result?.interview_id,
        )
      : null;

    if (!listResponse.ok || !interview) {
      return NextResponse.json(
        {
          success: true,
          message: "Interview scheduled successfully.",
          interview: null,
          interviewId: result?.interview_id,
        },
        { status: 201, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Interview scheduled successfully.",
        interview,
      },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return jsonError("An unexpected error occurred while scheduling the interview.", 500);
  }
}