import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

export async function GET() {
  try {
    const response = await hrosFetch("/profile/me");
    const result = await response.json().catch(() => ({}));

    return NextResponse.json(result, {
      status: response.status,
    });
  } catch (error) {
    console.error("Profile retrieval error:", error);

    return NextResponse.json(
      { success: false, error: "Unable to load your profile." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid profile data." },
        { status: 400 },
      );
    }

    const response = await hrosFetch("/profile/me", {
      method: "PATCH",
      body: JSON.stringify(body),
    });

    const result = await response.json().catch(() => ({}));

    return NextResponse.json(result, {
      status: response.status,
    });
  } catch (error) {
    console.error("Profile update error:", error);

    return NextResponse.json(
      { success: false, error: "Unable to update your profile." },
      { status: 500 },
    );
  }
}
