"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";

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
import { ApiError, apiFetch } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";
import { BASE_TRANSITION, errorSlideVariants } from "@/lib/motion";

interface VerifyEmailResponse {
  message: string;
  status: string;
}

type VerifyState = "idle" | "verifying" | "success" | "error";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const prefersReduced = useSafeReducedMotion();
  const queryToken = searchParams.get("token")?.trim() ?? "";

  const [manualToken, setManualToken] = useState(queryToken);
  const [state, setState] = useState<VerifyState>(
    queryToken ? "verifying" : "idle",
  );
  const [result, setResult] = useState<VerifyEmailResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Guard against React StrictMode running verify twice for the single-use token.
  const attemptedTokenRef = useRef<string | null>(null);

  const verifyToken = async (tokenValue: string) => {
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
      setResult(response);
      setState("success");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.detail
          : "Verification failed. Check that the backend is reachable.",
      );
      setState("error");
    }
  };

  useEffect(() => {
    if (!queryToken) {
      return;
    }
    if (attemptedTokenRef.current === queryToken) {
      return;
    }
    attemptedTokenRef.current = queryToken;
    let cancelled = false;

    apiFetch<VerifyEmailResponse>("/api/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token: queryToken }),
      skipAuth: true,
      skipAuthRedirect: true,
    })
      .then((response) => {
        if (!cancelled) {
          setResult(response);
          setState("success");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(
            err instanceof ApiError
              ? err.detail
              : "Verification failed. Check that the backend is reachable.",
          );
          setState("error");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [queryToken]);

  const handleManualSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = manualToken.trim();
    if (!cleaned) {
      setErrorMessage("Paste the verification token from your email link.");
      setState("error");
      return;
    }
    await verifyToken(cleaned);
  };

  return (
    <motion.section
      data-cg-motion="true"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : BASE_TRANSITION}
      className="mx-auto flex w-full max-w-[460px] flex-1 flex-col justify-center px-4 py-12 sm:py-16"
    >
      <div className="mb-6 text-center">
        <Link
          href="/"
          className="font-serif text-xl font-semibold tracking-tight text-foreground"
        >
          {BRAND_NAME}
        </Link>
      </div>

      <Card accent="blue" className="shadow-md">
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
              <p className="rounded-md border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground">
                {result.status === "active"
                  ? "Your account is active. You can sign in immediately with your email and password."
                  : "Your email is verified and your account is awaiting administrator approval before sign-in."}
              </p>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/login"
                  className={buttonVariants({ variant: "default" })}
                >
                  Sign in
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
                Open the verification link from your registration console output
                or paste the token below.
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
                <Button type="submit" className="w-full">
                  Verify email token
                </Button>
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
      <Suspense
        fallback={
          <section className="mx-auto flex w-full max-w-[460px] flex-1 items-center justify-center px-4 py-16">
            <div className="h-40 w-full rounded-lg border border-border bg-surface" />
          </section>
        }
      >
        <VerifyEmailInner />
      </Suspense>
    </SiteShell>
  );
}
