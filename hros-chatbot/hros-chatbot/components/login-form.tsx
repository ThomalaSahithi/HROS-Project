"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, RefreshCw, X } from "lucide-react";
import { signInWithPopup } from "firebase/auth";
import { auth, googleAuthProvider } from "@/lib/firebase";
import {
  clearFallbackSessionToken,
  saveFallbackSessionToken,
} from "@/components/session-bridge";
import { cn } from "@/lib/utils";

type LoginFormProps = React.ComponentPropsWithoutRef<"div"> & {
  initialCaptchaText?: string;
  initialCaptchaToken?: string;
};

export function LoginForm({
  className,
  initialCaptchaText = "",
  initialCaptchaToken = "",
  ...props
}: LoginFormProps) {
  const searchParams = useSearchParams();
  const paramRole = searchParams.get("role") || searchParams.get("tab");
  const initialTab = paramRole === "admin" ? "admin" : "candidate";

  const [roleTab, setRoleTab] = useState<"candidate" | "admin">(initialTab);
  const lastParamRoleRef = useRef<string | null>(paramRole);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [captchaInput, setCaptchaInput] = useState("");
  const [captchaText, setCaptchaText] = useState(initialCaptchaText);
  const [captchaToken, setCaptchaToken] = useState(initialCaptchaToken);
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const registered = searchParams.get("registered") === "1";
  const registeredRole = searchParams.get("role");

  useEffect(() => {
    if (paramRole !== lastParamRoleRef.current) {
      lastParamRoleRef.current = paramRole;
      if (paramRole === "admin" || paramRole === "candidate") {
        setRoleTab(paramRole);
      }
    }
  }, [paramRole]);

  const refreshCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    try {
      const resp = await fetch("/api/auth/captcha", { cache: "no-store" });
      const data = await resp.json();
      if (resp.ok && data?.text && data?.token) {
        setCaptchaText(String(data.text));
        setCaptchaToken(String(data.token));
        setCaptchaInput("");
      }
    } catch {
      // Ignore transient network errors during captcha refresh.
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialCaptchaText || !initialCaptchaToken) {
      void refreshCaptcha();
    }
  }, [initialCaptchaText, initialCaptchaToken, refreshCaptcha]);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          captcha: captchaInput.trim(),
          captchaToken,
          roleHint: roleTab,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        void refreshCaptcha();
        throw new Error(result.error || "Login failed.");
      }

      const target =
        typeof result.redirectTo === "string" && result.redirectTo
          ? result.redirectTo
          : roleTab === "admin"
            ? "/recruiter"
            : "/candidate";

      clearFallbackSessionToken();

      const verifyResp = await fetch("/api/chat/me", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      if (verifyResp.ok) {
        window.location.assign(target);
        return;
      }

      if (typeof result.sessionToken === "string" && result.sessionToken) {
        saveFallbackSessionToken(result.sessionToken);
        const sep = target.includes("?") ? "&" : "?";
        window.location.assign(
          `${target}${sep}__hros=${encodeURIComponent(result.sessionToken)}`
        );
        return;
      }

      throw new Error(
        "Your browser blocked the login cookie in this embedded preview. Please allow cookies for this site or open the app URL in a new browser tab."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred.");
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();
      const response = await fetch("/api/auth/google", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken,
          roleHint: roleTab,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || "Google sign-in failed.");
      }

      const target =
        typeof result.redirectTo === "string" && result.redirectTo
          ? result.redirectTo
          : roleTab === "admin"
            ? "/recruiter"
            : "/candidate";

      clearFallbackSessionToken();
      const verifyResp = await fetch("/api/chat/me", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (verifyResp.ok) {
        window.location.assign(target);
        return;
      }
      if (typeof result.sessionToken === "string" && result.sessionToken) {
        saveFallbackSessionToken(result.sessionToken);
        const sep = target.includes("?") ? "&" : "?";
        window.location.assign(
          `${target}${sep}__hros=${encodeURIComponent(result.sessionToken)}`
        );
        return;
      }
      window.location.assign(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
      setIsLoading(false);
    }
  };

  return (
    <div
      className={cn(
        "relative w-full max-w-[430px] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl",
        className
      )}
      {...props}
    >
      {/* Top-right modal close icon */}
      <div className="flex justify-end px-5 pt-4">
        <Link
          href="/"
          aria-label="Close login modal"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-400 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Candidate / Admin tabs */}
      <div className="grid grid-cols-2 border-b border-slate-200 px-6">
        <button
          type="button"
          onClick={() => {
            setRoleTab("candidate");
            setError(null);
          }}
          className={cn(
            "border-b-2 pb-3 pt-1 text-center text-sm font-medium transition-colors",
            roleTab === "candidate"
              ? "border-blue-600 font-semibold text-blue-600"
              : "border-transparent text-slate-600 hover:text-blue-600"
          )}
        >
          Candidate
        </button>
        <button
          type="button"
          onClick={() => {
            setRoleTab("admin");
            setError(null);
          }}
          className={cn(
            "border-b-2 pb-3 pt-1 text-center text-sm font-medium transition-colors",
            roleTab === "admin"
              ? "border-blue-600 font-semibold text-blue-600"
              : "border-transparent text-slate-600 hover:text-blue-600"
          )}
        >
          Admin / HR
        </button>
      </div>

      <div className="px-7 pb-7 pt-5">
        {registered && (
          <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            {registeredRole === "admin"
              ? "Admin account created successfully. Please sign in below."
              : "Candidate account created successfully. Please sign in below."}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          {/* Email / Username */}
          <div>
            <label
              htmlFor="login-email"
              className="block text-sm font-medium text-slate-800"
            >
              {roleTab === "admin"
                ? "Username (Admin Email)"
                : "Username (Email Address)"}
              <span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={
                roleTab === "admin"
                  ? "Enter admin email"
                  : "Enter your email address"
              }
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {/* Password */}
          <div>
            <label
              htmlFor="login-password"
              className="block text-sm font-medium text-slate-800"
            >
              Password<span className="ml-0.5 text-red-500">*</span>
            </label>
            <div className="mt-1.5 flex items-stretch overflow-hidden rounded-md border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full bg-transparent px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="flex items-center justify-center border-l border-slate-200 bg-slate-50 px-3 text-blue-600 transition-colors hover:bg-slate-100"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            <div className="mt-1.5 flex justify-end">
              <Link
                href="/auth/forgot-password"
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                Forgot Password
              </Link>
            </div>
          </div>

          {/* Captcha display + refresh */}
          <div className="flex items-center gap-3 pt-0.5">
            <div
              aria-label="Captcha code"
              className="min-w-[145px] select-none rounded-md bg-slate-100 px-5 py-2.5 text-center font-mono text-base font-medium tracking-[0.18em] text-slate-800"
            >
              {captchaText || "-----"}
            </div>
            <button
              type="button"
              onClick={() => void refreshCaptcha()}
              disabled={captchaLoading}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
            >
              <RefreshCw
                className={cn("h-4 w-4", captchaLoading && "animate-spin")}
              />
              <span>Refresh</span>
            </button>
          </div>

          {/* Captcha input */}
          <div>
            <label
              htmlFor="login-captcha"
              className="block text-sm font-medium text-slate-800"
            >
              Captcha<span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="login-captcha"
              name="captcha"
              type="text"
              required
              autoComplete="off"
              maxLength={10}
              value={captchaInput}
              onChange={(e) => setCaptchaInput(e.target.value)}
              placeholder="Captcha"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {/* Login submit */}
          <button
            type="submit"
            disabled={isLoading || !captchaToken}
            className="w-full rounded-md bg-gradient-to-r from-blue-600 to-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? "Logging in..." : "Login"}
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="mx-3 shrink text-xs text-slate-500">or</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleGoogleSignIn()}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Continue with Google ({roleTab === "admin" ? "Admin / HR" : "Candidate"})
          </button>

          {/* Footer link */}
          <p className="pt-1 text-center text-sm text-slate-700">
            New User ?{" "}
            <Link
              href={`/auth/sign-up?role=${roleTab}`}
              className="font-medium text-blue-600 hover:underline"
            >
              Register Now
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
