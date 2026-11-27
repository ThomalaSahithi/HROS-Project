import Link from "next/link";
import { Button } from "./ui/button";
import { LogoutButton } from "./logout-button";
import { cookies } from "next/headers";

export async function AuthButton() {
  const cookieStore = await cookies();
  const token = cookieStore.get("hros_access_token")?.value;

  if (!token) {
    return (
      <div className="flex gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href="/auth/login">Sign in</Link>
        </Button>
        <Button asChild size="sm" variant="default">
          <Link href="/auth/sign-up">Sign up</Link>
        </Button>
      </div>
    );
  }

  const apiBase = process.env.HROS_API_URL || "http://localhost:8000";

  try {
    const response = await fetch(`${apiBase}/api/v1/chat/me`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return (
        <div className="flex gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/auth/login">Sign in</Link>
          </Button>
        </div>
      );
    }

    const result = await response.json();
    const profile = result.profile;

    if (!result.success || !profile) {
      return null;
    }

    return (
      <div className="flex items-center gap-4">
        Hey, {profile.fullName || "HROS User"}!
        <LogoutButton />
      </div>
    );
  } catch {
    return null;
  }
}
