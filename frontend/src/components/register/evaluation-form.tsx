"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { AnimatePresence, motion } from "motion/react";

import { useBackendReadiness } from "@/components/app/backend-startup-banner";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import { CollectionPrivacyNotice } from "@/components/privacy/collection-notice";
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
  type VerificationDeliveryStage,
  registerEvaluationAccount,
  trackVerificationDelivery,
} from "@/lib/api/evaluation";
import { ensureBackendReady, markBackendReady } from "@/lib/api/readiness";
import { errorSlideVariants } from "@/lib/motion";
import {
  hasLetterAndNumber,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
} from "@/lib/validation";

const RESEND_COOLDOWN_SECONDS = 60;

export interface EvaluationFormState {
  fullName: string;
  email: string;
  departmentId: string;
  password: string;
  confirmPassword: string;
  ageGroup: "" | "adult" | "minor";
  guardianConsentConfirmed: boolean;
  guardianEmail: string;
  acceptedNotice: boolean;
  aiRedactedLlmConsent: boolean;
  optionalAnalyticsConsent: boolean;
}

type EvaluationField = keyof EvaluationFormState;
type EvaluationErrors = Partial<Record<EvaluationField, string>>;

export const INITIAL_EVAL_FORM: EvaluationFormState = {
  fullName: "",
  email: "",
  departmentId: "",
  password: "",
  confirmPassword: "",
  ageGroup: "",
  guardianConsentConfirmed: false,
  guardianEmail: "",
  acceptedNotice: false,
  aiRedactedLlmConsent: false,
  optionalAnalyticsConsent: false,
};

const BACKEND_FIELD_MAP: Record<string, EvaluationField> = {
  full_name: "fullName",
  email: "email",
  department_id: "departmentId",
  password: "password",
  confirm_password: "confirmPassword",
  accepted_notice: "acceptedNotice",
  guardian_consent_confirmed: "guardianConsentConfirmed",
  guardian_email: "guardianEmail",
};

interface EvaluationSignupPanelProps {
  config: EvaluationConfigResponse | null;
  configLoading: boolean;
  configError: string | null;
  onRetryConfig: () => void;
  form?: EvaluationFormState;
  onFormChange?: Dispatch<SetStateAction<EvaluationFormState>>;
}

