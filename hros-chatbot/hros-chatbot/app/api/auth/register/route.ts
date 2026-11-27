import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password, full_name, phone } = body;

    if (!email || !password || !full_name || !phone || String(phone).trim().length < 7) {
      return NextResponse.json(
        { error: "Email, password, full name and a valid phone number are required." },
        { status: 400 }
      );
    }

    const backendResponse = await fetch(
      `${process.env.HROS_API_URL || "http://localhost:8000"}/api/v1/auth/register`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email,
          password,
          full_name,
          phone: String(phone).trim(),
        }),
        cache: "no-store",
      }
    );

    const result = await backendResponse.json();

    if (!backendResponse.ok) {
      return NextResponse.json(
        {
          error:
            typeof result.detail === "string"
              ? result.detail
              : "Unable to create your account.",
        },
        { status: backendResponse.status }
      );
    }

    return NextResponse.json(result, { status: backendResponse.status });
  } catch (error) {
    console.error("Registration API error:", error);

    return NextResponse.json(
      { error: "Unable to connect to the HROS backend." },
      { status: 500 }
    );
  }
}