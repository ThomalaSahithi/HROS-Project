import { NextRequest, NextResponse } from "next/server";
import { verifyCaptcha } from "@/lib/captcha";
import { getHrosApiBase, hasDirectPostgresConfig } from "@/lib/hros-backend-url";
import { handleMockAuthRegister } from "@/lib/hros-mock-backend";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      email,
      password,
      full_name,
      phone,
      role,
      department,
      captcha,
      captchaToken,
    } = body;

    if (
      !email ||
      !password ||
      !full_name ||
      !phone ||
      String(phone).trim().length < 7
    ) {
      return NextResponse.json(
        {
          error:
            "Email, password, full name and a valid phone number are required.",
        },
        { status: 400 }
      );
    }

    if (String(password).length < 12) {
      return NextResponse.json(
        { error: "Password must contain at least 12 characters." },
        { status: 400 }
      );
    }

    const normalizedRole =
      String(role || "").trim().toLowerCase() === "admin"
        ? "admin"
        : "candidate";

    if (captchaToken) {
      const captchaTok = String(captchaToken).trim();
      const captchaAns = String(captcha ?? "").trim();
      if (captchaTok.startsWith("local.") && !verifyCaptcha(captchaTok, captchaAns)) {
        return NextResponse.json(
          { error: "Invalid captcha. Please try again." },
          { status: 400 }
        );
      }
    }

    const apiBase = getHrosApiBase();
    if (apiBase) {
      try {
        if (captchaToken && !String(captchaToken).startsWith("local.")) {
          const capResp = await fetch(`${apiBase}/api/v1/auth/captcha/validate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              token: String(captchaToken),
              answer: String(captcha ?? "").trim(),
            }),
            cache: "no-store",
          });
          if (capResp.ok) {
            const capData = await capResp.json();
            if (!capData?.valid) {
              return NextResponse.json(
                { error: "Invalid captcha. Please try again." },
                { status: 400 }
              );
            }
          }
        }

        const backendResponse = await fetch(`${apiBase}/api/v1/auth/register`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email,
            password,
            full_name,
            phone: String(phone).trim(),
            role: normalizedRole,
            department: typeof department === "string" ? department.trim() : "",
          }),
          cache: "no-store",
        });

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
      } catch (backendErr) {
        console.error("HROS API register request failed:", backendErr);
        if (!hasDirectPostgresConfig()) {
          return NextResponse.json(
            {
              error: `Unable to reach the HROS backend at ${apiBase}. Make sure Docker Compose (api & db) is running.`,
            },
            { status: 503 }
          );
        }
      }
    }

    const mockResult = await handleMockAuthRegister({
      email: String(email),
      password: String(password),
      full_name: String(full_name),
      phone: String(phone).trim(),
      role: normalizedRole,
      department: typeof department === "string" ? department.trim() : "",
    });

    if (mockResult.status >= 400) {
      return NextResponse.json(
        {
          error: String(
            mockResult.data.detail || "Unable to create your account."
          ),
        },
        { status: mockResult.status }
      );
    }

    return NextResponse.json(mockResult.data, { status: mockResult.status });
  } catch (error) {
    console.error("Registration API error:", error);

    return NextResponse.json(
      { error: "Unable to connect to the HROS backend." },
      { status: 500 }
    );
  }
}