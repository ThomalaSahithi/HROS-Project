import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const archived = url.searchParams.get("archived") === "true";

    const response = await hrosFetch(
      `/chat/conversations?archived=${archived}`
    );

    const data = await response.json().catch(() => ({
      error: "Invalid response from HROS API.",
    }));

    return NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Conversation retrieval error:", error);
    return NextResponse.json(
      { error: "Unable to retrieve chat history." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    let body: { title?: unknown };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    let title =
      typeof body.title === "string" ? body.title.trim() : "New Conversation";

    if (!title) title = "New Conversation";

    if (title.length > 100) {
      return NextResponse.json(
        { error: "Conversation title cannot exceed 100 characters." },
        { status: 400 }
      );
    }

    const response = await hrosFetch("/chat/conversations", {
      method: "POST",
      body: JSON.stringify({ title }),
    });

    const data = await response.json().catch(() => ({
      error: "Invalid response from HROS API.",
    }));

    return NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Create conversation error:", error);
    return NextResponse.json(
      { error: "Unable to create conversation." },
      { status: 500 }
    );
  }
}
