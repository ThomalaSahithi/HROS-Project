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
    const response = await hrosFetch(`/vacancies/${vacancyId}/rankings`, { method: "GET" });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to load vacancy rankings." }, { status: 502 });
  }
}

export async function POST(_request: NextRequest, context: RouteContext) {
  const { vacancyId } = await context.params;
  if (!UUID.test(vacancyId)) {
    return NextResponse.json({ success: false, error: "Invalid vacancy ID." }, { status: 400 });
  }
  try {
    const genRes = await hrosFetch(`/vacancies/${vacancyId}/rankings/generate`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (!genRes.ok) {
      const errData = await genRes.json().catch(() => ({}));
      return NextResponse.json(errData, { status: genRes.status });
    }
    const rankRes = await hrosFetch(`/vacancies/${vacancyId}/rankings`, { method: "GET" });
    const rankData = await rankRes.json().catch(() => ({}));
    return NextResponse.json(rankData, { status: rankRes.status });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to generate rankings." }, { status: 502 });
  }
}
