import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ slotId: string }> }
) {
  const { slotId } = await context.params;
  if (!UUID.test(slotId)) {
    return NextResponse.json({ success: false, error: "Invalid slot ID." }, { status: 400 });
  }

  try {
    const response = await hrosFetch(`/interviews/slots/${slotId}/book`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ success: false, error: "Unable to confirm interview slot." }, { status: 502 });
  }
}
