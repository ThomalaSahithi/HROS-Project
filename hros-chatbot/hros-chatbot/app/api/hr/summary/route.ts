import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

export async function GET() {
  try {
    const response = await hrosFetch("/hr/summary");
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      return NextResponse.json(
        {
          error:
            result.detail ||
            result.error ||
            "Unable to retrieve HR statistics.",
        },
        { status: response.status }
      );
    }

    return NextResponse.json(
      {
        success: true,
        summary: result,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to the HROS API." },
      { status: 500 }
    );
  }
}