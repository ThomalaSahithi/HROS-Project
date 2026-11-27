import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

async function readBody(request: NextRequest) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const body = await readBody(request);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  let path = "";
  let payload: Record<string, unknown> | undefined;
  const action = body.action;

  if (action === "create_template") {
    if (!validId(body.vacancy_id) || !Array.isArray(body.questions) || body.questions.length === 0) {
      return NextResponse.json({ error: "A vacancy and at least one question are required." }, { status: 400 });
    }
    path = "/screening-templates";
    payload = {
      vacancy_id: body.vacancy_id,
      questions: body.questions,
      rubric: body.rubric && typeof body.rubric === "object" ? body.rubric : {},
    };
  } else if (action === "publish_template") {
    if (!validId(body.template_id)) {
      return NextResponse.json({ error: "Invalid template ID." }, { status: 400 });
    }
    path = `/screening-templates/${body.template_id}/publish`;
    payload = {};
  } else if (action === "invite") {
    if (!validId(body.application_id) || !validId(body.template_id)) {
      return NextResponse.json({ error: "Invalid application or template ID." }, { status: 400 });
    }
    path = `/applications/${body.application_id}/screenings?template_id=${body.template_id}`;
    payload = {};
  } else if (action === "evaluate") {
    if (!validId(body.screening_id)) {
      return NextResponse.json({ error: "Invalid screening ID." }, { status: 400 });
    }
    path = `/screenings/${body.screening_id}/evaluate`;
    payload = {};
  } else if (action === "human_decision") {
    if (!validId(body.application_id) ||
        !["advance", "hold", "request_info", "not_advanced", "select"].includes(String(body.decision)) ||
        typeof body.reason !== "string" ||
        body.reason.trim().length < 10 ||
        body.reason.trim().length > 2000) {
      return NextResponse.json({ error: "A valid decision and a reason of 10–2000 characters are required." }, { status: 400 });
    }
    path = `/applications/${body.application_id}/human-decision`;
    payload = { decision: body.decision, reason: body.reason.trim() };
  } else if (action === "override_screening") {
    if (!validId(body.screening_id) ||
        typeof body.reason !== "string" ||
        body.reason.trim().length < 5 ||
        body.reason.trim().length > 2000) {
      return NextResponse.json({ error: "A valid screening ID and override reason (5–2000 chars) are required." }, { status: 400 });
    }
    const score =
      body.overridden_score !== undefined && body.overridden_score !== null && body.overridden_score !== ""
        ? Number(body.overridden_score)
        : null;
    if (score !== null && (!Number.isFinite(score) || score < 0 || score > 100)) {
      return NextResponse.json({ error: "Overridden score must be between 0 and 100." }, { status: 400 });
    }
    path = `/screenings/${body.screening_id}/override`;
    payload = {
      overridden_score: score,
      overridden_outcome: typeof body.overridden_outcome === "string" && body.overridden_outcome.trim()
        ? body.overridden_outcome.trim()
        : "hr_approved",
      reason: body.reason.trim(),
    };
  } else {
    return NextResponse.json({ error: "Unsupported screening action." }, { status: 400 });
  }

  try {
    const response = await hrosFetch(path, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ error: "Unable to contact the HROS API." }, { status: 502 });
  }
}

export async function GET(request: NextRequest) {
  const vacancyId = request.nextUrl.searchParams.get("vacancyId");
  if (!validId(vacancyId)) {
    return NextResponse.json({ error: "A valid vacancy ID is required." }, { status: 400 });
  }

  try {
    const response = await hrosFetch(`/vacancies/${vacancyId}/rankings`, {
      method: "GET",
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ error: "Unable to contact the HROS API." }, { status: 502 });
  }
}