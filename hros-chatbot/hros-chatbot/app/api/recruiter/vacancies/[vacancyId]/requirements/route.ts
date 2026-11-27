import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteContext = {
  params: Promise<{ vacancyId: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  const { vacancyId } = await context.params;
  if (!UUID.test(vacancyId)) {
    return NextResponse.json({ success: false, error: "Invalid vacancy ID." }, { status: 400 });
  }
  try {
    const response = await hrosFetch(`/vacancies/${vacancyId}/requirements`, { method: "GET" });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to load vacancy requirements." }, { status: 502 });
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { vacancyId } = await context.params;
  if (!UUID.test(vacancyId)) {
    return NextResponse.json({ success: false, error: "Invalid vacancy ID." }, { status: 400 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 });
  }
  try {
    const response = await hrosFetch(`/vacancies/${vacancyId}/requirements/draft`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to save requirement draft." }, { status: 502 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { vacancyId } = await context.params;
  if (!UUID.test(vacancyId)) {
    return NextResponse.json({ success: false, error: "Invalid vacancy ID." }, { status: 400 });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const action = String(body.action ?? "");
  try {
    if (action === "suggest") {
      const response = await hrosFetch(`/vacancies/${vacancyId}/requirements/suggest`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      return NextResponse.json(data, { status: response.status });
    }

    if (action === "approve") {
      const versionId = String(body.version_id ?? "");
      if (!UUID.test(versionId)) {
        return NextResponse.json({ success: false, error: "Valid draft version_id is required." }, { status: 400 });
      }
      const response = await hrosFetch(
        `/vacancies/${vacancyId}/requirements/${versionId}/approve`,
        {
          method: "POST",
          body: JSON.stringify({}),
        }
      );
      const data = await response.json().catch(() => ({}));
      return NextResponse.json(data, { status: response.status });
    }

    return NextResponse.json({ success: false, error: "Unsupported requirement action." }, { status: 400 });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to process requirement action." }, { status: 502 });
  }
}
