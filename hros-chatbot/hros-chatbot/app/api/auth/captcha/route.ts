import { NextResponse } from "next/server";
import { getInitialCaptcha } from "@/lib/hros-backend-url";

export async function GET() {
  const captcha = await getInitialCaptcha();
  return NextResponse.json(captcha);
}
