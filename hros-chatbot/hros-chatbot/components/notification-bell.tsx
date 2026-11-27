"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CalendarDays, ClipboardList, FileSearch, LifeBuoy, CheckCheck } from "lucide-react";

type AppNotification = {
  id: string;
  notification_type: string;
  title: string;
  body?: string | null;
  message?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  support_request_id?: string | null;
  is_read: boolean;
  created_at: string;
};

type Props = {
  role: "candidate" | "hr";
};

function formatNotificationDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Just now";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function getTargetHref(role: "candidate" | "hr", item: AppNotification): string {
  const entity = (item.entity_type || "").toLowerCase();
  const type = (item.notification_type || "").toLowerCase();

  if (role === "candidate") {
    if (entity === "interview" || type.includes("interview") || type.includes("slot")) {
      return "/candidate?view=interviews";
    }
    if (entity === "screening" || type.includes("screening")) {
      return "/candidate?view=screenings";
    }
    if (entity === "support" || type.includes("support")) {
      return "/candidate?view=support";
    }
    return "/candidate?view=applications";
  }

  if (entity === "support" || type.includes("support") || item.support_request_id) {
    const reqId = item.support_request_id || item.entity_id;
    return reqId
      ? `/recruiter/support?requestId=${encodeURIComponent(reqId)}`
      : "/recruiter/support";
  }
  if (entity === "interview" || type.includes("interview") || type.includes("slot")) {
    return "/recruiter/interviews";
  }
  return "/recruiter/applications";
}

function renderIcon(item: AppNotification) {
  const key = `${item.entity_type || ""} ${item.notification_type || ""}`.toLowerCase();
  if (key.includes("interview") || key.includes("slot")) {
    return <CalendarDays size={15} className="text-indigo-600" aria-hidden="true" />;
  }
  if (key.includes("screening")) {
    return <FileSearch size={15} className="text-violet-600" aria-hidden="true" />;
  }
  if (key.includes("support")) {
    return <LifeBuoy size={15} className="text-amber-600" aria-hidden="true" />;
  }
  return <ClipboardList size={15} className="text-blue-600" aria-hidden="true" />;
}

export default function NotificationBell({ role }: Props) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(
    async (showLoader = false) => {
      if (showLoader) setLoading(true);
      setError("");

      try {
        const requests: Promise<Response>[] = [
          fetch("/api/notifications", { method: "GET", cache: "no-store" }),
        ];
        if (role === "hr") {
          requests.push(
            fetch("/api/support/notifications", { method: "GET", cache: "no-store" })
          );
        }

        const responses = await Promise.all(requests);
        const primary = await responses[0].json().catch(() => ({}));
        const list: AppNotification[] = Array.isArray(primary.notifications)
          ? primary.notifications
          : [];

        if (role === "hr" && responses[1] && responses[1].ok) {
          const supportData = await responses[1].json().catch(() => ({}));
          const supportList: AppNotification[] = Array.isArray(supportData.notifications)
            ? supportData.notifications.map((s: AppNotification) => ({
                ...s,
                entity_type: "support",
                entity_id: s.support_request_id || s.id,
                body: s.message || s.body,
              }))
            : [];
          const seen = new Set(list.map((item) => `${item.id}|${item.title}|${item.created_at.slice(0, 16)}`));
          for (const s of supportList) {
            const key = `${s.id}|${s.title}|${s.created_at.slice(0, 16)}`;
            const dupTitle = list.some(
              (item) => item.title === s.title && item.entity_type === "support"
            );
            if (!seen.has(key) && !dupTitle) {
              list.push(s);
            }
          }
        }

        list.sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );

        setNotifications(list);
        setUnreadCount(list.filter((item) => !item.is_read).length);
      } catch {
        setError("Unable to load notifications right now.");
      } finally {
        if (showLoader) setLoading(false);
      }
    },
    [role]
  );

  useEffect(() => {
    void loadNotifications(false);

    const intervalId = window.setInterval(() => {
      void loadNotifications(false);
    }, 30_000);

    const handleFocus = () => {
      void loadNotifications(false);
    };

    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [loadNotifications]);

  async function markRead(item: AppNotification) {
    if (item.is_read) return;
    setUpdatingId(item.id);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: item.id }),
      });
      if (role === "hr" && item.support_request_id) {
        await fetch("/api/support/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notificationId: item.id }),
        }).catch(() => {});
      }
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleNotificationClick(item: AppNotification) {
    await markRead(item);
    setIsOpen(false);
    router.push(getTargetHref(role, item));
  }

  async function markAllRead() {
    if (unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAllRead: true }),
      });
      if (role === "hr") {
        await fetch("/api/support/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ markAllRead: true }),
        }).catch(() => {});
      }
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="relative z-40">
      <button
        type="button"
        onClick={() => {
          const next = !isOpen;
          setIsOpen(next);
          if (next) void loadNotifications(true);
        }}
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={isOpen}
        className="relative inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-slate-800 shadow-sm transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        <Bell size={18} className="text-slate-700" aria-hidden="true" />
        <span className="hidden text-sm font-semibold sm:inline">Notifications</span>
        {unreadCount > 0 && (
          <span className="flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <button
            type="button"
            aria-label="Close notifications"
            className="fixed inset-0 z-40 cursor-default bg-transparent"
            onClick={() => setIsOpen(false)}
          />

          <section
            aria-label="Notifications"
            className="absolute right-0 top-13 z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {role === "candidate" ? "Candidate Notifications" : "HR Notifications"}
                </h2>
                <p className="text-xs text-slate-500">{unreadCount} unread</p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void loadNotifications(true)}
                  disabled={loading}
                  className="text-xs font-semibold text-blue-700 hover:underline disabled:opacity-50"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  disabled={unreadCount === 0 || markingAll}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  <CheckCheck size={13} aria-hidden="true" />
                  {markingAll ? "Saving..." : "Mark all read"}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">
                {error}
              </p>
            )}

            <div className="max-h-[24rem] overflow-y-auto">
              {loading && notifications.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-slate-500">
                  Loading notifications...
                </p>
              ) : notifications.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-slate-500">
                  You&apos;re all caught up. {role === "candidate"
                    ? "Interview schedules, slot proposals, status updates, and HR support replies will appear here."
                    : "New applications, confirmed interviews, screening submissions, and support requests will appear here."}
                </p>
              ) : (
                notifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleNotificationClick(item)}
                    disabled={updatingId === item.id}
                    className={`block w-full border-b border-slate-100 px-4 py-3.5 text-left transition hover:bg-slate-50 disabled:opacity-60 ${
                      item.is_read ? "bg-white" : "bg-blue-50/60"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                        {renderIcon(item)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-900">
                          {item.title}
                        </span>
                        {(item.body || item.message) && (
                          <span className="mt-0.5 block text-xs leading-5 text-slate-600">
                            {item.body || item.message}
                          </span>
                        )}
                        <span className="mt-1.5 block text-[11px] text-slate-400">
                          {formatNotificationDate(item.created_at)}
                        </span>
                      </span>
                      {!item.is_read && (
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  router.push(role === "candidate" ? "/candidate?view=interviews" : "/recruiter/interviews");
                }}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                View Interviews →
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  router.push(role === "candidate" ? "/candidate?view=support" : "/recruiter/support");
                }}
                className="text-xs font-semibold text-slate-600 hover:underline"
              >
                HR Support
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
