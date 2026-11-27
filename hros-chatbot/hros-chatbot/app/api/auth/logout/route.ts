import { NextRequest, NextResponse } from "next/server";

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

export async function POST(request: NextRequest) {
  const isHttps = isHttpsRequest(request);

  const response = NextResponse.json({ success: true });

  response.cookies.set("hros_access_token", "", {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
    partitioned: isHttps,
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });

  return response;
}
