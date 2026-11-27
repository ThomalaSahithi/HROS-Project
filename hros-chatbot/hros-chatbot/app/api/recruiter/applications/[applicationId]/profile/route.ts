import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ applicationId: string }> }
) {
  const { applicationId } = await context.params;
  if (!UUID.test(applicationId)) {
    return NextResponse.json({ success: false, error: "Invalid application ID." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const field = String(body.field ?? "");
  if (!["qualifications", "experience_years", "skills", "certifications"].includes(field)) {
    return NextResponse.json({ success: false, error: "Invalid profile field." }, { status: 400 });
  }

  try {
    const response = await hrosFetch(`/applications/${applicationId}/candidate-profile`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to update candidate profile provenance." }, { status: 502 });
  }
}
