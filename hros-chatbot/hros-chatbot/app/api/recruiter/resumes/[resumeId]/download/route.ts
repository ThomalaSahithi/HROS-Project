import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ resumeId: string }> }
) {
  const { resumeId } = await context.params;
  if (!UUID.test(resumeId)) {
    return NextResponse.json({ success: false, error: "Invalid resume ID." }, { status: 400 });
  }
  try {
    const response = await hrosFetch(`/resumes/${resumeId}/download`, { method: "GET" });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return NextResponse.json(err, { status: response.status });
    }
    const buffer = await response.arrayBuffer();
    const contentType = response.headers.get("content-type") || "application/octet-stream";
    const disposition =
      response.headers.get("content-disposition") || `attachment; filename="resume-${resumeId}.txt"`;
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": disposition,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to download resume." }, { status: 502 });
  }
}
