import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

export async function GET() {
  try {
    const response = await hrosFetch("/notifications", { method: "GET" });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      return NextResponse.json(
        { success: false, error: result?.detail ?? result?.error ?? "Unable to load notifications." },
        { status: response.status }
      );
    }
    const list = Array.isArray(result?.notifications) ? result.notifications : [];
    const unreadCount =
      typeof result?.unreadCount === "number"
        ? result.unreadCount
        : list.filter((item: { is_read?: boolean }) => !item.is_read).length;

    return NextResponse.json(
      { success: true, notifications: list, unreadCount },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch {
    return NextResponse.json({ success: false, error: "HROS API unavailable." }, { status: 502 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      notificationId?: string;
      markAllRead?: boolean;
    };

    if (body.markAllRead) {
      const response = await hrosFetch("/notifications/read-all", { method: "POST" });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        return NextResponse.json(
          { success: false, error: result?.detail ?? "Unable to mark all as read." },
          { status: response.status }
        );
      }
      return NextResponse.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } });
    }

    if (!body.notificationId) {
      return NextResponse.json({ success: false, error: "notificationId is required." }, { status: 400 });
    }

    const response = await hrosFetch(
      `/notifications/${encodeURIComponent(body.notificationId)}/read`,
      { method: "PATCH" }
    );
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      return NextResponse.json(
        { success: false, error: result?.detail ?? "Unable to mark notification as read." },
        { status: response.status }
      );
    }
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request or HROS API unavailable." }, { status: 400 });
  }
}