export function EvaluationSignupPanel({
  config,
  configLoading,
  configError,
  onRetryConfig,
  form: controlledForm,
  onFormChange,
}: EvaluationSignupPanelProps) {
  const prefersReduced = useSafeReducedMotion();
  const [internalForm, setInternalForm] =
    useState<EvaluationFormState>(INITIAL_EVAL_FORM);
  const form = controlledForm ?? internalForm;
  const setForm = onFormChange ?? setInternalForm;
  const [errors, setErrors] = useState<EvaluationErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<"idle" | "creating" | "preparing">("idle");
  const [deliveryOutcome, setDeliveryOutcome] =
    useState<VerificationDeliveryStage>("sent");
  const deliveryAbortRef = useRef<AbortController | null>(null);

  const [submittedEmail, setSubmittedEmail] = useState("");
  const [submittedResult, setSubmittedResult] =
    useState<EvaluationRegisterResponse | null>(null);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const wakeState = useBackendReadiness();

  useEffect(() => {
    return () => {
      deliveryAbortRef.current?.abort();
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
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "ageGroup" && value === "minor") {
        next.aiRedactedLlmConsent = false;
        next.optionalAnalyticsConsent = false;
      }
      if (field === "ageGroup" && value === "adult") {
        next.guardianConsentConfirmed = false;
        next.guardianEmail = "";
      }
      return next;
    });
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
      next.departmentId =
        configLoading && !config
          ? "Evaluation departments are still loading. Wait a moment before submitting."
          : "Select an evaluation department.";
    }
    if (!form.ageGroup) {
      next.ageGroup = "Select your age confirmation to apply appropriate safeguards.";
    }
    if (form.ageGroup === "minor") {
      if (!form.guardianConsentConfirmed) {
        next.guardianConsentConfirmed =
          "Parent or legal guardian consent confirmation is required for users under 18.";
      }
      if (form.guardianEmail.trim() && !isValidEmail(form.guardianEmail)) {
        next.guardianEmail = "Enter a valid parent or guardian email address.";
      }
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
        "Please acknowledge the evaluation and privacy notice before continuing.";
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
    const isMinor = form.ageGroup === "minor";
    setSubmitting(true);
    setSubmitStage("creating");
    deliveryAbortRef.current?.abort();
    const deliveryController = new AbortController();
    deliveryAbortRef.current = deliveryController;

    try {
      const response = await registerEvaluationAccount({
        full_name: form.fullName.trim(),
        email: normalizedEmail,
        department_id: form.departmentId,
        password: form.password,
        confirm_password: form.confirmPassword,
        accepted_notice: form.acceptedNotice,
        ai_redacted_llm_consent: isMinor ? false : form.aiRedactedLlmConsent,
        optional_analytics_consent: isMinor ? false : form.optionalAnalyticsConsent,
        is_minor: isMinor,
        guardian_consent_confirmed: isMinor ? form.guardianConsentConfirmed : false,
        guardian_email:
          isMinor && form.guardianEmail.trim()
            ? form.guardianEmail.trim().toLowerCase()
            : null,
      });

      const stageResult = await trackVerificationDelivery(
        response,
        (stage) => {
          if (stage === "preparing") {
            setSubmitStage("preparing");
          }
        },
        deliveryController.signal,
      );

      setSubmittedEmail(normalizedEmail);
      setSubmittedResult(response);
      setDeliveryOutcome(stageResult);
      setResendCooldown(
        stageResult === "sent"
          ? RESEND_COOLDOWN_SECONDS
          : stageResult === "pending_unknown"
            ? 15
            : 0,
      );
      markBackendReady();
      setForm((prev) => ({
        ...prev,
        password: "",
        confirmPassword: "",
      }));
    } catch (err) {
      if (isTransientError(err)) {
        // Keep form values in memory, never auto-replay POST signup, and show only
        // the unified BackendStartupBanner ("Connecting to CampusGuard").
        setServerError(null);
        void ensureBackendReady({ force: true });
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
      setSubmitStage("idle");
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
    deliveryAbortRef.current?.abort();
    setSubmittedResult(null);
    setSubmittedEmail("");
    setDeliveryOutcome("sent");
    setSubmitStage("idle");
    setResendNotice(null);
    setResendError(null);
    setResendCooldown(0);
    setForm(INITIAL_EVAL_FORM);
    setErrors({});
    setServerError(null);
  };

  if (config && !config.enabled) {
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
            Explore the interactive demo without creating an account
          </Link>
        </div>
      </div>
    );
  }

  if (submittedResult) {
    const emailFailed = deliveryOutcome === "failed";
    const emailQueuedUncertain = deliveryOutcome === "pending_unknown";
    return (
      <div className="flex flex-col gap-4 rounded-md border border-border bg-background p-5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">
            {emailFailed
              ? "Your account was created, but email delivery needs attention"
              : emailQueuedUncertain
                ? "Your account has been created"
                : "Your account has been created. Check your email to verify your account."}
          </h2>
          <Badge variant={emailFailed ? "destructive" : "warning"}>
            Status: {submittedResult.status}
          </Badge>
        </div>

        <p className="text-sm text-muted-foreground">{submittedResult.message}</p>

        {emailFailed ? (
          <div
            role="alert"
            className="rounded-md border border-danger/30 bg-danger-subtle p-3.5 text-xs leading-relaxed text-danger"
          >
            <p className="mb-1.5 font-semibold">
              We could not confirm delivery of the verification email to {submittedEmail}.
            </p>
            <p className="text-foreground">
              Your Student evaluation account is saved in{" "}
              <span className="font-medium">
                {config?.institution_name ?? "CampusGuard Evaluation University"}
              </span>
              . Click <span className="font-medium">Resend verification email</span> below
              to dispatch a new single-use verification link, or check that the email
              address has no typos.
            </p>
          </div>
        ) : emailQueuedUncertain ? (
          <div
            role="status"
            className="rounded-md border border-warning/30 bg-warning-subtle p-3.5 text-xs leading-relaxed text-foreground"
          >
            <p className="mb-1.5 font-medium">
              Verification email queued for: {submittedEmail}
            </p>
            <p className="text-muted-foreground">
              Our email provider is taking a little longer than usual. Check your inbox and
              spam folder in 1 to 2 minutes, or request a fresh link below.
            </p>
          </div>
        ) : (
          <div className="rounded-md border border-border bg-surface p-3.5 text-xs leading-relaxed text-muted-foreground">
            <p className="mb-1.5 font-medium text-foreground">
              Verification email sent to: {submittedEmail}
            </p>
            <p>
              Open the single-use verification link in your inbox to activate your
              student evaluation account in{" "}
              <span className="font-medium text-foreground">
                {config?.institution_name ?? "CampusGuard Evaluation University"}
              </span>
              .
            </p>
            <p className="mt-2">
              Check your spam or promotions folder if you do not see the email within a
              minute, or request a new link below.
            </p>
          </div>
        )}

        {resendNotice && <p className="text-xs text-success">{resendNotice}</p>}
        {resendError && <p className="text-xs text-danger">{resendError}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <Link href="/login" className={buttonVariants({ variant: "default" })}>
            Continue to sign in
          </Link>
          <Button
            type="button"
            variant={emailFailed ? "default" : "outline"}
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
            {config?.institution_name ?? "CampusGuard Evaluation University"}
          </p>
          <Badge variant="default">Verified Student evaluation access</Badge>
        </div>
        <p className="mt-1 text-muted-foreground">
          Personal email registration creates a persistent{" "}
          <span className="font-medium text-foreground">Student</span> evaluation
          account verified via your Gmail or Outlook inbox. Want to inspect{" "}
          <span className="font-medium text-foreground">Faculty</span> or{" "}
          <span className="font-medium text-foreground">Administrator</span> modules?
          Use the instant interactive demo buttons above without an institutional
          domain. Attachments and external LLM calls stay disabled by default.
        </p>
      </div>

      {!config &&
        configError &&
        wakeState.status !== "connecting" &&
        wakeState.status !== "offline" &&
        wakeState.status !== "unavailable" && (
          <div
            role="alert"
            className="flex flex-col justify-between gap-3 rounded-md border border-danger/30 bg-danger-subtle p-3.5 text-sm sm:flex-row sm:items-center"
          >
            <div className="space-y-1">
              <p className="text-danger">{configError}</p>
              <p className="text-xs text-muted-foreground">
                Your entered form details remain preserved. Retry loading departments or try the interactive demo above.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetryConfig}
              className="shrink-0"
            >
              Retry loading departments
            </Button>
          </div>
        )}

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
              hint={
                configLoading && departmentOptions.length === 0
                  ? "Loading evaluation departments from the security service — you can fill in your details while this finishes."
                  : configError && departmentOptions.length === 0
                    ? "Retry loading departments above so you can select an evaluation department."
                    : "Your verified Student account will be provisioned inside the isolated evaluation environment."
              }
            >
              <ControlledSelect
                id="eval-department"
                placeholder={
                  configLoading && departmentOptions.length === 0
                    ? "Loading departments..."
                    : "Select department"
                }
                value={form.departmentId}
                options={departmentOptions}
                disabled={configLoading && departmentOptions.length === 0}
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

        <div className="sm:col-span-2 space-y-3 rounded-md border border-border bg-background p-3.5">
          <p className="text-xs font-semibold text-foreground">
            Age confirmation and under-18 protection
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Evaluation age confirmation">
            <button
              type="button"
              role="radio"
              aria-checked={form.ageGroup === "adult"}
              onClick={() => updateField("ageGroup", "adult")}
              className={`rounded-md border px-3 py-2 text-left text-xs transition-colors duration-150 ${
                form.ageGroup === "adult"
                  ? "border-primary bg-primary-tint font-medium text-foreground"
                  : "border-border bg-surface text-muted-foreground hover:border-primary/40"
              }`}
            >
              I am 18 years or older
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={form.ageGroup === "minor"}
              onClick={() => updateField("ageGroup", "minor")}
              className={`rounded-md border px-3 py-2 text-left text-xs transition-colors duration-150 ${
                form.ageGroup === "minor"
                  ? "border-primary bg-primary-tint font-medium text-foreground"
                  : "border-border bg-surface text-muted-foreground hover:border-primary/40"
              }`}
            >
              I am under 18 (applies guardian &amp; child protections)
            </button>
          </div>
          {errors.ageGroup && (
            <p className="text-xs text-danger">{errors.ageGroup}</p>
          )}

          {form.ageGroup === "minor" && (
            <div className="space-y-3 rounded-md border border-primary/25 bg-primary-tint/50 p-3 text-xs">
              <p className="font-medium text-foreground">
                Under-18 protection safeguards active: optional external AI sharing and
                optional tracking are disabled automatically.
              </p>
              <label className="flex cursor-pointer items-start gap-2.5 text-muted-foreground">
                <input
                  id="eval-guardian-consent"
                  type="checkbox"
                  checked={form.guardianConsentConfirmed}
                  aria-invalid={Boolean(errors.guardianConsentConfirmed)}
                  onChange={(e) =>
                    updateField("guardianConsentConfirmed", e.target.checked)
                  }
                  className="mt-0.5 size-4 rounded border-border accent-primary"
                />
                <span>
                  I declare that parent or legal guardian consent has been granted
                  for this student evaluation account (recorded as a self-attested
                  declaration only; not independently identity-verified in prototype)
                  (required).
                </span>
              </label>
              {errors.guardianConsentConfirmed && (
                <p className="text-xs text-danger">
                  {errors.guardianConsentConfirmed}
                </p>
              )}
              <FieldWrapper
                id="eval-guardian-email"
                label="Parent or guardian email"
                optional
                error={errors.guardianEmail}
              >
                <Input
                  id="eval-guardian-email"
                  type="email"
                  placeholder="guardian@example.test"
                  value={form.guardianEmail}
                  onChange={(e) => updateField("guardianEmail", e.target.value)}
                />
              </FieldWrapper>
            </div>
          )}
        </div>

        <CollectionPrivacyNotice
          title="Privacy notice at collection"
          purpose="Personal evaluation accounts collect only your name, email, department, and hashed password to verify inbox delivery and isolate evaluation tests."
          retention="You can export your data, withdraw consent, or erase this evaluation account anytime from Profile."
        />

        <div className="flex flex-col gap-3 rounded-md border border-border bg-background p-3.5">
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
              <Link href="/privacy" className="font-medium text-primary hover:underline">
                {`${""}`}Privacy Notice
              </Link>{" "}
              and{" "}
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

          {form.ageGroup !== "minor" ? (
            <div className="space-y-2 border-t border-border pt-2.5">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted-foreground">
                <input
                  id="eval-ai-consent"
                  type="checkbox"
                  checked={form.aiRedactedLlmConsent}
                  onChange={(e) =>
                    updateField("aiRedactedLlmConsent", e.target.checked)
                  }
                  className="mt-0.5 size-4 rounded border-border bg-surface accent-primary"
                />
                <span>
                  Optional: Allow PII-redacted external AI explanations for my scans
                  (unchecked by default; local templates run otherwise).
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted-foreground">
                <input
                  id="eval-analytics-consent"
                  type="checkbox"
                  checked={form.optionalAnalyticsConsent}
                  onChange={(e) =>
                    updateField("optionalAnalyticsConsent", e.target.checked)
                  }
                  className="mt-0.5 size-4 rounded border-border bg-surface accent-primary"
                />
                <span>
                  Optional: Allow aggregated usability analytics (unchecked by default; no
                  ad tracking).
                </span>
              </label>
            </div>
          ) : (
            <p className="border-t border-border pt-2 text-xs text-muted-foreground">
              Optional external AI and optional tracking are disabled for under-18 accounts.
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <span
            role={submitStage !== "idle" ? "status" : undefined}
            aria-live={submitStage !== "idle" ? "polite" : undefined}
            className="text-xs text-muted-foreground"
          >
            {submitStage === "creating"
              ? "Creating your account..."
              : submitStage === "preparing"
                ? "Preparing email verification..."
                : "Verification required before sign-in. Tokens are hashed and single-use."}
          </span>
          <Button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto"
          >
            {submitStage === "creating"
              ? "Creating your account..."
              : submitStage === "preparing"
                ? "Preparing email verification..."
                : "Create evaluation account"}
          </Button>
        </div>
      </form>
    </div>
  );
}
