import { NextRequest, NextResponse } from "next/server";
import { verifyCaptcha } from "@/lib/captcha";
import { getHrosApiBase, hasDirectPostgresConfig } from "@/lib/hros-backend-url";
import { handleMockAuthLogin } from "@/lib/hros-mock-backend";

function isHttpsRequest(request: NextRequest): boolean {
  const proto = (request.headers.get("x-forwarded-proto") || "").toLowerCase();
  const ssl = (request.headers.get("x-forwarded-ssl") || "").toLowerCase();
  const origin = (request.headers.get("origin") || "").toLowerCase();
  const referer = (request.headers.get("referer") || "").toLowerCase();
  const host = (request.headers.get("host") || "").toLowerCase();
  return (
    proto.includes("https") ||
    ssl === "on" ||
    origin.startsWith("https://") ||
    referer.startsWith("https://") ||
    host.endsWith(".run.app") ||
    request.url.toLowerCase().startsWith("https://")
  );
}

function isHrRole(role: string): boolean {
  return ["admin", "hr_manager", "recruiter", "hr"].includes(
    role.trim().toLowerCase()
  );
}

export async function POST(request: NextRequest) {
  try {
    const { email, password, captcha, captchaToken, roleHint } =
      await request.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    const captchaAnswer = String(captcha ?? "").trim();
    const captchaTok = String(captchaToken ?? "").trim();

    if (!captchaAnswer || !captchaTok) {
      return NextResponse.json(
        { error: "Please enter the captcha shown above." },
        { status: 400 }
      );
    }

    const normalizedHint = String(roleHint || "candidate")
      .trim()
      .toLowerCase();

    let token: string | null = null;
    let resolvedRole: string = normalizedHint === "admin" ? "admin" : "candidate";
    let redirectTo = normalizedHint === "admin" ? "/recruiter" : "/candidate";

    const apiBase = getHrosApiBase();

    if (apiBase && !captchaTok.startsWith("local.")) {
      try {
        const form = new URLSearchParams();
        form.set("email", String(email).trim());
        form.set("password", String(password));
        form.set("captcha", captchaAnswer);
        form.set("captcha_token", captchaTok);
        form.set("role_hint", normalizedHint);

        const backendResponse = await fetch(`${apiBase}/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form.toString(),
          redirect: "manual",
          cache: "no-store",
        });

        const setCookies = backendResponse.headers.getSetCookie();
        const authCookie = setCookies.find((cookie) =>
          cookie.startsWith("hros_access_token=")
        );

        if (authCookie) {
          token = authCookie
            .split(";")[0]
            .substring("hros_access_token=".length);

          try {
            const meResp = await fetch(`${apiBase}/api/v1/chat/me`, {
              headers: { Authorization: `Bearer ${token}` },
              cache: "no-store",
            });
            if (meResp.ok) {
              const meData = await meResp.json();
              const actualRole = String(meData?.profile?.role || "").toLowerCase();
              if (actualRole) {
                if (normalizedHint === "admin" && !isHrRole(actualRole)) {
                  return NextResponse.json(
                    {
                      error:
                        "This account is registered as a Candidate. Switch to the Candidate tab or register an Admin account.",
                    },
                    { status: 403 }
                  );
                }
                if (normalizedHint === "candidate" && isHrRole(actualRole)) {
                  return NextResponse.json(
                    {
                      error:
                        "This account is registered as an Admin / HR user. Please switch to the Admin tab to sign in.",
                    },
                    { status: 403 }
                  );
                }
                resolvedRole = actualRole;
                redirectTo = isHrRole(actualRole) ? "/recruiter" : "/candidate";
              }
            }
          } catch {
            // Keep default redirect if profile lookup fails.
          }
        } else if (
          backendResponse.status === 401 ||
          backendResponse.status === 400
        ) {
          return NextResponse.json(
            { error: "Email or password is incorrect." },
            { status: 401 }
          );
        } else if (backendResponse.status === 200) {
          const html = await backendResponse.text().catch(() => "");
          if (html.toLowerCase().includes("invalid captcha")) {
            return NextResponse.json(
              { error: "Invalid captcha. Please try again." },
              { status: 400 }
            );
          }
          if (html.toLowerCase().includes("switch to the")) {
            return NextResponse.json(
              {
                error:
                  normalizedHint === "admin"
                    ? "This account is a Candidate account. Switch to the Candidate tab or register as Admin."
                    : "This account is an Admin / HR account. Switch to the Admin tab to log in.",
              },
              { status: 403 }
            );
          }
          return NextResponse.json(
            { error: "Email or password is incorrect." },
            { status: 401 }
          );
        }
      } catch (backendErr) {
        console.error("HROS API login request failed:", backendErr);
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

    if (!token) {
      if (!hasDirectPostgresConfig()) {
        return NextResponse.json(
          {
            error: `Captcha session expired or backend at ${apiBase || "http://127.0.0.1:8000"} is unreachable. Please click Refresh on Captcha and try again.`,
          },
          { status: 400 }
        );
      }
      if (!verifyCaptcha(captchaTok, captchaAnswer)) {
        return NextResponse.json(
          { error: "Invalid captcha. Please try again." },
          { status: 400 }
        );
      }

      const mockResult = await handleMockAuthLogin(
        String(email),
        String(password),
        normalizedHint
      );
      if (!mockResult.ok || !mockResult.token) {
        return NextResponse.json(
          { error: mockResult.error || "Email or password is incorrect." },
          { status: 401 }
        );
      }
      token = mockResult.token;
      resolvedRole = mockResult.role || resolvedRole;
      redirectTo = mockResult.redirectTo || redirectTo;
    }

    const isHttps = isHttpsRequest(request);
    const response = NextResponse.json({
      success: true,
      role: resolvedRole,
      redirectTo,
      sessionToken: token,
    });

    response.cookies.set("hros_access_token", token, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? "none" : "lax",
      partitioned: isHttps,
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