import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

type RouteContext = {
  params: Promise<{ conversationId: string }>;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { conversationId } = await params;

    if (!uuidPattern.test(conversationId)) {
      return NextResponse.json(
        { error: "Invalid conversation ID." },
        { status: 400 }
      );
    }

    const response = await hrosFetch(
      `/chat/conversations/${conversationId}`
    );

    const data = await response.json().catch(() => ({
      error: "Invalid response from HROS API.",
    }));

    return NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Conversation detail error:", error);
    return NextResponse.json(
      { error: "Unable to retrieve conversation." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { conversationId } = await params;

    if (!uuidPattern.test(conversationId)) {
      return NextResponse.json(
        { error: "Invalid conversation ID." },
        { status: 400 }
      );
    }

    const response = await hrosFetch(
      `/chat/conversations/${conversationId}`,
      { method: "DELETE" }
    );

    const data = await response.json().catch(() => ({
      error: "Invalid response from HROS API.",
    }));

    return NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Conversation deletion error:", error);
    return NextResponse.json(
      { error: "Unable to delete conversation." },
      { status: 500 }
    );
  }
}
