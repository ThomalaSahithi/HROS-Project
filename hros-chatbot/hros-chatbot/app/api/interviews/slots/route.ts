import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const applicationId = request.nextUrl.searchParams.get("application_id");
  if (applicationId && !UUID.test(applicationId)) {
    return NextResponse.json({ success: false, error: "Invalid application ID." }, { status: 400 });
  }

  const query = applicationId ? `?application_id=${encodeURIComponent(applicationId)}` : "";
  try {
    const response = await hrosFetch(`/interviews/slots${query}`, { method: "GET" });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to load proposed interview slots." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const applicationId = String(body.application_id ?? "");
  if (!UUID.test(applicationId)) {
    return NextResponse.json({ success: false, error: "Valid application_id is required." }, { status: 400 });
  }

  const slots = Array.isArray(body.slots) ? body.slots : [];
  if (slots.length === 0 || slots.length > 10) {
    return NextResponse.json({ success: false, error: "Provide between 1 and 10 interview slots." }, { status: 400 });
  }

  try {
    const response = await hrosFetch("/interviews/slots", {
      method: "POST",
      body: JSON.stringify({ application_id: applicationId, slots }),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to propose interview slots." }, { status: 502 });
  }
}
