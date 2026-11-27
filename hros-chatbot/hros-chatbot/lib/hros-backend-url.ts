import { generateCaptcha } from "@/lib/captcha";

/**
 * Resolves the upstream Python/FastAPI HROS backend base URL.
 * - Uses HROS_API_URL when explicitly configured.
 * - In AI Studio Cloud (where SQL_HOST/SQL_PASSWORD are injected for Cloud SQL),
 *   returns "" so Next.js uses the direct Drizzle/PostgreSQL backend.
 * - On local machines without Cloud SQL env vars, defaults to the local Docker
 *   FastAPI backend at http://127.0.0.1:8000.
 */
export function getHrosApiBase(): string {
  const explicit = process.env.HROS_API_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, "");
  }
  if (!process.env.SQL_HOST && !process.env.SQL_PASSWORD) {
    return "http://127.0.0.1:8000";
  }
  return "";
}

export function hasDirectPostgresConfig(): boolean {
  return Boolean(process.env.SQL_HOST && process.env.SQL_PASSWORD);
}

export async function getInitialCaptcha(): Promise<{ text: string; token: string }> {
  const apiBase = getHrosApiBase();
  if (apiBase) {
    try {
      const resp = await fetch(`${apiBase}/api/v1/auth/captcha/refresh`, {
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.text && data?.token) {
          return { text: String(data.text), token: String(data.token) };
        }
      }
    } catch {
      // Fall back to local signed captcha when Python backend is unreachable.
    }
  }
  return generateCaptcha();
}
