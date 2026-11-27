import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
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

    const response = await hrosFetch(
      `/screenings/${encodeURIComponent(screeningId)}`
    );
    const data = await response.json().catch(() => ({}));

    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json(
      { success: false, error: "Unable to load this screening." },
      { status: 500 }
    );
  }
}