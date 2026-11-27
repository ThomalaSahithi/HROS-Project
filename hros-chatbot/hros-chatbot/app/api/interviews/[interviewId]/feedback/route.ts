import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_RECOMMENDATIONS = new Set([
  "strong_hire",
  "hire",
  "undecided",
  "no_hire",
  "strong_no_hire",
  "strongly_recommend",
  "recommend",
  "neutral",
  "not_recommend",
  "strongly_not_recommend",
]);

type RouteContext = {
  params: Promise<{ interviewId: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  const { interviewId } = await context.params;
  if (!UUID.test(interviewId)) {
    return NextResponse.json({ success: false, error: "Invalid interview ID." }, { status: 400 });
  }
  try {
    const response = await hrosFetch(`/interviews/${interviewId}/feedback`, { method: "GET" });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to load interview feedback." }, { status: 502 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { interviewId } = await context.params;
  if (!UUID.test(interviewId)) {
    return NextResponse.json({ success: false, error: "Invalid interview ID." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const rating = Number(body.overall_rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ success: false, error: "Overall rating must be an integer between 1 and 5." }, { status: 400 });
  }

  const recommendation = typeof body.recommendation === "string" ? body.recommendation.trim() : "undecided";
  if (recommendation && !ALLOWED_RECOMMENDATIONS.has(recommendation)) {
    return NextResponse.json({ success: false, error: "Invalid recommendation value." }, { status: 400 });
  }

  const parseOptionalScore = (raw: unknown): number | null => {
    if (raw === null || raw === undefined || raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
  };

  try {
    const response = await hrosFetch(`/interviews/${interviewId}/feedback`, {
      method: "POST",
      body: JSON.stringify({
        overall_rating: rating,
        technical_score: parseOptionalScore(body.technical_score),
        communication_score: parseOptionalScore(body.communication_score),
        culture_fit_score: parseOptionalScore(body.job_readiness_score ?? body.culture_fit_score),
        strengths: typeof body.strengths === "string" ? body.strengths.trim().slice(0, 3000) : null,
        concerns: typeof body.concerns === "string" ? body.concerns.trim().slice(0, 3000) : null,
        recommendation,
        detailed_notes: typeof body.detailed_notes === "string" ? body.detailed_notes.trim().slice(0, 10000) : null,
      }),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to save interview feedback." }, { status: 502 });
  }
}
