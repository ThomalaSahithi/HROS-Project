import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PUT(
  request: Request,
  context: { params: Promise<{ screeningId: string }> }
) {
  try {
    const { screeningId } = await context.params;

    if (!UUID_PATTERN.test(screeningId)) {
      return NextResponse.json(
        { success: false, error: "Invalid screening ID." },
        { status: 400 }
      );
    }

    const body = await request.json();

    if (
      !body ||
      typeof body.answers !== "object" ||
      body.answers === null ||
      Array.isArray(body.answers) ||
      typeof body.submit !== "boolean"
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid screening responses." },
        { status: 400 }
      );
    }

    const response = await hrosFetch(
      `/screenings/${encodeURIComponent(screeningId)}/responses`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      }
    );

    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json(
      { success: false, error: "Unable to save screening responses." },
      { status: 500 }
    );
  }
}