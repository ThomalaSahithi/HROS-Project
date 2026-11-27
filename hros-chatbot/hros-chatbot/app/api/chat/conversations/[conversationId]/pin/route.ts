import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

type RouteContext = {
  params: Promise<{ conversationId: string }>;
};

type PinBody = {
  isPinned?: unknown;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { conversationId } = await context.params;

    if (!uuidPattern.test(conversationId)) {
      return NextResponse.json(
        { error: "Invalid conversation ID." },
        { status: 400 }
      );
    }

    let body: PinBody;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    if (typeof body.isPinned !== "boolean") {
      return NextResponse.json(
        { error: "isPinned must be true or false." },
        { status: 400 }
      );
    }

    const response = await hrosFetch(
      `/chat/conversations/${conversationId}/pin`,
      {
        method: "PATCH",
        body: JSON.stringify({ is_pinned: body.isPinned }),
      }
    );

    const data = await response.json().catch(() => ({
      error: "Invalid response from HROS API.",
    }));

    return NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Pin conversation API error:", error);
    return NextResponse.json(
      { error: "Unable to update conversation pin." },
      { status: 500 }
    );
  }
}
