"use client";

import Link from "next/link";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { SiteShell } from "@/components/layout/site-shell";
import { useSafeReducedMotion } from "@/components/motion/primitives";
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
import { isTransientError } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import { requestPasswordReset } from "@/lib/api/evaluation";
import {
  ensureBackendReady,
  markBackendReady,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { BRAND_NAME } from "@/lib/brand";
import { BASE_TRANSITION, errorSlideVariants } from "@/lib/motion";
import { isValidEmail } from "@/lib/validation";

export default function ForgotPasswordPage() {
  const prefersReduced = useSafeReducedMotion();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const wakeState = useBackendReadiness({ autoCheckOnMount: true });

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMessage(null);
    setSubmittedMessage(null);

    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      setErrorMessage("Enter your email address.");
      return;
    }
    if (!isValidEmail(normalized)) {
      setErrorMessage("Enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestPasswordReset(normalized);
      setSubmittedMessage(res.message);
      markBackendReady();
    } catch (err) {
      if (isTransientError(err)) {
        // Keep entered email in memory, never auto-replay POST, and show only
        // the single unified BackendStartupBanner ("Connecting to CampusGuard").
        setErrorMessage(null);
        void ensureBackendReady({ force: true });
      } else {
        setErrorMessage(
          formatApiError(
            err,
            "Unable to process password reset requests right now. Please try again later.",
            {
              rateLimit:
                "Too many reset requests were submitted recently. Wait 15 minutes and try again.",
            },
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SiteShell>
      <motion.section
        data-cg-motion="true"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0 } : BASE_TRANSITION}
        className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-4 py-12"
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
          <CardHeader className="border-b border-border">
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
              Reset your password
            </h1>
            <CardTitle className="sr-only">Reset your password</CardTitle>
            <CardDescription>
              Enter the email address for your active institutional or evaluation account
              to receive a single-use password reset link.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            <BackendStartupBanner
              wakeState={wakeState}
              showImmediately={false}
              onRetry={() => void retryBackendConnection()}
            />

            <AnimatePresence initial={false}>
              {errorMessage && (
                <motion.div
                  key={errorMessage}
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

            {submittedMessage ? (
              <div className="flex flex-col gap-4 rounded-md border border-success/30 bg-success-subtle p-4 text-sm">
                <p className="font-medium text-foreground">Check your inbox</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {submittedMessage} If you do not see an email within a few minutes,
                  check your spam folder or verify that your account email has already
                  been confirmed.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link href="/login" className={buttonVariants({ variant: "default" })}>
                    Return to sign in
                  </Link>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSubmittedMessage(null);
                      setErrorMessage(null);
                    }}
                  >
                    Try another email
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="forgot-email">Email address</Label>
                  <Input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    placeholder="name@gmail.com or name@institution.edu"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <Button type="submit" disabled={submitting} className="w-full">
                  {submitting ? "Sending reset link..." : "Send password reset link"}
                </Button>
              </form>
            )}

            <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
              <Link href="/login" className="font-medium text-primary hover:underline">
                Back to sign in
              </Link>
              <Link href="/verify-email" className="font-medium text-primary hover:underline">
                Verify email
              </Link>
            </div>
          </CardContent>
        </Card>
      </motion.section>
    </SiteShell>
  );
}
