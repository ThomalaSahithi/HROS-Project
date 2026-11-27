import "server-only";

import { cookies } from "next/headers";

const API_BASE =
  process.env.HROS_API_URL || "http://localhost:8000";

export async function hrosFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const cookieStore = await cookies();
  const token = cookieStore.get("hros_access_token")?.value;

  if (!token) {
    return Response.json(
      { success: false, error: "Authentication required." },
      { status: 401 },
    );
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);

  // Let fetch generate the multipart boundary for file uploads.
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const normalizedPath = path.startsWith("/")
    ? path
    : `/${path}`;

  return fetch(`${API_BASE}/api/v1${normalizedPath}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}