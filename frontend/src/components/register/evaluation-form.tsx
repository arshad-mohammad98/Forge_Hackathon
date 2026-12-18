"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import { BackendStartupBanner } from "@/components/app/backend-startup-banner";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import {
  ControlledSelect,
  FieldWrapper,
  PasswordStrengthMeter,
  type SelectOption,
} from "@/components/register/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { ApiError, apiFetch, isTransientError } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import {
  type EvaluationConfigResponse,
  type EvaluationRegisterResponse,
  registerEvaluationAccount,
} from "@/lib/api/evaluation";
import {
  INITIAL_WAKE_STATE,
  waitForBackendReady,
  type BackendWakeState,
} from "@/lib/api/readiness";
import { errorSlideVariants } from "@/lib/motion";
import {
  hasLetterAndNumber,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
} from "@/lib/validation";

const RESEND_COOLDOWN_SECONDS = 60;

interface EvaluationFormState {
  fullName: string;
  email: string;
  departmentId: string;
  password: string;
  confirmPassword: string;
  acceptedNotice: boolean;
}

type EvaluationField = keyof EvaluationFormState;
type EvaluationErrors = Partial<Record<EvaluationField, string>>;

const INITIAL_EVAL_FORM: EvaluationFormState = {
  fullName: "",
  email: "",
  departmentId: "",
  password: "",
  confirmPassword: "",
  acceptedNotice: false,
};

const BACKEND_FIELD_MAP: Record<string, EvaluationField> = {
  full_name: "fullName",
  email: "email",
  department_id: "departmentId",
  password: "password",
  confirm_password: "confirmPassword",
  accepted_notice: "acceptedNotice",
};

interface EvaluationSignupPanelProps {
  config: EvaluationConfigResponse | null;
  configLoading: boolean;
  configError: string | null;
  onRetryConfig: () => void;
}

