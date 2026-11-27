import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

type RouteContext = {
  params: Promise<{ resumeId: string }>;
};

export async function POST(
  _request: NextRequest,
  context: RouteContext,
) {
  try {
    const { resumeId } = await context.params;

    if (!/^[0-9a-f-]{36}$/i.test(resumeId)) {
      return NextResponse.json(
        { success: false, error: "Invalid resume ID." },
        { status: 400 },
      );
    }

    const response = await hrosFetch(
      `/resumes/${resumeId}/complete-upload`,
      { method: "POST" },
    );

    const result = await response.json();

    return NextResponse.json(result, {
      status: response.status,
    });
  } catch {
    return NextResponse.json(
      { success: false, error: "Could not start resume processing." },
      { status: 500 },
    );
  }
}