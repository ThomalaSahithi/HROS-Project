import { NextRequest, NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

type RouteContext = {
  params: Promise<{ applicationId: string }>;
};

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { applicationId } = await context.params;

    if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
      return NextResponse.json(
        { success: false, error: "Invalid application ID." },
        { status: 400 },
      );
    }

    const incoming = await request.formData();
    const file = incoming.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Please select a resume file." },
        { status: 400 },
      );
    }

    const outgoing = new FormData();
    outgoing.append("file", file, file.name);

    const response = await hrosFetch(
      `/applications/${applicationId}/resumes`,
      {
        method: "POST",
        body: outgoing,
      },
    );

    const result = await response.json();

    return NextResponse.json(result, {
      status: response.status,
    });
  } catch {
    return NextResponse.json(
      { success: false, error: "Resume upload failed." },
      { status: 500 },
    );
  }
}