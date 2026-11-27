import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

type ChatRequest = {
  message?: unknown;
  conversationId?: unknown;
  retryLastMessage?: unknown;
  regenerate?: unknown;
};

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    { status },
  );
}

export async function POST(request: Request) {
  let body: ChatRequest;

  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON request body.", 400);
  }

  const message =
    typeof body.message === "string" ? body.message.trim() : "";

  const conversationId =
    typeof body.conversationId === "string"
      ? body.conversationId.trim()
      : "";

  if (!message) {
    return errorResponse("Please enter a message.", 400);
  }

  if (message.length > 12000) {
    return errorResponse("Message is too long.", 400);
  }

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (conversationId && !uuidPattern.test(conversationId)) {
    return errorResponse("Invalid conversation ID.", 400);
  }

  const regenerate = body.regenerate === true;

  try {
    const apiResponse = regenerate
      ? conversationId
        ? await hrosFetch(
            `/chat/conversations/${conversationId}/regenerate`,
            { method: "POST" },
          )
        : null
      : await hrosFetch("/chat", {
          method: "POST",
          body: JSON.stringify({
            message,
            conversation_id: conversationId || null,
          }),
        });

    if (!apiResponse) {
      return errorResponse(
        "Open a conversation before regenerating a response.",
        400,
      );
    }

    const responseText = await apiResponse.text();

    let result: Record<string, unknown> = {};

    if (responseText) {
      try {
        result = JSON.parse(responseText);
      } catch {
        return errorResponse(
          "The chatbot service returned an invalid response.",
          502,
        );
      }
    }

    if (!apiResponse.ok) {
      const detail =
        typeof result.detail === "string"
          ? result.detail
          : typeof result.error === "string"
            ? result.error
            : "Unable to get chatbot response.";

      return errorResponse(detail, apiResponse.status);
    }

    if (typeof result.reply !== "string") {
      return errorResponse(
        "The chatbot service did not return a reply.",
        502,
      );
    }

    return NextResponse.json({
      success: true,
      conversationId: result.conversation_id ?? conversationId,
      messageId: result.message_id ?? null,
      reply: result.reply,
      intent: result.intent ?? "general",
      suggestions: Array.isArray(result.suggestions)
        ? result.suggestions
        : [],
      provider: result.provider ?? "unknown",
      latency_ms: result.latency_ms ?? null,
    });
  } catch (error) {
    console.error("HROS chat API error:", error);

    return errorResponse(
      "Unable to connect to the chatbot service. Please try again.",
      502,
    );
  }
}
