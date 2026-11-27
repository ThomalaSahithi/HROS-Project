import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string }> }
) {
  try {
    const { candidateId } = await params;
    const body = await request.json();

    const response = await hrosFetch(
      `/candidates/${encodeURIComponent(candidateId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      }
    );

    const payload = await response.json().catch(() => ({}));

    return NextResponse.json(payload, {
      status: response.status,
    });
  } catch (error) {
    console.error("Candidate update proxy failed:", error);

    return NextResponse.json(
      { success: false, error: "Unable to save candidate update." },
      { status: 500 }
    );
  }
}