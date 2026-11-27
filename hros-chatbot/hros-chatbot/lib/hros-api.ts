import "server-only";

import { cookies, headers } from "next/headers";
import { handleMockApiRequest } from "./hros-mock-backend";
import { getHrosApiBase } from "./hros-backend-url";

export async function hrosFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const API_BASE = getHrosApiBase();
  const cookieStore = await cookies();
  const headerStore = await headers();
  const authHeader = headerStore.get("authorization");
  const bearerToken = authHeader?.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : undefined;

  const token =
    cookieStore.get("hros_access_token")?.value?.trim() ||
    headerStore.get("x-hros-token")?.trim() ||
    bearerToken;

  if (!token) {
    return Response.json(
      { success: false, error: "Authentication required." },
      { status: 401 },
    );
  }

  const normalizedPath = path.startsWith("/")
    ? path
    : `/${path}`;

  if (API_BASE && !token.startsWith("hros-mock.")) {
    const reqHeaders = new Headers(init.headers);
    reqHeaders.set("Authorization", `Bearer ${token}`);

    // Let fetch generate the multipart boundary for file uploads.
    if (
      init.body &&
      !(init.body instanceof FormData) &&
      !reqHeaders.has("Content-Type")
    ) {
      reqHeaders.set("Content-Type", "application/json");
    }

    try {
      return await fetch(`${API_BASE}/api/v1${normalizedPath}`, {
        ...init,
        headers: reqHeaders,
        cache: "no-store",
      });
    } catch {
      // Fall back to in-memory mock backend when external HROS API is unreachable.
    }
  }

  return handleMockApiRequest(normalizedPath, init, token);
}