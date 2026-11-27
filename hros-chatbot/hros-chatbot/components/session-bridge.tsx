"use client";

import { useEffect } from "react";

const STORAGE_KEY = "hros_session_token";
const WINDOW_NAME_PREFIX = "hros_tok:";

export function saveFallbackSessionToken(token: string): void {
  if (!token) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, token);
  } catch {
    // Ignore storage quota / security errors in restricted iframes.
  }
  try {
    window.name = `${WINDOW_NAME_PREFIX}${token}`;
  } catch {
    // Ignore window.name write restrictions.
  }
}

export function getFallbackSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("__hros");
    if (fromUrl && fromUrl.trim()) {
      saveFallbackSessionToken(fromUrl.trim());
      return fromUrl.trim();
    }
  } catch {
    // Ignore URL parsing issues.
  }
  try {
    const fromStorage = window.sessionStorage.getItem(STORAGE_KEY);
    if (fromStorage && fromStorage.trim()) return fromStorage.trim();
  } catch {
    // Ignore storage restrictions.
  }
  try {
    if (typeof window.name === "string" && window.name.startsWith(WINDOW_NAME_PREFIX)) {
      const tok = window.name.slice(WINDOW_NAME_PREFIX.length).trim();
      if (tok) return tok;
    }
  } catch {
    // Ignore window.name restrictions.
  }
  return null;
}

export function clearFallbackSessionToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
  try {
    if (typeof window.name === "string" && window.name.startsWith(WINDOW_NAME_PREFIX)) {
      window.name = "";
    }
  } catch {
    // Ignore window.name errors.
  }
}

function installFetchInterceptor(): void {
  if (typeof window === "undefined") return;
  const win = window as Window & { __hrosFetchPatched?: boolean };
  if (win.__hrosFetchPatched) return;
  win.__hrosFetchPatched = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const activeToken = getFallbackSessionToken();
    if (!activeToken) {
      return originalFetch(input, init);
    }

    let isSameOrigin = false;
    try {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const resolved = new URL(rawUrl, window.location.origin);
      isSameOrigin = resolved.origin === window.location.origin;
    } catch {
      isSameOrigin = false;
    }

    if (!isSameOrigin) {
      return originalFetch(input, init);
    }

    const nextHeaders = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    if (!nextHeaders.has("x-hros-token")) {
      nextHeaders.set("x-hros-token", activeToken);
    }

    return originalFetch(input, {
      ...init,
      headers: nextHeaders,
    });
  };
}

if (typeof window !== "undefined") {
  installFetchInterceptor();
}

export default function SessionBridge() {
  useEffect(() => {
    installFetchInterceptor();
    const tokenFromUrl = new URLSearchParams(window.location.search).get("__hros");
    if (tokenFromUrl && tokenFromUrl.trim()) {
      saveFallbackSessionToken(tokenFromUrl.trim());
    }
  }, []);

  return null;
}
