import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";
export async function GET() {
  try {
    const response = await hrosFetch("/support/notifications");
    const result = await response.json().catch(() => null);
    if (!response.ok) return NextResponse.json({ success: false, error: result?.detail ?? "Unable to load notifications." }, { status: response.status });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ success: false, error: "HROS API unavailable." }, { status: 502 }); }
}
export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const response = await hrosFetch("/support/notifications", { method: "PATCH", body: JSON.stringify(body) });
    const result = await response.json().catch(() => null);
    if (!response.ok) return NextResponse.json({ success: false, error: result?.detail ?? "Unable to update notifications." }, { status: response.status });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ success: false, error: "Invalid request or HROS API unavailable." }, { status: 400 }); }
}
