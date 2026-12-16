"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";

import { BackendStartupBanner } from "@/components/app/backend-startup-banner";
import { SiteShell } from "@/components/layout/site-shell";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiFetch, isTransientError } from "@/lib/api";
import {
  INITIAL_WAKE_STATE,
  waitForBackendReady,
  type BackendWakeState,
} from "@/lib/api/readiness";
import { type UserRole, useAuth } from "@/lib/auth";
import { BRAND_NAME } from "@/lib/brand";
import { BASE_TRANSITION, errorSlideVariants } from "@/lib/motion";
import { isValidEmail } from "@/lib/validation";

interface LoginErrors {
  email?: string;
  password?: string;
}

type BannerTone = "danger" | "warning" | "info" | "success";

interface LoginBanner {
  tone: BannerTone;
  title: string;
  message: string;
  canResendVerification?: boolean;
}

function getPostLoginPath(role: UserRole): string {
  if (role === "super_admin") {
    return "/app/users";
  }
  return "/app";
}

function getSafeRedirectTarget(
  role: UserRole,
  requestedNext: string | null,
): string {
  if (
    requestedNext &&
    requestedNext.startsWith("/app") &&
    !requestedNext.startsWith("//")
  ) {
    return requestedNext;
  }
  return getPostLoginPath(role);
}

function classifyLoginError(err: unknown): LoginBanner {
  if (isTransientError(err)) {
    return {
      tone: "warning",
      title: "Security service is waking up",
      message:
        "Free hosting puts inactive servers to sleep. Wait for the readiness check below to finish, then click Sign in again.",
    };
  }

  if (!(err instanceof ApiError)) {
    return {
      tone: "danger",
      title: "Unable to reach authentication service",
      message:
        "Could not connect to the sign-in service. Check your internet connection or try again in a moment.",
    };
  }

  const lower = err.detail.toLowerCase();

  if (err.status === 429) {
    return {
      tone: "warning",
      title: "Too many sign-in attempts",
      message:
        err.detail ||
        "Account sign-in is temporarily rate-limited. Please wait and try again.",
    };
  }

  if (err.status === 403 && lower.includes("verify your email")) {
    return {
      tone: "warning",
      title: "Email verification required",
      message:
        "Please verify your institutional email address before signing in. You can request a fresh verification link below.",
      canResendVerification: true,
    };
  }

  if (
    err.status === 403 &&
    (lower.includes("pending_approval") ||
      lower.includes("administrator approval"))
  ) {
    return {
      tone: "info",
      title: "Account pending approval",
      message:
        "Your email is verified, and your account is currently awaiting administrator approval before sign-in is enabled.",
    };
  }

  if (err.status === 403) {
    return {
      tone: "danger",
      title: "Account suspended or inactive",
      message:
        "This account cannot sign in at this time. Contact your institution administrator for assistance.",
    };
  }

  if (err.status === 401 || err.status === 422) {
    return {
      tone: "danger",
      title: "Invalid credentials",
      message:
        err.status === 422
          ? err.detail
          : "Invalid email or password. Check your institutional email and try again.",
    };
  }

  return {
    tone: "danger",
    title: "Sign-in failed",
    message: err.detail || "Unexpected error during authentication.",
  };
}

function LoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedNext = searchParams.get("next");
  const prefersReduced = useSafeReducedMotion();
  const { user, isLoading: authLoading, login, logout } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<LoginErrors>({});
  const [banner, setBanner] = useState<LoginBanner | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [forgotNotice, setForgotNotice] = useState(false);
  const [wakeState, setWakeState] =
    useState<BackendWakeState>(INITIAL_WAKE_STATE);
  const wakeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      wakeAbortRef.current?.abort();
    };
  }, []);

  const triggerWakeCheck = async () => {
    wakeAbortRef.current?.abort();
    const controller = new AbortController();
    wakeAbortRef.current = controller;
    const ready = await waitForBackendReady({
      onProgress: setWakeState,
      signal: controller.signal,
    });
    if (ready && !controller.signal.aborted) {
      setBanner({
        tone: "success",
        title: "Security service is ready",
        message: "The server finished starting up. Click Sign in to continue.",
      });
    }
  };

  const validate = (): LoginErrors => {
    const next: LoginErrors = {};
    if (!email.trim()) {
      next.email = "Institutional email is required.";
    } else if (!isValidEmail(email)) {
      next.email = "Enter a valid institutional email address.";
    }
    if (!password) {
      next.password = "Password is required.";
    }
    return next;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setForgotNotice(false);
    setResendMessage(null);

    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setBanner(null);
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      const signedInUser = await login(email.trim().toLowerCase(), password);
      setPassword("");
      setWakeState(INITIAL_WAKE_STATE);
      router.push(getSafeRedirectTarget(signedInUser.role, requestedNext));
    } catch (err) {
      setBanner(classifyLoginError(err));
      if (isTransientError(err)) {
        void triggerWakeCheck();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const targetEmail = email.trim().toLowerCase();
    if (!isValidEmail(targetEmail)) {
      setErrors((prev) => ({
        ...prev,
        email: "Enter a valid email address first to resend verification.",
      }));
      return;
    }

    setResending(true);
    setResendMessage(null);
    try {
      const res = await apiFetch<{ message: string }>(
        "/api/auth/resend-verification",
        {
          method: "POST",
          body: JSON.stringify({ email: targetEmail }),
          skipAuth: true,
          skipAuthRedirect: true,
        },
      );
      setResendMessage(res.message);
    } catch (err) {
      setResendMessage(
        err instanceof ApiError
          ? err.detail
          : "Could not resend verification email right now.",
      );
    } finally {
      setResending(false);
    }
  };

  const bannerClasses: Record<BannerTone, string> = {
    danger: "border-danger/30 bg-danger-subtle text-danger",
    warning: "border-warning/30 bg-warning-subtle text-warning",
    info: "border-border bg-neutral-subtle text-foreground",
    success: "border-success/30 bg-success-subtle text-success",
  };

  return (
    <SiteShell>
      <motion.section
        data-cg-motion="true"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0 } : BASE_TRANSITION}
        className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center px-4 py-12 sm:py-16"
      >
        <div className="mb-6 text-center">
          <Link
            href="/"
            className="font-serif text-xl font-semibold tracking-tight text-foreground"
          >
            {BRAND_NAME}
          </Link>
        </div>

        {!authLoading && user && (
          <Card className="mb-5 shadow-md">
            <CardContent className="flex flex-col gap-3 text-sm">
              <div>
                <p className="font-medium text-foreground">
                  Signed in as {user.full_name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {user.email} · {user.role}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={getPostLoginPath(user.role)}
                  className={buttonVariants({ variant: "default" })}
                >
                  Continue to portal
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void logout()}
                >
                  Sign out
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        <Card accent="blue" className="shadow-md">
          <CardHeader className="border-b border-border">
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
              Sign in
            </h1>
            <CardTitle className="sr-only">Sign in</CardTitle>
            <CardDescription>
              Use your institutional email and password to open the portal.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            <AnimatePresence initial={false}>
              {banner && (
                <motion.div
                  key={banner.title}
                  role="alert"
                  variants={prefersReduced ? undefined : errorSlideVariants}
                  initial={prefersReduced ? false : "hidden"}
                  animate="visible"
                  exit={prefersReduced ? undefined : "exit"}
                  className={`flex flex-col gap-2.5 rounded-md border p-3 text-sm ${bannerClasses[banner.tone]}`}
                >
                  <div>
                    <p className="font-medium">{banner.title}</p>
                    <p className="mt-0.5 text-xs text-foreground">
                      {banner.message}
                    </p>
                  </div>

                  {banner.canResendVerification && (
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={resending}
                        onClick={handleResendVerification}
                      >
                        {resending
                          ? "Sending verification email..."
                          : "Resend verification email"}
                      </Button>
                    </div>
                  )}

                  {resendMessage && (
                    <p className="text-xs text-foreground">{resendMessage}</p>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <BackendStartupBanner
              wakeState={wakeState}
              onRetry={() => void triggerWakeCheck()}
            />

            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="login-email">Institutional email</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="student@demo-it.edu"
                  value={email}
                  aria-invalid={Boolean(errors.email)}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errors.email) {
                      setErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                />
                {errors.email && (
                  <p className="text-xs text-danger">{errors.email}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="login-password">Password</Label>
                  <button
                    type="button"
                    onClick={() => setForgotNotice((prev) => !prev)}
                    className="text-xs text-primary transition-colors duration-150 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  aria-invalid={Boolean(errors.password)}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) {
                      setErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                />
                {errors.password && (
                  <p className="text-xs text-danger">{errors.password}</p>
                )}
              </div>

              {forgotNotice && (
                <div
                  role="note"
                  className="rounded-md border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground"
                >
                  Self-service password reset links are not enabled yet. Contact
                  your institution administrator if you are locked out, or update
                  your password from Profile once signed in.
                </div>
              )}

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Signing in..." : "Sign in"}
              </Button>
            </form>
          </CardContent>

          <CardFooter className="justify-center text-xs text-muted-foreground">
            Need an account?
            <Link
              href="/register"
              className="ml-1 font-medium text-primary hover:underline"
            >
              Create account
            </Link>
          </CardFooter>
        </Card>
      </motion.section>
    </SiteShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <SiteShell>
          <section className="mx-auto flex w-full max-w-[420px] flex-1 items-center justify-center px-4 py-16">
            <div className="h-64 w-full rounded-lg border border-border bg-surface shadow-sm" />
          </section>
        </SiteShell>
      }
    >
      <LoginInner />
    </Suspense>
  );
}
