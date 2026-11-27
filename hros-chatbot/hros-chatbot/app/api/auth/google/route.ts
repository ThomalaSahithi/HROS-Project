import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase-admin";
import { getOrCreateFirebaseUser } from "../../../../../../src/db/users.ts";
import { createMockToken } from "@/lib/hros-mock-backend";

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
  return ["admin", "hr_manager", "recruiter", "hr"].includes(role.trim().toLowerCase());
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      idToken?: string;
      roleHint?: string;
      department?: string;
    };

    const idToken = typeof body.idToken === "string" ? body.idToken.trim() : "";
    if (!idToken) {
      return NextResponse.json(
        { error: "Missing authentication token." },
        { status: 400 }
      );
    }

    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch (error) {
      console.error("Firebase ID token verification failed:", error);
      return NextResponse.json(
        { error: "Unauthorized: Invalid authentication token." },
        { status: 401 }
      );
    }

    if (!decoded.email) {
      return NextResponse.json(
        { error: "Google account does not provide an email address." },
        { status: 400 }
      );
    }

    const normalizedHint = String(body.roleHint || "candidate")
      .trim()
      .toLowerCase();

    const dbUser = await getOrCreateFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      fullName: decoded.name || decoded.email.split("@")[0],
      role: normalizedHint === "admin" ? "admin" : "candidate",
      department: typeof body.department === "string" ? body.department : undefined,
    });

    const userRole = (dbUser.role as "candidate" | "hr_manager" | "recruiter" | "admin") || "candidate";
    if (normalizedHint === "admin" && !isHrRole(userRole)) {
      return NextResponse.json(
        {
          error:
            "This Google account is registered as a Candidate. Switch to the Candidate tab to sign in.",
        },
        { status: 403 }
      );
    }
    if (normalizedHint === "candidate" && isHrRole(userRole)) {
      return NextResponse.json(
        {
          error:
            "This Google account is registered as an Admin / HR user. Switch to the Admin / HR tab to sign in.",
        },
        { status: 403 }
      );
    }

    const token = createMockToken({
      id: dbUser.id,
      email: dbUser.email,
      password: "",
      fullName: dbUser.fullName,
      phone: dbUser.phone,
      role: userRole,
      department: dbUser.department ?? undefined,
      jobTitle: dbUser.jobTitle ?? undefined,
      createdAt:
        dbUser.createdAt instanceof Date
          ? dbUser.createdAt.toISOString()
          : String(dbUser.createdAt),
    });

    const redirectTo = isHrRole(userRole) ? "/recruiter" : "/candidate";
    const isHttps = isHttpsRequest(request);
    const response = NextResponse.json({
      success: true,
      role: userRole,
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
    console.error("Google sign-in route error:", error);
    return NextResponse.json(
      { error: "Unable to complete Google sign-in. Please try again." },
      { status: 500 }
    );
  }
}
