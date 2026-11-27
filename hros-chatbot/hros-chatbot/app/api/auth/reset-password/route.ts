import { NextResponse } from "next/server";
import { getHrosApiBase } from "@/lib/hros-backend-url";
import { handleMockResetPassword } from "@/lib/hros-mock-backend";

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (
      typeof body.token !== "string" ||
      typeof body.password !== "string"
    ) {
      return NextResponse.json(
        { error: "A valid reset token and new password are required." },
        { status: 400 }
      );
    }

    if (body.password.length < 12 || body.password.length > 128) {
      return NextResponse.json(
        { error: "Your password must be between 12 and 128 characters." },
        { status: 400 }
      );
    }

    const apiUrl = getHrosApiBase();
    if (apiUrl) {
      try {
        const response = await fetch(
          `${apiUrl}/api/v1/auth/reset-password`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              token: body.token,
              password: body.password,
            }),
            cache: "no-store",
          }
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          return NextResponse.json(
            { error: result.detail || result.error || "Unable to reset your password. The link may have expired or already been used." },
            { status: response.status }
          );
        }

        return NextResponse.json(result);
      } catch {
        // Fall through to mock reset-password handler.
      }
    }

    const mockResult = await handleMockResetPassword(body.token, body.password);
    if (mockResult.status >= 400) {
      return NextResponse.json(
        { error: String(mockResult.data.detail || "Unable to reset your password.") },
        { status: mockResult.status }
      );
    }
    return NextResponse.json(mockResult.data, { status: mockResult.status });
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to the password service. Please try again." },
      { status: 500 }
    );
  }
}