export function EvaluationSignupPanel({
  config,
  configLoading,
  configError,
  onRetryConfig,
}: EvaluationSignupPanelProps) {
  const prefersReduced = useSafeReducedMotion();
  const [form, setForm] = useState<EvaluationFormState>(INITIAL_EVAL_FORM);
  const [errors, setErrors] = useState<EvaluationErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [submittedEmail, setSubmittedEmail] = useState("");
  const [submittedResult, setSubmittedResult] =
    useState<EvaluationRegisterResponse | null>(null);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [wakeState, setWakeState] =
    useState<BackendWakeState>(INITIAL_WAKE_STATE);
  const wakeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      wakeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const departmentOptions = useMemo<SelectOption[]>(
    () =>
      (config?.departments ?? []).map((dept) => ({
        value: dept.id,
        label: dept.name,
      })),
    [config],
  );

  const updateField = <K extends EvaluationField>(
    field: K,
    value: EvaluationFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
    setServerError(null);
  };

  const validate = (): EvaluationErrors => {
    const next: EvaluationErrors = {};
    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      next.fullName = "Full name is required (at least 2 characters).";
    }
    if (!form.email.trim()) {
      next.email = "Personal email address is required.";
    } else if (!isValidEmail(form.email)) {
      next.email = "Enter a valid email address (for example, name@gmail.com).";
    }
    if (!form.departmentId) {
      next.departmentId = "Select an evaluation department.";
    }
    if (!form.password) {
      next.password = "Password is required.";
    } else if (form.password.length < MIN_PASSWORD_LENGTH) {
      next.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    } else if (!hasLetterAndNumber(form.password)) {
      next.password = "Password must include at least one letter and one number.";
    }
    if (!form.confirmPassword) {
      next.confirmPassword = "Confirm your password.";
    } else if (form.password !== form.confirmPassword) {
      next.confirmPassword = "Passwords do not match.";
    }
    if (!form.acceptedNotice) {
      next.acceptedNotice =
        "Please acknowledge the hackathon evaluation notice before continuing.";
    }
    return next;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const validationErrors = validate();
    setErrors(validationErrors);
    setServerError(null);
    if (Object.keys(validationErrors).length > 0) return;

    const normalizedEmail = form.email.trim().toLowerCase();
    setSubmitting(true);
    try {
      const response = await registerEvaluationAccount({
        full_name: form.fullName.trim(),
        email: normalizedEmail,
        department_id: form.departmentId,
        password: form.password,
        confirm_password: form.confirmPassword,
        accepted_notice: form.acceptedNotice,
      });
      setSubmittedEmail(normalizedEmail);
      setSubmittedResult(response);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setWakeState(INITIAL_WAKE_STATE);
      setForm((prev) => ({
        ...prev,
        password: "",
        confirmPassword: "",
      }));
    } catch (err) {
      if (isTransientError(err)) {
        setServerError(
          "The security service is waking up from inactivity and your registration was not submitted twice. Wait for readiness below, then try again.",
        );
        wakeAbortRef.current?.abort();
        const controller = new AbortController();
        wakeAbortRef.current = controller;
        void waitForBackendReady({
          onProgress: (state) => {
            if (!controller.signal.aborted) {
              setWakeState(state);
            }
          },
          signal: controller.signal,
        });
      } else if (err instanceof ApiError) {
        const mapped: EvaluationErrors = {};
        for (const [key, value] of Object.entries(err.fieldErrors)) {
          const target = BACKEND_FIELD_MAP[key];
          if (target) mapped[target] = value;
        }
        if (Object.keys(mapped).length > 0) {
          setErrors((prev) => ({ ...prev, ...mapped }));
        }
        setServerError(err.detail);
      } else {
        setServerError(
          formatApiError(
            err,
            "Unable to create evaluation account right now. Please try again.",
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!submittedEmail || resending || resendCooldown > 0) return;
    setResending(true);
    setResendNotice(null);
    setResendError(null);
    try {
      const res = await apiFetch<{ message: string }>(
        "/api/auth/resend-verification",
        {
          method: "POST",
          body: JSON.stringify({ email: submittedEmail }),
          skipAuth: true,
          skipAuthRedirect: true,
        },
      );
      setResendNotice(
        res.message ||
          "If an unverified account exists, a fresh verification link has been sent.",
      );
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setResendError(
        formatApiError(
          err,
          "Unable to resend verification email right now. Try again shortly.",
        ),
      );
    } finally {
      setResending(false);
    }
  };

  const resetForm = () => {
    setSubmittedResult(null);
    setSubmittedEmail("");
    setResendNotice(null);
    setResendError(null);
    setResendCooldown(0);
    setForm(INITIAL_EVAL_FORM);
    setErrors({});
    setServerError(null);
  };

  if (configLoading) {
    return (
      <div className="rounded-md border border-border bg-background p-6 text-center text-sm text-muted-foreground">
        Loading personal-email evaluation configuration...
      </div>
    );
  }

  if (configError) {
    return (
      <div
        role="alert"
        className="flex flex-col justify-between gap-3 rounded-md border border-danger/30 bg-danger-subtle p-4 text-sm sm:flex-row sm:items-center"
      >
        <span className="text-danger">{configError}</span>
        <Button type="button" variant="outline" size="sm" onClick={onRetryConfig}>
          Retry
        </Button>
      </div>
    );
  }

  if (!config?.enabled) {
    return (
      <div className="rounded-md border border-border bg-background p-5 text-sm">
        <p className="font-medium text-foreground">
          Personal-email evaluation signup is disabled in this environment.
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          You can still register with an institutional email address or try the
          isolated multi-role judge demo without creating an account.
        </p>
        <div className="mt-4">
          <Link href="/demo" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Try interactive demo
          </Link>
        </div>
      </div>
    );
  }

  if (submittedResult) {
    return (
      <div className="flex flex-col gap-4 rounded-md border border-border bg-background p-5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">
            Check your inbox to verify your account
          </h2>
          <Badge variant="warning">Status: {submittedResult.status}</Badge>
        </div>

        <p className="text-sm text-muted-foreground">{submittedResult.message}</p>

        <div className="rounded-md border border-border bg-surface p-3.5 text-xs leading-relaxed text-muted-foreground">
          <p className="mb-1.5 font-medium text-foreground">
            Verification email sent to: {submittedEmail}
          </p>
          <p>
            Open the single-use verification link in your inbox to activate your
            student evaluation account in{" "}
            <span className="font-medium text-foreground">
              {config.institution_name ?? "CampusGuard Evaluation University"}
            </span>
            .
          </p>
          <p className="mt-2">
            Check your spam or promotions folder if you do not see the email within a
            minute, or request a new link below.
          </p>
        </div>

        {resendNotice && <p className="text-xs text-success">{resendNotice}</p>}
        {resendError && <p className="text-xs text-danger">{resendError}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <Link href="/login" className={buttonVariants({ variant: "default" })}>
            Continue to sign in
          </Link>
          <Button
            type="button"
            variant="outline"
            disabled={resending || resendCooldown > 0}
            onClick={() => void handleResend()}
          >
            {resending
              ? "Sending link..."
              : resendCooldown > 0
                ? `Resend available in ${resendCooldown}s`
                : "Resend verification email"}
          </Button>
          <Button type="button" variant="ghost" onClick={resetForm}>
            Register another email
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 border-t border-border pt-5">
      <div className="rounded-md border border-primary/25 bg-accent-subtle p-3.5 text-xs leading-relaxed text-foreground">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            {config.institution_name ?? "CampusGuard Evaluation University"}
          </p>
          <Badge variant="default">Student evaluation access</Badge>
        </div>
        <p className="mt-1 text-muted-foreground">
          Register with any personal Gmail, Outlook, or email inbox to verify real
          email onboarding and persistent student incident and scan workflows.
          Attachments remain disabled and external LLM calls stay disabled by default.
        </p>
      </div>

      <BackendStartupBanner wakeState={wakeState} onRetry={onRetryConfig} />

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

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldWrapper
            id="eval-fullname"
            label="Full Name"
            error={errors.fullName}
          >
            <Input
              id="eval-fullname"
              placeholder="Jordan Patel"
              value={form.fullName}
              aria-invalid={Boolean(errors.fullName)}
              onChange={(e) => updateField("fullName", e.target.value)}
            />
          </FieldWrapper>

          <FieldWrapper
            id="eval-email"
            label="Personal Email Address"
            error={errors.email}
            hint="Use Gmail, Outlook, or your personal evaluation inbox."
          >
            <Input
              id="eval-email"
              type="email"
              autoComplete="email"
              placeholder="judge.name@gmail.com"
              value={form.email}
              aria-invalid={Boolean(errors.email)}
              onChange={(e) => updateField("email", e.target.value)}
            />
          </FieldWrapper>

          <div className="sm:col-span-2">
            <FieldWrapper
              id="eval-department"
              label="Department"
              error={errors.departmentId}
              hint="Your account will be provisioned inside the isolated evaluation environment."
            >
              <ControlledSelect
                id="eval-department"
                placeholder="Select department"
                value={form.departmentId}
                options={departmentOptions}
                invalid={Boolean(errors.departmentId)}
                onChange={(val) => updateField("departmentId", val)}
              />
            </FieldWrapper>
          </div>

          <FieldWrapper
            id="eval-password"
            label="Password"
            error={errors.password}
            hint={`Minimum ${MIN_PASSWORD_LENGTH} characters with at least one letter and one number.`}
          >
            <PasswordInput
              id="eval-password"
              autoComplete="new-password"
              placeholder="Min. 10 chars with letter and number"
              value={form.password}
              aria-invalid={Boolean(errors.password)}
              onChange={(e) => updateField("password", e.target.value)}
            />
            <PasswordStrengthMeter password={form.password} />
          </FieldWrapper>

          <FieldWrapper
            id="eval-confirm-password"
            label="Confirm Password"
            error={errors.confirmPassword}
          >
            <PasswordInput
              id="eval-confirm-password"
              autoComplete="new-password"
              placeholder="Re-enter your password"
              value={form.confirmPassword}
              aria-invalid={Boolean(errors.confirmPassword)}
              onChange={(e) => updateField("confirmPassword", e.target.value)}
            />
          </FieldWrapper>
        </div>

        <div className="flex flex-col gap-1.5 rounded-md border border-border bg-background p-3.5">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted-foreground">
            <input
              id="eval-notice"
              type="checkbox"
              checked={form.acceptedNotice}
              aria-invalid={Boolean(errors.acceptedNotice)}
              onChange={(e) => updateField("acceptedNotice", e.target.checked)}
              className="mt-0.5 size-4 rounded border-border bg-surface accent-primary"
            />
            <span>
              I accept the{" "}
              <span className="font-medium text-foreground">
                CampusGuard Hackathon Evaluation Notice
              </span>
              : this creates a student evaluation account in CampusGuard Evaluation
              University only, file attachments are disabled, and synthetic sample
              data should be used during testing (required).
            </span>
          </label>
          {errors.acceptedNotice && (
            <p className="text-xs text-danger">{errors.acceptedNotice}</p>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-muted-foreground">
            Verification required before sign-in. Tokens are hashed and single-use.
          </span>
          <Button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto"
          >
            {submitting ? "Creating evaluation account..." : "Create evaluation account"}
          </Button>
        </div>
      </form>
    </div>
  );
}
