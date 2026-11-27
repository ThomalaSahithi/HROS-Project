import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

async function forward(response: Response) {
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = result?.detail;
    const error = typeof detail === "string" ? detail : result?.error ?? "Support request failed.";
    return NextResponse.json({ success: false, error }, { status: response.status });
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
}

export async function GET() {
  try { return await forward(await hrosFetch("/support")); }
  catch { return NextResponse.json({ success: false, error: "Unable to reach HROS API." }, { status: 502 }); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    return await forward(await hrosFetch("/support", { method: "POST", body: JSON.stringify(body) }));
  } catch { return NextResponse.json({ success: false, error: "Invalid request or HROS API unavailable." }, { status: 400 }); }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    return await forward(await hrosFetch("/support", { method: "PATCH", body: JSON.stringify(body) }));
  } catch { return NextResponse.json({ success: false, error: "Invalid request or HROS API unavailable." }, { status: 400 }); }
}
