import { NextRequest, NextResponse } from "next/server";
import { getHrosApiBase } from "@/lib/hros-backend-url";
import { handleMockForgotPassword } from "@/lib/hros-mock-backend";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = body.email;

    if (!email || typeof email !== "string") {
      return NextResponse.json(
        { error: "Please provide a valid email address." },
        { status: 400 }
      );
    }

    const apiBase = getHrosApiBase();
    if (apiBase) {
      try {
        const backendResponse = await fetch(
          `${apiBase}/api/v1/auth/forgot-password`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ email }),
            cache: "no-store",
          }
        );

        const result = await backendResponse.json();

        if (!backendResponse.ok) {
          return NextResponse.json(
            { error: result.detail || "Unable to process your request." },
            { status: backendResponse.status }
          );
        }

        return NextResponse.json(result);
      } catch {
        // Fall through to mock forgot-password handler.
      }
    }

    const mockResult = await handleMockForgotPassword(email);
    return NextResponse.json(mockResult.data, { status: mockResult.status });
  } catch (error) {
    console.error("Forgot password API error:", error);

    return NextResponse.json(
      { error: "Unable to connect to the HROS backend." },
      { status: 500 }
    );
  }
}
