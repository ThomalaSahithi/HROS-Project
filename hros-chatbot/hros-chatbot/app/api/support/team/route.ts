import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";
export async function GET() {
  try {
    const response = await hrosFetch("/support/team");
    const result = await response.json().catch(() => null);
    if (!response.ok) return NextResponse.json({ success: false, error: result?.detail ?? "Unable to load HR team." }, { status: response.status });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ success: false, error: "HROS API unavailable." }, { status: 502 }); }
}
