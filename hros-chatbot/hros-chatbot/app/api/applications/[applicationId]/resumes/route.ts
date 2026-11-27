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

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { success: false, error: "Please select a resume file." },
        { status: 400 },
      );
    }

    const allowedTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];

    const extension = file.name.toLowerCase().split(".").pop();

    if (
      !["pdf", "docx"].includes(extension || "") ||
      (file.type && !allowedTypes.includes(file.type) &&
        file.type !== "application/octet-stream")
    ) {
      return NextResponse.json(
        { success: false, error: "Only PDF and DOCX files are accepted." },
        { status: 415 },
      );
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: "Resume must not exceed 10 MB." },
        { status: 413 },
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

    const result = await response.json().catch(() => ({}));

    return NextResponse.json(result, {
      status: response.status,
    });
  } catch (error) {
    console.error("Candidate resume upload error:", error);

    return NextResponse.json(
      { success: false, error: "Resume upload failed." },
      { status: 500 },
    );
  }
}
