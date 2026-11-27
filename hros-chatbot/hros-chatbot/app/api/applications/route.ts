import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (
      typeof body.jobId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.jobId)
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid job ID." },
        { status: 400 }
      );
    }

    const backendResponse = await hrosFetch("/applications", {
      method: "POST",
      body: JSON.stringify({ jobId: body.jobId }),
    });

    const result = await backendResponse.json().catch(() => ({}));

    if (!backendResponse.ok) {
      return NextResponse.json(
        {
          success: false,
          error:
            result.detail ||
            result.error ||
            "Unable to submit your application. Please try again.",
        },
        { status: backendResponse.status }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          result.message ||
          "Your application has been submitted successfully!",
        application: result.application,
      },
      { status: backendResponse.status }
    );
  } catch (error) {
    console.error("Application submission error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "An unexpected error occurred. Please try again.",
      },
      { status: 500 }
    );
  }
}
