import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

export async function GET() {
  try {
    const response = await hrosFetch("/chat/me", {
      method: "GET",
    });

    const responseText = await response.text();

    let data: {
      success?: boolean;
      profile?: {
        fullName?: string;
        role?: string;
        roleLabel?: string;
      };
      detail?: string;
      error?: string;
    };

    try {
      data = JSON.parse(responseText);
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid response from HROS backend." },
        { status: 502 }
      );
    }

    if (!response.ok) {
      return NextResponse.json(
        {
          success: false,
          error: data.detail || data.error || "Unable to retrieve your profile.",
        },
        { status: response.status }
      );
    }

    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("HROS current-user API error:", error);

    return NextResponse.json(
      { success: false, error: "Unable to connect to HROS backend." },
      { status: 502 }
    );
  }
}
