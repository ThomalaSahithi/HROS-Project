import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    const form = new URLSearchParams();
    form.set("email", email);
    form.set("password", password);

    const backendResponse = await fetch(
      `${process.env.HROS_API_URL || "http://localhost:8000"}/login`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
        redirect: "manual",
        cache: "no-store",
      }
    );

    const setCookies = backendResponse.headers.getSetCookie();
    const authCookie = setCookies.find((cookie) =>
      cookie.startsWith("hros_access_token=")
    );

    if (!authCookie) {
      return NextResponse.json(
        { error: "Email or password is incorrect." },
        { status: 401 }
      );
    }

    const token = authCookie
      .split(";")[0]
      .substring("hros_access_token=".length);

    const response = NextResponse.json({ success: true });

    response.cookies.set("hros_access_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 28800,
    });

    return response;
  } catch (error) {
    console.error("Login API error:", error);

    return NextResponse.json(
      { error: "Unable to connect to the HROS backend." },
      { status: 500 }
    );
  }
}