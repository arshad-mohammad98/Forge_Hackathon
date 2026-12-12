"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MailCheck,
  ShieldCheck,
} from "lucide-react";

import { SiteShell } from "@/components/layout/site-shell";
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

interface VerifyEmailResponse {
  message: string;
  status: string;
}

type VerifyState = "idle" | "verifying" | "success" | "error";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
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
    <section className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12 sm:px-6 sm:py-16">
      <div className="mb-6 flex flex-col items-center text-center">
        <Badge
          variant="outline"
          className="mb-3 gap-1.5 border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
        >
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          Email Verification
        </Badge>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Confirm Your Institutional Email
        </h1>
      </div>

      <Card className="border-border/80 bg-card/90 shadow-lg shadow-black/20">
        {state === "verifying" && (
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Loader2 className="size-8 animate-spin text-primary" />
            <p className="text-sm font-medium text-foreground">
              Verifying your email token...
            </p>
            <p className="text-xs text-muted-foreground">
              Validating cryptographic hash and updating account status.
            </p>
          </CardContent>
        )}

        {state === "success" && result && (
          <>
            <CardHeader className="border-b border-border/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-xl text-success">
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                  Email Verified
                </CardTitle>
                <Badge
                  variant="outline"
                  className={
                    result.status === "active"
                      ? "border-success/45 bg-success/10 font-mono text-xs text-success"
                      : "border-warning/45 bg-warning/10 font-mono text-xs text-warning"
                  }
                >
                  Status: {result.status}
                </Badge>
              </div>
              <CardDescription className="pt-1 text-foreground/90">
                {result.message}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-5 text-sm">
              <p className="rounded-lg border border-border/70 bg-muted/35 p-3.5 text-xs leading-relaxed text-muted-foreground">
                {result.status === "active"
                  ? "Your account is now active. You can sign in immediately with your email and password."
                  : "Your email is verified and your account is now awaiting administrator approval. Once approved, you will be able to sign in."}
              </p>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/login"
                  className={buttonVariants({ variant: "default" })}
                >
                  Go to Login
                </Link>
                <Link
                  href="/"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Return Home
                </Link>
              </div>
            </CardContent>
          </>
        )}

        {(state === "error" || state === "idle") && (
          <>
            <CardHeader className="border-b border-border/60">
              <CardTitle className="flex items-center gap-2 text-lg">
                <MailCheck className="size-5 text-primary" aria-hidden="true" />
                {state === "error"
                  ? "Verification Could Not Be Completed"
                  : "Enter Verification Token"}
              </CardTitle>
              <CardDescription>
                Open the verification link from the registration email (or paste
                the token query parameter below).
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-5">
              {state === "error" && errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-danger/45 bg-danger/10 p-3.5 text-sm text-danger"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <form onSubmit={handleManualSubmit} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="verify-token">Verification Token</Label>
                  <Input
                    id="verify-token"
                    placeholder="Paste verification token"
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full font-semibold">
                  Verify Email Token
                </Button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                <Link href="/login" className="text-primary hover:underline">
                  Back to Login (or resend link)
                </Link>
                <Link href="/register" className="text-primary hover:underline">
                  Create another account
                </Link>
              </div>
            </CardContent>
          </>
        )}
      </Card>
    </section>
  );
}

export default function VerifyEmailPage() {
  return (
    <SiteShell>
      <Suspense
        fallback={
          <section className="mx-auto flex w-full max-w-lg flex-1 items-center justify-center px-4 py-16">
            <Loader2 className="size-6 animate-spin text-primary" />
          </section>
        }
      >
        <VerifyEmailInner />
      </Suspense>
    </SiteShell>
  );
}
