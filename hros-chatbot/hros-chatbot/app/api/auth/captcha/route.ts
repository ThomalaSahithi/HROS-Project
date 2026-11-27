import { NextResponse } from "next/server";
import { generateCaptcha } from "@/lib/captcha";

export async function GET() {
  const apiBase = process.env.HROS_API_URL?.trim() || "";

  if (apiBase) {
    try {
      const resp = await fetch(`${apiBase}/api/v1/auth/captcha/refresh`, {
        cache: "no-store",
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.text && data?.token) {
          return NextResponse.json({
            text: String(data.text),
            token: String(data.token),
          });
        }
      }
    } catch {
      // Fall back to local signed captcha when Python backend is not running.
    }
  }

  const captcha = generateCaptcha();
  return NextResponse.json(captcha);
}
