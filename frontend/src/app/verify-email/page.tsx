"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { SiteShell } from "@/components/layout/site-shell";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch, isTransientError } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import {
  ensureBackendReady,
  markBackendReady,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { BRAND_NAME } from "@/lib/brand";
import { BASE_TRANSITION, errorSlideVariants } from "@/lib/motion";
import { isValidEmail } from "@/lib/validation";

interface VerifyEmailResponse {
  message: string;
  status: string;
}

type VerifyState = "idle" | "ready" | "verifying" | "success" | "error";

const RESEND_COOLDOWN_SECONDS = 60;

function VerifyTokenParamSync({
  onTokenParam,
}: {
  onTokenParam: (token: string) => void;
}) {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";

  useEffect(() => {
    onTokenParam(token);
  }, [token, onTokenParam]);

  return null;
}

function VerifyEmailInner() {
  const prefersReduced = useSafeReducedMotion();
  const lastQueryTokenRef = useRef("");
  const [queryToken, setQueryToken] = useState("");

  const [manualToken, setManualToken] = useState("");
  const [preferManualEntry, setPreferManualEntry] = useState(false);
  const [state, setState] = useState<VerifyState>("idle");
  const [result, setResult] = useState<VerifyEmailResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resendEmail, setResendEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendFeedback, setResendFeedback] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const wakeState = useBackendReadiness({ autoCheckOnMount: true });

  const handleTokenParam = useCallback((nextToken: string) => {
    if (nextToken === lastQueryTokenRef.current) return;
    lastQueryTokenRef.current = nextToken;
    setQueryToken(nextToken);
    if (nextToken) {
      setManualToken(nextToken);
      setPreferManualEntry(false);
      setState("ready");
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const verifyToken = async (tokenValue: string) => {
    if (state === "verifying") return;
    setState("verifying");
    setErrorMessage(null);
    setResult(null);
    try {
      const response = await apiFetch<VerifyEmailResponse>(
        "/api/auth/verify-email",
        {
          method: "POST",
          body: JSON.stringify({ token: tokenValue }),
          skipAuth: true,
          skipAuthRedirect: true,
        },
      );
      markBackendReady();
      setResult(response);
      setState("success");
    } catch (err) {
      if (isTransientError(err)) {
        // Preserve token in React state, never auto-replay single-use POST verification,
        // and display only the unified BackendStartupBanner ("Connecting to CampusGuard").
        setErrorMessage(null);
        setState(queryToken && !preferManualEntry ? "ready" : "idle");
        void ensureBackendReady({ force: true });
      } else {
        setErrorMessage(
          formatApiError(
            err,
            "Verification could not be completed. The link may have expired or already been used.",
          ),
        );
        setState("error");
      }
    }
  };

  // Intentionally require explicit confirmation click before redeeming single-use
  // verification tokens so email link-preview scanners cannot consume them on page load.

  const handleManualSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = manualToken.trim();
    if (!cleaned) {
      setErrorMessage("Paste the verification code from your email link.");
      setState("error");
      return;
    }
    await verifyToken(cleaned);
  };

  const handleResendVerification = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();
    if (resending || resendCooldown > 0) return;
    const normalized = resendEmail.trim().toLowerCase();
    setResendFeedback(null);
    setResendError(null);
    if (!isValidEmail(normalized)) {
      setResendError("Enter a valid email address.");
      return;
    }

    setResending(true);
    try {
      const response = await apiFetch<{ message: string }>(
        "/api/auth/resend-verification",
        {
          method: "POST",
          body: JSON.stringify({ email: normalized }),
          skipAuth: true,
          skipAuthRedirect: true,
        },
      );
      setResendFeedback(
        response.message ||
          "If an unverified account exists for that email, a fresh verification link has been sent.",
      );
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      markBackendReady();
    } catch (err) {
      if (isTransientError(err)) {
        setResendError(null);
        void ensureBackendReady({ force: true });
      } else {
        setResendError(
          formatApiError(
            err,
            "Unable to resend verification instructions right now.",
          ),
        );
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <motion.section
      data-cg-motion="true"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : BASE_TRANSITION}
      className="mx-auto flex w-full max-w-[460px] flex-1 flex-col justify-center px-4 py-12 sm:py-16"
    >
      <Suspense fallback={null}>
        <VerifyTokenParamSync onTokenParam={handleTokenParam} />
      </Suspense>
      <div className="mb-6 text-center">
        <Link
          href="/"
          className="font-serif text-xl font-semibold tracking-tight text-foreground"
        >
          {BRAND_NAME}
        </Link>
      </div>

      <Card accent="blue" className="shadow-md">
        {state === "ready" && queryToken && !preferManualEntry && (
          <>
            <CardHeader className="border-b border-border">
              <h1 className="font-serif text-2xl font-semibold text-foreground">
                Confirm email verification
              </h1>
              <CardTitle className="sr-only">
                Confirm email verification
              </CardTitle>
              <CardDescription>
                Confirm below to verify your email address and activate access.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              <BackendStartupBanner
                wakeState={wakeState}
                showImmediately={false}
                onRetry={() => void retryBackendConnection()}
              />
              <p className="rounded-md border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground">
                Single-use verification links require explicit confirmation so automated
                email link-preview scanners cannot consume your token prematurely.
              </p>
              <Button
                type="button"
                onClick={() => void verifyToken(queryToken)}
                className="w-full"
              >
                Confirm email verification
              </Button>
              <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                <button
                  type="button"
                  onClick={() => {
                    setPreferManualEntry(true);
                    setState("idle");
                  }}
                  className="text-primary hover:underline"
                >
                  Enter token manually
                </button>
                <Link href="/login" className="text-primary hover:underline">
                  Back to sign in
                </Link>
              </div>
            </CardContent>
          </>
        )}

        {state === "verifying" && (
          <CardContent className="flex flex-col gap-2 py-8 text-center">
            <h1 className="font-serif text-2xl font-semibold text-foreground">
              Verifying email
            </h1>
            <p className="text-sm text-muted-foreground">
              Validating your verification token and updating account status.
            </p>
          </CardContent>
        )}

        {state === "success" && result && (
          <>
            <CardHeader className="border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="font-serif text-2xl font-semibold text-foreground">
                  Email verified
                </h1>
                <Badge
                  variant={result.status === "active" ? "success" : "warning"}
                >
                  Status: {result.status}
                </Badge>
              </div>
              <CardTitle className="sr-only">Email verified</CardTitle>
              <CardDescription>{result.message}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              <BackendStartupBanner
                wakeState={wakeState}
                showImmediately={false}
                onRetry={() => void retryBackendConnection()}
              />
              <p className="rounded-md border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground">
                {result.status === "active"
                  ? "Your email has been verified. You can now sign in."
                  : "Your email is verified and your account is awaiting administrator approval before sign-in."}
              </p>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/login"
                  className={buttonVariants({ variant: "default" })}
                >
                  Sign In
                </Link>
                <Link
                  href="/"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Return home
                </Link>
              </div>
            </CardContent>
          </>
        )}

        {(state === "error" || state === "idle") && (
          <>
            <CardHeader className="border-b border-border">
              <h1 className="font-serif text-2xl font-semibold text-foreground">
                {state === "error"
                  ? "Verification could not be completed"
                  : "Verify your email"}
              </h1>
              <CardTitle className="sr-only">Verify your email</CardTitle>
              <CardDescription>
                Open the verification link from your email or enter the
                verification token below.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <AnimatePresence initial={false}>
                {state === "error" && errorMessage && (
                  <motion.div
                    role="alert"
                    variants={prefersReduced ? undefined : errorSlideVariants}
                    initial={prefersReduced ? false : "hidden"}
                    animate="visible"
                    exit={prefersReduced ? undefined : "exit"}
                    className="rounded-md border border-danger/30 bg-danger-subtle p-3 text-sm text-danger"
                  >
                    {errorMessage}
                  </motion.div>
                )}
              </AnimatePresence>

              <BackendStartupBanner
                wakeState={wakeState}
                showImmediately={false}
                onRetry={() => void retryBackendConnection()}
              />

              <form
                onSubmit={handleManualSubmit}
                className="flex flex-col gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="verify-token">Verification token</Label>
                  <Input
                    id="verify-token"
                    placeholder="Paste verification token"
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  disabled={state !== "error" && state !== "idle"}
                  className="w-full"
                >
                  Verify email token
                </Button>
              </form>

              <form
                onSubmit={handleResendVerification}
                noValidate
                className="flex flex-col gap-2.5 rounded-md border border-border bg-background p-3.5"
              >
                <p className="text-xs font-medium text-foreground">
                  Link expired or missing? Request a new verification email
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="verify-resend-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@gmail.com or you@institution.edu"
                    aria-label="Email address for verification resend"
                    value={resendEmail}
                    onChange={(e) => {
                      setResendEmail(e.target.value);
                      setResendError(null);
                    }}
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={resending || resendCooldown > 0}
                    className="shrink-0"
                  >
                    {resending
                      ? "Sending..."
                      : resendCooldown > 0
                        ? `Wait ${resendCooldown}s`
                        : "Resend link"}
                  </Button>
                </div>
                {resendError && (
                  <p className="text-xs text-danger">{resendError}</p>
                )}
                {resendFeedback && (
                  <p className="text-xs text-success">{resendFeedback}</p>
                )}
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                <Link href="/login" className="text-primary hover:underline">
                  Back to sign in
                </Link>
                <Link href="/register" className="text-primary hover:underline">
                  Create another account
                </Link>
              </div>
            </CardContent>
          </>
        )}
      </Card>
    </motion.section>
  );
}

export default function VerifyEmailPage() {
  return (
    <SiteShell>
      <VerifyEmailInner />
    </SiteShell>
  );
}
