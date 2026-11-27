import Link from "next/link";
import { Button } from "./ui/button";
import { LogoutButton } from "./logout-button";
import { cookies, headers } from "next/headers";
import { hrosFetch } from "@/lib/hros-api";

export async function AuthButton() {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const token =
    cookieStore.get("hros_access_token")?.value?.trim() ||
    headerStore.get("x-hros-token")?.trim();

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

  try {
    const response = await hrosFetch("/chat/me", {
      method: "GET",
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
