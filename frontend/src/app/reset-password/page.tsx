"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { SiteShell } from "@/components/layout/site-shell";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import {
  FieldWrapper,
  PasswordStrengthMeter,
} from "@/components/register/form-controls";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { ApiError, isTransientError } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import { resetPasswordWithToken } from "@/lib/api/evaluation";
import {
  ensureBackendReady,
  markBackendReady,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { BRAND_NAME } from "@/lib/brand";
import { BASE_TRANSITION, errorSlideVariants } from "@/lib/motion";
import { hasLetterAndNumber, MIN_PASSWORD_LENGTH } from "@/lib/validation";

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefersReduced = useSafeReducedMotion();

  const urlToken = searchParams.get("token")?.trim() ?? "";

  const [manualToken, setManualToken] = useState(urlToken);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    token?: string;
    newPassword?: string;
    confirmNewPassword?: string;
  }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const wakeState = useBackendReadiness({ autoCheckOnMount: true });

  const activeToken = (urlToken || manualToken).trim();

  const validate = () => {
    const next: typeof fieldErrors = {};
    if (!activeToken || activeToken.length < 10) {
      next.token = "Paste the valid password reset token from your email link.";
    }
    if (!newPassword) {
      next.newPassword = "New password is required.";
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      next.newPassword = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    } else if (!hasLetterAndNumber(newPassword)) {
      next.newPassword = "Password must contain at least one letter and one number.";
    }
    if (!confirmNewPassword) {
      next.confirmNewPassword = "Confirm your new password.";
    } else if (newPassword !== confirmNewPassword) {
      next.confirmNewPassword = "Passwords do not match.";
    }
    return next;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const errs = validate();
    setFieldErrors(errs);
    setServerError(null);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const res = await resetPasswordWithToken({
        token: activeToken,
        new_password: newPassword,
        confirm_new_password: confirmNewPassword,
      });
      setSuccessMessage(res.message);
      markBackendReady();
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (err) {
      if (isTransientError(err)) {
        // Keep form inputs in component memory, never auto-replay POST reset,
        // and show only the single unified BackendStartupBanner.
        setServerError(null);
        void ensureBackendReady({ force: true });
      } else if (err instanceof ApiError) {
        setServerError(err.detail);
      } else {
        setServerError(
          formatApiError(
            err,
            "Unable to reset your password right now. Request a new reset link if yours expired.",
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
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
            Choose a new password
          </h1>
          <CardTitle className="sr-only">Choose a new password</CardTitle>
          <CardDescription>
            Reset links are single-use and expire automatically. Updating your password
            signs out any previously active sessions.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          <BackendStartupBanner
            wakeState={wakeState}
            showImmediately={false}
            onRetry={() => void retryBackendConnection()}
          />

          <AnimatePresence initial={false}>
            {serverError && (
              <motion.div
                key={serverError}
                role="alert"
                variants={prefersReduced ? undefined : errorSlideVariants}
                initial={prefersReduced ? false : "hidden"}
                animate="visible"
                exit={prefersReduced ? undefined : "exit"}
                className="rounded-md border border-danger/30 bg-danger-subtle p-3 text-sm text-danger"
              >
                {serverError}
              </motion.div>
            )}
          </AnimatePresence>

          {successMessage ? (
            <div className="flex flex-col gap-4 rounded-md border border-success/30 bg-success-subtle p-4 text-sm">
              <p className="font-medium text-foreground">Password updated</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {successMessage}
              </p>
              <Button
                type="button"
                onClick={() => router.push("/login")}
                className="w-full"
              >
                Sign in with new password
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              {!urlToken && (
                <FieldWrapper
                  id="reset-token"
                  label="Reset token"
                  error={fieldErrors.token}
                  hint="Paste the token parameter from your password reset link."
                >
                  <Input
                    id="reset-token"
                    placeholder="Paste password reset token"
                    value={manualToken}
                    aria-invalid={Boolean(fieldErrors.token)}
                    onChange={(e) => {
                      setManualToken(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, token: undefined }));
                    }}
                  />
                </FieldWrapper>
              )}

              <FieldWrapper
                id="reset-new-password"
                label="New password"
                error={fieldErrors.newPassword}
                hint={`Minimum ${MIN_PASSWORD_LENGTH} characters with at least one letter and one number.`}
              >
                <PasswordInput
                  id="reset-new-password"
                  autoComplete="new-password"
                  placeholder="Enter new password"
                  value={newPassword}
                  aria-invalid={Boolean(fieldErrors.newPassword)}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setFieldErrors((prev) => ({
                      ...prev,
                      newPassword: undefined,
                    }));
                  }}
                />
                <PasswordStrengthMeter password={newPassword} />
              </FieldWrapper>

              <FieldWrapper
                id="reset-confirm-password"
                label="Confirm new password"
                error={fieldErrors.confirmNewPassword}
              >
                <PasswordInput
                  id="reset-confirm-password"
                  autoComplete="new-password"
                  placeholder="Re-enter new password"
                  value={confirmNewPassword}
                  aria-invalid={Boolean(fieldErrors.confirmNewPassword)}
                  onChange={(e) => {
                    setConfirmNewPassword(e.target.value);
                    setFieldErrors((prev) => ({
                      ...prev,
                      confirmNewPassword: undefined,
                    }));
                  }}
                />
              </FieldWrapper>

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Updating password..." : "Reset password"}
              </Button>
            </form>
          )}

          <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
            <Link
              href="/forgot-password"
              className="font-medium text-primary hover:underline"
            >
              Request another reset link
            </Link>
            <Link href="/login" className="font-medium text-primary hover:underline">
              Back to sign in
            </Link>
          </div>
        </CardContent>
      </Card>
    </motion.section>
  );
}

export default function ResetPasswordPage() {
  return (
    <SiteShell>
      <Suspense
        fallback={
          <section className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-4 py-12">
            <Card accent="blue" className="shadow-md">
              <CardHeader>
                <CardTitle>Choose a new password</CardTitle>
                <CardDescription>Loading password reset form...</CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href="/login"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Return to sign in
                </Link>
              </CardContent>
            </Card>
          </section>
        }
      >
        <ResetPasswordContent />
      </Suspense>
    </SiteShell>
  );
}
