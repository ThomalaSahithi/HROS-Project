import { NextResponse, type NextRequest } from "next/server";

function isHttpsRequest(request: NextRequest): boolean {
  const proto = (request.headers.get("x-forwarded-proto") || "").toLowerCase();
  const origin = (request.headers.get("origin") || "").toLowerCase();
  const referer = (request.headers.get("referer") || "").toLowerCase();
  const host = (request.headers.get("host") || "").toLowerCase();
  return (
    proto.includes("https") ||
    origin.startsWith("https://") ||
    referer.startsWith("https://") ||
    host.endsWith(".run.app") ||
    request.nextUrl.protocol === "https:"
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isPublicPage =
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/") ||
    pathname === "/register" ||
    pathname === "/forgot-password";

  const cookieToken = request.cookies.get("hros_access_token")?.value?.trim();
  const headerToken = request.headers.get("x-hros-token")?.trim();
  const queryToken = request.nextUrl.searchParams.get("__hros")?.trim();
  const token = cookieToken || headerToken || queryToken || "";

  if (isPublicPage) {
    if (token && !request.headers.get("x-hros-token")) {
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set("x-hros-token", token);
      return NextResponse.next({ request: { headers: requestHeaders } });
    }
    return NextResponse.next();
  }

  if (!token) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/auth/login";
    loginUrl.search = pathname.startsWith("/recruiter")
      ? "?role=admin"
      : pathname.startsWith("/candidate")
        ? "?role=candidate"
        : "";
    return NextResponse.redirect(loginUrl);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-hros-token", token);
  const response = NextResponse.next({ request: { headers: requestHeaders } });

  if (!cookieToken && token) {
    const isHttps = isHttpsRequest(request);
    response.cookies.set("hros_access_token", token, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? "none" : "lax",
      partitioned: isHttps,
      path: "/",
      maxAge: 28800,
    });
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|docx)$).*)",
  ],
};
