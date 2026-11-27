"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, RefreshCw, X } from "lucide-react";
import { signInWithPopup } from "firebase/auth";
import { auth, googleAuthProvider } from "@/lib/firebase";
import { cn } from "@/lib/utils";

type SignUpFormProps = React.ComponentPropsWithoutRef<"div"> & {
  initialCaptchaText?: string;
  initialCaptchaToken?: string;
};

export function SignUpForm({
  className,
  initialCaptchaText = "",
  initialCaptchaToken = "",
  ...props
}: SignUpFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramRole = searchParams.get("role") || searchParams.get("tab");
  const initialTab = paramRole === "admin" ? "admin" : "candidate";

  const [roleTab, setRoleTab] = useState<"candidate" | "admin">(initialTab);
  const lastParamRoleRef = useRef<string | null>(paramRole);
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showRepeatPassword, setShowRepeatPassword] = useState(false);
  const [captchaInput, setCaptchaInput] = useState("");
  const [captchaText, setCaptchaText] = useState(initialCaptchaText);
  const [captchaToken, setCaptchaToken] = useState(initialCaptchaToken);
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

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

  const handleSignUp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    if (password !== repeatPassword) {
      setError("Passwords do not match.");
      setIsLoading(false);
      return;
    }

    if (password.length < 12) {
      setError("Password must contain at least 12 characters.");
      setIsLoading(false);
      return;
    }

    if (roleTab === "admin" && !department.trim()) {
      setError("Please enter your Hospital or Department name.");
      setIsLoading(false);
      return;
    }

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          full_name: fullName.trim(),
          phone: phone.trim(),
          role: roleTab,
          department: roleTab === "admin" ? department.trim() : "",
          captcha: captchaInput.trim(),
          captchaToken,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        void refreshCaptcha();
        throw new Error(
          typeof result.error === "string"
            ? result.error
            : typeof result.detail === "string"
              ? result.detail
              : "Unable to create your account."
        );
      }

      router.push(`/auth/login?registered=1&role=${roleTab}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignUp = async () => {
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
          department: roleTab === "admin" ? department.trim() : "",
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || "Google registration failed.");
      }
      const target =
        typeof result.redirectTo === "string" && result.redirectTo
          ? result.redirectTo
          : roleTab === "admin"
            ? "/recruiter"
            : "/candidate";
      window.location.assign(target);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Google registration failed.");
      setIsLoading(false);
    }
  };

  return (
    <div
      className={cn(
        "relative w-full max-w-[460px] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl",
        className
      )}
      {...props}
    >
      {/* Top-right modal close icon */}
      <div className="flex items-center justify-between px-6 pt-4">
        <span className="text-xs font-semibold uppercase tracking-wider text-blue-600">
          {roleTab === "admin" ? "Admin / HR Registration" : "Candidate Registration"}
        </span>
        <Link
          href="/"
          aria-label="Close registration modal"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-400 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Separate Candidate / Admin registration tabs */}
      <div className="mt-2 grid grid-cols-2 border-b border-slate-200 px-6">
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

      <div className="max-h-[82vh] overflow-y-auto px-7 pb-7 pt-5">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSignUp} className="space-y-3.5">
          <div>
            <label
              htmlFor="reg-fullname"
              className="block text-sm font-medium text-slate-800"
            >
              {roleTab === "admin" ? "Admin Full Name" : "Full Name"}
              <span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="reg-fullname"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={
                roleTab === "admin"
                  ? "Enter administrator full name"
                  : "Enter your full name"
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {roleTab === "admin" && (
            <div>
              <label
                htmlFor="reg-department"
                className="block text-sm font-medium text-slate-800"
              >
                Hospital / Department
                <span className="ml-0.5 text-red-500">*</span>
              </label>
              <input
                id="reg-department"
                type="text"
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. City General Hospital · HR Administration"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="reg-email"
              className="block text-sm font-medium text-slate-800"
            >
              {roleTab === "admin" ? "Admin Email Address" : "Email Address"}
              <span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={
                roleTab === "admin"
                  ? "admin@hospital.org"
                  : "you@example.com"
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="reg-phone"
              className="block text-sm font-medium text-slate-800"
            >
              Phone Number<span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="reg-phone"
              type="tel"
              required
              minLength={7}
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. +91 98765 43210"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="reg-password"
              className="block text-sm font-medium text-slate-800"
            >
              Password<span className="ml-0.5 text-red-500">*</span>{" "}
              <span className="text-xs font-normal text-slate-500">
                (min 12 chars)
              </span>
            </label>
            <div className="mt-1 flex items-stretch overflow-hidden rounded-md border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20">
              <input
                id="reg-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={12}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
                className="w-full bg-transparent px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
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
          </div>

          <div>
            <label
              htmlFor="reg-repeat-password"
              className="block text-sm font-medium text-slate-800"
            >
              Confirm Password<span className="ml-0.5 text-red-500">*</span>
            </label>
            <div className="mt-1 flex items-stretch overflow-hidden rounded-md border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20">
              <input
                id="reg-repeat-password"
                type={showRepeatPassword ? "text" : "password"}
                required
                minLength={12}
                autoComplete="new-password"
                value={repeatPassword}
                onChange={(e) => setRepeatPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="w-full bg-transparent px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowRepeatPassword((prev) => !prev)}
                aria-label={
                  showRepeatPassword ? "Hide password" : "Show password"
                }
                className="flex items-center justify-center border-l border-slate-200 bg-slate-50 px-3 text-blue-600 transition-colors hover:bg-slate-100"
              >
                {showRepeatPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Captcha display + refresh */}
          <div className="flex items-center gap-3 pt-1">
            <div
              aria-label="Captcha code"
              className="min-w-[140px] select-none rounded-md bg-slate-100 px-4 py-2 text-center font-mono text-base font-medium tracking-[0.18em] text-slate-800"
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

          <div>
            <label
              htmlFor="reg-captcha"
              className="block text-sm font-medium text-slate-800"
            >
              Captcha<span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="reg-captcha"
              type="text"
              required
              autoComplete="off"
              maxLength={10}
              value={captchaInput}
              onChange={(e) => setCaptchaInput(e.target.value)}
              placeholder="Captcha"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading || !captchaToken}
            className="w-full rounded-md bg-gradient-to-r from-blue-600 to-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading
              ? "Creating account..."
              : roleTab === "admin"
                ? "Register as Admin / HR"
                : "Register as Candidate"}
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleGoogleSignUp()}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Continue with Google ({roleTab === "admin" ? "Admin / HR" : "Candidate"})
          </button>

          <p className="pt-1 text-center text-sm text-slate-700">
            Already registered ?{" "}
            <Link
              href={`/auth/login?role=${roleTab}`}
              className="font-medium text-blue-600 hover:underline"
            >
              Sign In
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
