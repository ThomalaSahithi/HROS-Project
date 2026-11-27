import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function GET(_request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params;
  if (!UUID.test(requestId)) return NextResponse.json({ success: false, error: "Invalid support request ID." }, { status: 400 });
  try {
    const response = await hrosFetch(`/support/${requestId}/history`);
    const result = await response.json().catch(() => null);
    if (!response.ok) return NextResponse.json({ success: false, error: result?.detail ?? "Unable to load request history." }, { status: response.status });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ success: false, error: "HROS API unavailable." }, { status: 502 }); }
}
