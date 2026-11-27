import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const allowedStatuses = [
  "under_review",
  "shortlisted",
  "interview_scheduled",
  "selected",
  "rejected",
];

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const applicationId = body.applicationId;
    const status = body.status;
    const note = typeof body.note === "string" ? body.note.trim() : "";

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (
      typeof applicationId !== "string" ||
      !uuidPattern.test(applicationId)
    ) {
      return NextResponse.json(
        { success: false, error: "A valid application ID is required." },
        { status: 400 },
      );
    }

    if (
      typeof status !== "string" ||
      !allowedStatuses.includes(status)
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid application status." },
        { status: 400 },
      );
    }

    if (note.length > 1000) {
      return NextResponse.json(
        { success: false, error: "The review note cannot exceed 1,000 characters." },
        { status: 400 },
      );
    }

    const response = await hrosFetch(
      `/applications/${applicationId}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          status,
          reason: note || null,
        }),
      },
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errorMessage =
        result.detail ||
        result.error ||
        "Unable to update application status.";

      return NextResponse.json(
        { success: false, error: errorMessage },
        { status: response.status },
      );
    }

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("Application status update failed:", error);

    return NextResponse.json(
      { success: false, error: "Unable to process the status update." },
      { status: 500 },
    );
  }
}