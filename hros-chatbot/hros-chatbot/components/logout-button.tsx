"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { clearFallbackSessionToken } from "@/components/session-bridge";

export function LogoutButton() {
  const [isLoading, setIsLoading] = useState(false);

  const logout = async () => {
    setIsLoading(true);
    clearFallbackSessionToken();

    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch (error) {
      console.error("HROS logout error:", error);
    } finally {
      window.location.assign("/auth/login");
    }
  };

  return (
    <Button onClick={logout} disabled={isLoading}>
      {isLoading ? "Logging out..." : "Logout"}
    </Button>
  );
}
