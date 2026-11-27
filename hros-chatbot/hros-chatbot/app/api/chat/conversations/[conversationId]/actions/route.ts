import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

type RouteContext = {
  params: Promise<{ conversationId: string }>;
};

type ActionBody = {
  title?: unknown;
  archived?: unknown;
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

    let body: ActionBody;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    if (body.title !== undefined) {
      if (
        typeof body.title !== "string" ||
        !body.title.trim() ||
        body.title.trim().length > 100
      ) {
        return NextResponse.json(
          { error: "Conversation title must contain 1 to 100 characters." },
          { status: 400 }
        );
      }
    }

    if (
      body.archived !== undefined &&
      typeof body.archived !== "boolean"
    ) {
      return NextResponse.json(
        { error: "Archived must be true or false." },
        { status: 400 }
      );
    }

    if (body.title === undefined && body.archived === undefined) {
      return NextResponse.json(
        { error: "No supported conversation action was provided." },
        { status: 400 }
      );
    }

    const response = await hrosFetch(
      `/chat/conversations/${conversationId}/actions`,
      {
        method: "PATCH",
        body: JSON.stringify({
          ...(body.title !== undefined
            ? { title: body.title.trim() }
            : {}),
          ...(body.archived !== undefined
            ? { archived: body.archived }
            : {}),
        }),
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
    console.error("Conversation actions API error:", error);
    return NextResponse.json(
      { error: "Unable to update this conversation." },
      { status: 500 }
    );
  }
}
