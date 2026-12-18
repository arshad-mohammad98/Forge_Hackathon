"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";

import { BackendStartupBanner } from "@/components/app/backend-startup-banner";
import { SiteShell } from "@/components/layout/site-shell";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import { EvaluationSignupPanel } from "@/components/register/evaluation-form";
import {
  ControlledSelect,
  FieldWrapper,
  PasswordStrengthMeter,
  type SelectOption,
} from "@/components/register/form-controls";
import {
  RoleCards,
  type RegistrationRole,
} from "@/components/register/role-cards";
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
import { PasswordInput } from "@/components/ui/password-input";
import { ApiError, apiFetch, isTransientError } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import {
  type EvaluationConfigResponse,
  getEvaluationConfig,
} from "@/lib/api/evaluation";
import {
  fetchWithColdStartRecovery,
  INITIAL_WAKE_STATE,
  waitForBackendReady,
  type BackendWakeState,
} from "@/lib/api/readiness";
import { BRAND_NAME } from "@/lib/brand";
import { BASE_TRANSITION, errorSlideVariants } from "@/lib/motion";
import {
  FACULTY_DESIGNATIONS,
  STUDENT_SEMESTERS,
  STUDENT_YEARS,
} from "@/lib/mock-data";
import {
  hasLetterAndNumber,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  validateProfileImage,
} from "@/lib/validation";

interface InstitutionOption {
  id: string;
  name: string;
  code: string;
}

interface DepartmentOption {
  id: string;
  institution_id: string;
  name: string;
}

interface RegisterApiResponse {
  message: string;
  status: string;
  role: RegistrationRole;
}

interface RegisterFormState {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  institutionId: string;
  departmentId: string;
  studentId: string;
  courseDegree: string;
  currentYear: string;
  semester: string;
  employeeId: string;
  facultyDesignation: string;
  adminDesignation: string;
  phone: string;
  profilePictureName: string;
  adminInvitationCode: string;
  acceptedTerms: boolean;
}

type FormErrors = Partial<Record<keyof RegisterFormState | "profilePicture", string>>;

const INITIAL_FORM_STATE: RegisterFormState = {
  fullName: "",
  email: "",
  password: "",
  confirmPassword: "",
  institutionId: "",
  departmentId: "",
  studentId: "",
  courseDegree: "",
  currentYear: "",
  semester: "",
  employeeId: "",
  facultyDesignation: "",
  adminDesignation: "",
  phone: "",
  profilePictureName: "",
  adminInvitationCode: "",
  acceptedTerms: false,
};

function mapBackendFieldErrors(
  fieldErrors: Record<string, string>,
  role: RegistrationRole,
): FormErrors {
  const mapped: FormErrors = {};
  const fieldMap: Record<string, keyof FormErrors> = {
    full_name: "fullName",
    email: "email",
    password: "password",
    confirm_password: "confirmPassword",
    institution_id: "institutionId",
    department_id: "departmentId",
    enrollment_number: "studentId",
    course: "courseDegree",
    current_year: "currentYear",
    semester: "semester",
    employee_id: "employeeId",
    designation: role === "admin" ? "adminDesignation" : "facultyDesignation",
    invitation_code: "adminInvitationCode",
    phone: "phone",
    terms_accepted: "acceptedTerms",
  };

  for (const [key, message] of Object.entries(fieldErrors)) {
    const target = fieldMap[key];
    if (target) {
      mapped[target] = message;
    }
  }
  return mapped;
}

type AccountRegistrationMode = "institutional" | "evaluation";

const RESEND_COOLDOWN_SECONDS = 60;

function RegisterContent() {
  const searchParams = useSearchParams();
  const initialModeParam = searchParams.get("mode")?.trim().toLowerCase();
  const prefersReduced = useSafeReducedMotion();
  const [accountMode, setAccountMode] = useState<AccountRegistrationMode>(
    initialModeParam === "evaluation" ? "evaluation" : "institutional",
  );
  const [evalConfig, setEvalConfig] =
    useState<EvaluationConfigResponse | null>(null);
  const [evalConfigLoading, setEvalConfigLoading] = useState(true);
  const [evalConfigError, setEvalConfigError] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<RegistrationRole | null>(
    null,
  );
  const [form, setForm] = useState<RegisterFormState>(INITIAL_FORM_STATE);
  const [errors, setErrors] = useState<FormErrors>({});
  const [profilePictureError, setProfilePictureError] = useState<string | null>(
    null,
  );

  const [institutions, setInstitutions] = useState<InstitutionOption[]>([]);
  const [institutionsLoading, setInstitutionsLoading] = useState(true);
  const [institutionsError, setInstitutionsError] = useState<string | null>(
    null,
  );

  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [departmentsError, setDepartmentsError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] =
    useState<RegisterApiResponse | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string>("");
  const [resendingVerification, setResendingVerification] = useState(false);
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

  const handleRetryEvaluationConfig = async () => {
    setEvalConfigLoading(true);
    setEvalConfigError(null);
    try {
      const cfg = await fetchWithColdStartRecovery(() => getEvaluationConfig());
      setEvalConfig(cfg);
    } catch (err) {
      setEvalConfigError(
        formatApiError(
          err,
          "Unable to load personal-email evaluation availability right now.",
        ),
      );
    } finally {
      setEvalConfigLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => getEvaluationConfig(controller.signal), {
      signal: controller.signal,
    })
      .then((cfg) => {
        if (!controller.signal.aborted) {
          setEvalConfig(cfg);
          setEvalConfigError(null);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setEvalConfigError(
            formatApiError(
              err,
              "Unable to load personal-email evaluation availability right now.",
            ),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setEvalConfigLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  const fetchInstitutions = () =>
    apiFetch<InstitutionOption[]>("/api/institutions", {
      skipAuth: true,
      skipAuthRedirect: true,
    });

  const handleRetryInstitutions = async () => {
    wakeAbortRef.current?.abort();
    const controller = new AbortController();
    wakeAbortRef.current = controller;
    setInstitutionsLoading(true);
    setInstitutionsError(null);
    setWakeState(INITIAL_WAKE_STATE);
    try {
      const data = await fetchWithColdStartRecovery(fetchInstitutions, {
        onProgress: setWakeState,
        signal: controller.signal,
      });
      setInstitutions(data);
      setWakeState(INITIAL_WAKE_STATE);
    } catch (err) {
      setInstitutionsError(
        formatApiError(
          err,
          "Unable to load active institutions right now. Please try again.",
        ),
      );
    } finally {
      setInstitutionsLoading(false);
    }
  };

  const handleRetryDepartments = async () => {
    if (!form.institutionId) return;
    setDepartmentsLoading(true);
    setDepartmentsError(null);
    try {
      const data = await fetchWithColdStartRecovery(
        () =>
          apiFetch<DepartmentOption[]>(
            `/api/institutions/${form.institutionId}/departments`,
            {
              skipAuth: true,
              skipAuthRedirect: true,
            },
          ),
        { onProgress: setWakeState },
      );
      setDepartments(data);
      setWakeState(INITIAL_WAKE_STATE);
    } catch (err) {
      setDepartments([]);
      setDepartmentsError(
        formatApiError(
          err,
          "Unable to load departments for this institution. Please retry.",
        ),
      );
    } finally {
      setDepartmentsLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchWithColdStartRecovery(fetchInstitutions, {
      onProgress: (state) => {
        if (!controller.signal.aborted) {
          setWakeState(state);
        }
      },
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setInstitutions(data);
          setInstitutionsError(null);
          setWakeState(INITIAL_WAKE_STATE);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setInstitutionsError(
            formatApiError(
              err,
              "Unable to load active institutions right now. Please try again.",
            ),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setInstitutionsLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!form.institutionId) {
      return;
    }

    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () =>
        apiFetch<DepartmentOption[]>(
          `/api/institutions/${form.institutionId}/departments`,
          {
            skipAuth: true,
            skipAuthRedirect: true,
            signal: controller.signal,
          },
        ),
      {
        onProgress: (state) => {
          if (!controller.signal.aborted) {
            setWakeState(state);
          }
        },
        signal: controller.signal,
      },
    )
      .then((data) => {
        if (!controller.signal.aborted) {
          setDepartments(data);
          setDepartmentsError(null);
          setWakeState(INITIAL_WAKE_STATE);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setDepartments([]);
          setDepartmentsError(
            formatApiError(
              err,
              "Unable to load departments for this institution. Please retry.",
            ),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDepartmentsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [form.institutionId]);

  const institutionOptions = useMemo<SelectOption[]>(
    () =>
      institutions.map((inst) => ({
        value: inst.id,
        label: `${inst.name} (${inst.code})`,
      })),
    [institutions],
  );

  const departmentOptions = useMemo<SelectOption[]>(() => {
    if (!form.institutionId) return [];
    return departments.map((dept) => ({
      value: dept.id,
      label: dept.name,
    }));
  }, [departments, form.institutionId]);

  const yearOptions = useMemo<SelectOption[]>(
    () => STUDENT_YEARS.map((item) => ({ value: item, label: item })),
    [],
  );

  const semesterOptions = useMemo<SelectOption[]>(
    () => STUDENT_SEMESTERS.map((item) => ({ value: item, label: item })),
    [],
  );

  const facultyDesignationOptions = useMemo<SelectOption[]>(
    () => FACULTY_DESIGNATIONS.map((item) => ({ value: item, label: item })),
    [],
  );

  const selectedInstitution = useMemo(
    () => institutions.find((item) => item.id === form.institutionId) ?? null,
    [institutions, form.institutionId],
  );

  const updateField = <K extends keyof RegisterFormState>(
    key: K,
    value: RegisterFormState[K],
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "institutionId" && value !== prev.institutionId) {
        next.departmentId = "";
      }
      return next;
    });
    if (key === "institutionId") {
      setDepartments([]);
      setDepartmentsError(null);
      setDepartmentsLoading(Boolean(value));
      setErrors((prev) => ({ ...prev, departmentId: undefined }));
    }
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setServerError(null);
  };

  const handleRoleChange = (role: RegistrationRole) => {
    if (submitting) return;
    setSelectedRole(role);
    setErrors({});
    setServerError(null);
    setSubmittedResult(null);
    setResendNotice(null);
    setResendError(null);
  };

  const validateForm = (role: RegistrationRole): FormErrors => {
    const next: FormErrors = {};

    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      next.fullName = "Full name is required (at least 2 characters).";
    }
    if (!form.email.trim()) {
      next.email = "Institutional email is required.";
    } else if (!isValidEmail(form.email)) {
      next.email = "Enter a valid institutional email address.";
    }
    if (!form.institutionId) {
      next.institutionId = "Select your institution from the directory.";
    }

    if (!form.password) {
      next.password = "Password is required.";
    } else if (form.password.length < MIN_PASSWORD_LENGTH) {
      next.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    } else if (!hasLetterAndNumber(form.password)) {
      next.password = "Password must contain at least one letter and one number.";
    }

    if (!form.confirmPassword) {
      next.confirmPassword = "Please confirm your password.";
    } else if (form.password !== form.confirmPassword) {
      next.confirmPassword = "Passwords do not match.";
    }

    if (profilePictureError) {
      next.profilePicture = profilePictureError;
    }

    if (role === "student") {
      if (!form.studentId.trim() || form.studentId.trim().length < 2) {
        next.studentId = "Student ID / Enrollment Number is required.";
      }
      if (!form.departmentId) {
        next.departmentId = "Select your academic department.";
      }
      if (!form.courseDegree.trim() || form.courseDegree.trim().length < 2) {
        next.courseDegree = "Course / Degree is required.";
      }
      if (!form.currentYear) {
        next.currentYear = "Select your current year.";
      }
      if (!form.semester) {
        next.semester = "Select your current semester.";
      }
      if (!form.acceptedTerms) {
        next.acceptedTerms =
          "You must agree to the Terms and Privacy Policy to register.";
      }
    }

    if (role === "faculty") {
      if (!form.employeeId.trim() || form.employeeId.trim().length < 2) {
        next.employeeId = "Employee ID is required.";
      }
      if (!form.departmentId) {
        next.departmentId = "Select your department.";
      }
      if (!form.facultyDesignation) {
        next.facultyDesignation = "Select your faculty designation.";
      }
    }

    if (role === "admin") {
      if (!form.employeeId.trim() || form.employeeId.trim().length < 2) {
        next.employeeId = "Employee ID is required.";
      }
      if (
        !form.adminDesignation.trim() ||
        form.adminDesignation.trim().length < 2
      ) {
        next.adminDesignation = "Administrator designation is required.";
      }
      if (
        !form.adminInvitationCode.trim() ||
        form.adminInvitationCode.trim().length < 4
      ) {
        next.adminInvitationCode = "A valid Admin Invitation Code is required.";
      }
    }

    return next;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedRole || submitting) return;

    const nextErrors = validateForm(selectedRole);
    setErrors(nextErrors);
    setServerError(null);
    if (Object.keys(nextErrors).length > 0) return;

    const emailNormalized = form.email.trim().toLowerCase();
    const basePayload = {
      full_name: form.fullName.trim(),
      email: emailNormalized,
      password: form.password,
      confirm_password: form.confirmPassword,
      institution_id: form.institutionId,
      phone: form.phone.trim() || null,
    };

    let endpoint = "/api/auth/register/student";
    let payload: Record<string, unknown>;

    if (selectedRole === "student") {
      endpoint = "/api/auth/register/student";
      payload = {
        ...basePayload,
        department_id: form.departmentId,
        enrollment_number: form.studentId.trim(),
        course: form.courseDegree.trim(),
        current_year: form.currentYear,
        semester: form.semester,
        terms_accepted: form.acceptedTerms,
      };
    } else if (selectedRole === "faculty") {
      endpoint = "/api/auth/register/faculty";
      payload = {
        ...basePayload,
        department_id: form.departmentId,
        employee_id: form.employeeId.trim(),
        designation: form.facultyDesignation,
        terms_accepted: form.acceptedTerms,
      };
    } else {
      endpoint = "/api/auth/register/admin";
      payload = {
        ...basePayload,
        department_id: form.departmentId || null,
        employee_id: form.employeeId.trim(),
        designation: form.adminDesignation.trim(),
        invitation_code: form.adminInvitationCode.trim(),
        terms_accepted: form.acceptedTerms,
      };
    }

    setSubmitting(true);
    try {
      const response = await apiFetch<RegisterApiResponse>(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
        skipAuth: true,
        skipAuthRedirect: true,
      });
      setSubmittedEmail(emailNormalized);
      setSubmittedResult(response);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      // Clear sensitive password inputs immediately from state after registration.
      setForm((prev) => ({
        ...prev,
        password: "",
        confirmPassword: "",
        adminInvitationCode: "",
      }));
    } catch (err) {
      if (isTransientError(err)) {
        setServerError(
          "The security service is waking up from inactivity and your registration was not repeated automatically. Wait for readiness below, then submit again.",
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
        const mapped = mapBackendFieldErrors(err.fieldErrors, selectedRole);
        if (Object.keys(mapped).length > 0) {
          setErrors((prev) => ({ ...prev, ...mapped }));
        }
        setServerError(err.detail);
      } else {
        setServerError(
          formatApiError(
            err,
            "Unable to complete registration right now. Check your connection and try again.",
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendAfterRegister = async () => {
    if (!submittedEmail || resendingVerification || resendCooldown > 0) return;
    setResendingVerification(true);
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
          "If an unverified account exists, a fresh verification email has been sent.",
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
      setResendingVerification(false);
    }
  };

  const resetRegistration = () => {
    setSubmittedResult(null);
    setSubmittedEmail("");
    setResendNotice(null);
    setResendError(null);
    setForm(INITIAL_FORM_STATE);
    setDepartments([]);
    setDepartmentsError(null);
    setErrors({});
    setServerError(null);
    setProfilePictureError(null);
  };

  return (
    <motion.section
      data-cg-motion="true"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : BASE_TRANSITION}
      className="mx-auto w-full max-w-[660px] px-4 py-10 sm:py-14"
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
            Create an account
          </h1>
          <CardTitle className="sr-only">Create an account</CardTitle>
          <CardDescription>
            Register using an institutional email for campus access, or register
            with a personal email to explore CampusGuard in a persistent evaluation
            workspace.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Account registration mode">
              <button
                type="button"
                role="radio"
                aria-checked={accountMode === "institutional"}
                onClick={() => setAccountMode("institutional")}
                className={`flex flex-col gap-1 rounded-md border p-3.5 text-left transition-colors duration-150 ${
                  accountMode === "institutional"
                    ? "border-primary bg-accent-subtle shadow-sm"
                    : "border-border bg-surface hover:border-primary/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    Institutional Account
                  </span>
                  <Badge
                    variant={
                      accountMode === "institutional" ? "default" : "secondary"
                    }
                  >
                    Campus domain
                  </Badge>
                </div>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  Students, faculty, and invited administrators using their verified
                  university email.
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={accountMode === "evaluation"}
                onClick={() => setAccountMode("evaluation")}
                className={`flex flex-col gap-1 rounded-md border p-3.5 text-left transition-colors duration-150 ${
                  accountMode === "evaluation"
                    ? "border-primary bg-accent-subtle shadow-sm"
                    : "border-border bg-surface hover:border-primary/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    Personal Email — Explore CampusGuard
                  </span>
                  <Badge
                    variant={
                      accountMode === "evaluation" ? "default" : "secondary"
                    }
                  >
                    {evalConfig?.enabled ? "Open" : "Config gated"}
                  </Badge>
                </div>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  Evaluate onboarding, email verification, incident submission, and AI
                  scans with Gmail or Outlook.
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">
                Prefer instant access without registering or verifying an email?
              </span>
              <Link
                href="/demo"
                className="font-medium text-primary hover:underline"
              >
                Just exploring? Try the interactive demo.
              </Link>
            </div>
          </div>

          {accountMode === "evaluation" ? (
            <EvaluationSignupPanel
              config={evalConfig}
              configLoading={evalConfigLoading}
              configError={evalConfigError}
              onRetryConfig={() => void handleRetryEvaluationConfig()}
            />
          ) : (
            <>
              <div>
                <p className="mb-2 text-sm font-medium text-foreground">Role</p>
                <RoleCards
                  selectedRole={selectedRole}
                  onSelectRole={handleRoleChange}
                />
              </div>

            <BackendStartupBanner
              wakeState={wakeState}
              onRetry={() => void handleRetryInstitutions()}
            />

            {institutionsError && (
              <div
                role="alert"
                className="flex flex-col justify-between gap-3 rounded-md border border-danger/30 bg-danger-subtle p-3.5 text-sm sm:flex-row sm:items-center"
              >
                <span className="text-danger">{institutionsError}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleRetryInstitutions()}
                  className="shrink-0"
                >
                  Retry loading institutions
                </Button>
              </div>
            )}

            {!selectedRole && (
              <div className="rounded-md border border-border bg-background p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  Select a role above to continue
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Student, Faculty, and Administrator accounts follow separate
                  verification and approval workflows.
                </p>
              </div>
            )}

            {selectedRole && submittedResult && (
              <div className="flex flex-col gap-4 rounded-md border border-border bg-background p-5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">
                    Check your email to verify your account
                  </h2>
                  <Badge
                    variant={
                      submittedResult.status === "active"
                        ? "success"
                        : "warning"
                    }
                  >
                    Status: {submittedResult.status}
                  </Badge>
                </div>

                <p className="text-sm text-muted-foreground">
                  {submittedResult.message}
                </p>

                <div className="rounded-md border border-border bg-surface p-3.5 text-xs leading-relaxed text-muted-foreground">
                  <p className="mb-1.5 font-medium text-foreground">
                    Verification target: {submittedEmail}
                  </p>
                  {submittedResult.role === "student" && (
                    <p>
                      Next step: open your verification link. Once verified,
                      your student account becomes active and you can sign in.
                    </p>
                  )}
                  {submittedResult.role === "faculty" && (
                    <p>
                      Next step: open your verification link. Verified faculty
                      accounts move to pending approval until reviewed by an
                      institution administrator.
                    </p>
                  )}
                  {submittedResult.role === "admin" && (
                    <p>
                      Next step: open your verification link. Your administrator
                      invitation is marked as used, and your account awaits
                      platform review.
                    </p>
                  )}
                  <p className="mt-2">
                    Did not receive the email? Check your spam folder or request
                    another verification email below.
                  </p>
                </div>

                {resendNotice && (
                  <p className="text-xs text-success">{resendNotice}</p>
                )}
                {resendError && (
                  <p className="text-xs text-danger">{resendError}</p>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href="/login"
                    className={buttonVariants({ variant: "default" })}
                  >
                    Continue to sign in
                  </Link>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={resendingVerification || resendCooldown > 0}
                    onClick={() => void handleResendAfterRegister()}
                  >
                    {resendingVerification
                      ? "Sending link..."
                      : resendCooldown > 0
                        ? `Resend available in ${resendCooldown}s`
                        : "Resend verification email"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={resetRegistration}
                  >
                    Register another account
                  </Button>
                </div>
              </div>
            )}

            {selectedRole && !submittedResult && (
              <div className="flex flex-col gap-5 border-t border-border pt-5">
                <div>
                  <h2 className="text-base font-semibold capitalize text-foreground">
                    {selectedRole} registration details
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {selectedRole === "student" &&
                      "Register with your college email, enrollment ID, and academic details."}
                    {selectedRole === "faculty" &&
                      "Register with your official faculty email and employee ID for administrator review."}
                    {selectedRole === "admin" &&
                      "Register an institution administrator account using a one-time invitation code."}
                  </p>
                </div>

                {selectedRole === "admin" && (
                  <div
                    role="note"
                    className="rounded-md border border-border bg-background p-3.5 text-sm"
                  >
                    <p className="font-medium text-foreground">
                      Administrator access is by invitation only.
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Obtain a one-time invitation code for your institution
                      before submitting this form.
                    </p>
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

                <form
                  onSubmit={handleSubmit}
                  noValidate
                  className="flex flex-col gap-5"
                >
                <div className="grid gap-4 sm:grid-cols-2">
                  <FieldWrapper
                    id="reg-fullname"
                    label="Full Name"
                    error={errors.fullName}
                  >
                    <Input
                      id="reg-fullname"
                      placeholder="Alex Rivera"
                      value={form.fullName}
                      aria-invalid={Boolean(errors.fullName)}
                      onChange={(e) => updateField("fullName", e.target.value)}
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    id="reg-email"
                    label={
                      selectedRole === "student"
                        ? "College Email"
                        : selectedRole === "faculty"
                          ? "Official College Email"
                          : "Official Email"
                    }
                    error={errors.email}
                  >
                    <Input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      placeholder="name@demo-it.edu"
                      value={form.email}
                      aria-invalid={Boolean(errors.email)}
                      onChange={(e) => updateField("email", e.target.value)}
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    id="reg-institution"
                    label="Institution"
                    error={errors.institutionId}
                    hint={
                      institutionsLoading
                        ? "Loading active institutions..."
                        : institutionsError
                          ? "Retry loading the institution list above."
                          : institutions.length === 0
                            ? "No active institutions are available yet."
                            : selectedInstitution
                              ? `Code: ${selectedInstitution.code} · Email domain must match this institution.`
                              : "Select an active institution from the directory."
                    }
                  >
                    <ControlledSelect
                      id="reg-institution"
                      placeholder={
                        institutionsLoading
                          ? "Loading institutions..."
                          : institutions.length === 0
                            ? "No institutions available"
                            : "Select institution"
                      }
                      value={form.institutionId}
                      options={institutionOptions}
                      invalid={Boolean(errors.institutionId)}
                      onChange={(val) => updateField("institutionId", val)}
                    />
                  </FieldWrapper>

                  {selectedRole === "student" ? (
                    <FieldWrapper
                      id="reg-student-id"
                      label="Student ID / Enrollment Number"
                      error={errors.studentId}
                    >
                      <Input
                        id="reg-student-id"
                        placeholder="ENR-2026-0412"
                        value={form.studentId}
                        aria-invalid={Boolean(errors.studentId)}
                        onChange={(e) =>
                          updateField("studentId", e.target.value)
                        }
                      />
                    </FieldWrapper>
                  ) : (
                    <FieldWrapper
                      id="reg-employee-id"
                      label="Employee ID"
                      error={errors.employeeId}
                    >
                      <Input
                        id="reg-employee-id"
                        placeholder="EMP-1084"
                        value={form.employeeId}
                        aria-invalid={Boolean(errors.employeeId)}
                        onChange={(e) =>
                          updateField("employeeId", e.target.value)
                        }
                      />
                    </FieldWrapper>
                  )}

                  <FieldWrapper
                    id="reg-department"
                    label="Department"
                    optional={selectedRole === "admin"}
                    error={errors.departmentId || departmentsError || undefined}
                    hint={
                      !form.institutionId
                        ? "Select an institution first."
                        : departmentsLoading
                          ? "Loading departments..."
                          : departments.length === 0
                            ? "No departments found for this institution yet."
                            : undefined
                    }
                  >
                    <ControlledSelect
                      id="reg-department"
                      placeholder={
                        !form.institutionId
                          ? "Select institution first"
                          : departmentsLoading
                            ? "Loading departments..."
                            : departments.length === 0
                              ? "No departments available"
                              : "Select department"
                      }
                      value={form.departmentId}
                      options={departmentOptions}
                      invalid={Boolean(errors.departmentId || departmentsError)}
                      onChange={(val) => updateField("departmentId", val)}
                    />
                    {departmentsError && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void handleRetryDepartments()}
                        className="mt-1 w-fit"
                      >
                        Retry loading departments
                      </Button>
                    )}
                  </FieldWrapper>

                  {selectedRole === "student" && (
                    <>
                      <FieldWrapper
                        id="reg-course"
                        label="Course / Degree"
                        error={errors.courseDegree}
                      >
                        <Input
                          id="reg-course"
                          placeholder="B.Tech Computer Science"
                          value={form.courseDegree}
                          aria-invalid={Boolean(errors.courseDegree)}
                          onChange={(e) =>
                            updateField("courseDegree", e.target.value)
                          }
                        />
                      </FieldWrapper>

                      <FieldWrapper
                        id="reg-year"
                        label="Current Year"
                        error={errors.currentYear}
                      >
                        <ControlledSelect
                          id="reg-year"
                          placeholder="Select year"
                          value={form.currentYear}
                          options={yearOptions}
                          invalid={Boolean(errors.currentYear)}
                          onChange={(val) => updateField("currentYear", val)}
                        />
                      </FieldWrapper>

                      <FieldWrapper
                        id="reg-semester"
                        label="Semester"
                        error={errors.semester}
                      >
                        <ControlledSelect
                          id="reg-semester"
                          placeholder="Select semester"
                          value={form.semester}
                          options={semesterOptions}
                          invalid={Boolean(errors.semester)}
                          onChange={(val) => updateField("semester", val)}
                        />
                      </FieldWrapper>
                    </>
                  )}

                  {selectedRole === "faculty" && (
                    <FieldWrapper
                      id="reg-faculty-designation"
                      label="Designation"
                      error={errors.facultyDesignation}
                    >
                      <ControlledSelect
                        id="reg-faculty-designation"
                        placeholder="Select designation"
                        value={form.facultyDesignation}
                        options={facultyDesignationOptions}
                        invalid={Boolean(errors.facultyDesignation)}
                        onChange={(val) =>
                          updateField("facultyDesignation", val)
                        }
                      />
                    </FieldWrapper>
                  )}

                  {selectedRole === "admin" && (
                    <>
                      <FieldWrapper
                        id="reg-admin-designation"
                        label="Designation"
                        error={errors.adminDesignation}
                      >
                        <Input
                          id="reg-admin-designation"
                          placeholder="Campus Security Administrator"
                          value={form.adminDesignation}
                          aria-invalid={Boolean(errors.adminDesignation)}
                          onChange={(e) =>
                            updateField("adminDesignation", e.target.value)
                          }
                        />
                      </FieldWrapper>

                      <FieldWrapper
                        id="reg-invite-code"
                        label="Admin Invitation Code"
                        error={errors.adminInvitationCode}
                      >
                        <Input
                          id="reg-invite-code"
                          placeholder="Paste invitation code"
                          value={form.adminInvitationCode}
                          aria-invalid={Boolean(errors.adminInvitationCode)}
                          onChange={(e) =>
                            updateField("adminInvitationCode", e.target.value)
                          }
                        />
                      </FieldWrapper>
                    </>
                  )}

                  <FieldWrapper
                    id="reg-phone"
                    label={selectedRole === "admin" ? "Contact Number" : "Phone"}
                    optional
                    error={errors.phone}
                  >
                    <Input
                      id="reg-phone"
                      type="tel"
                      placeholder="+1 (555) 010-9988"
                      value={form.phone}
                      onChange={(e) => updateField("phone", e.target.value)}
                    />
                  </FieldWrapper>

                  {(selectedRole === "student" ||
                    selectedRole === "faculty") && (
                    <FieldWrapper
                      id="reg-avatar"
                      label="Profile Picture"
                      optional
                      error={errors.profilePicture}
                      hint={
                        form.profilePictureName
                          ? `Selected: ${form.profilePictureName}`
                          : "PNG, JPG, or WebP up to 2 MB (validated locally)."
                      }
                    >
                      <Input
                        id="reg-avatar"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        aria-invalid={Boolean(errors.profilePicture)}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          const fileErr = validateProfileImage(file);
                          setProfilePictureError(fileErr);
                          if (fileErr) {
                            updateField("profilePictureName", "");
                            setErrors((prev) => ({
                              ...prev,
                              profilePicture: fileErr,
                            }));
                          } else {
                            updateField(
                              "profilePictureName",
                              file ? file.name : "",
                            );
                            setErrors((prev) => ({
                              ...prev,
                              profilePicture: undefined,
                            }));
                          }
                        }}
                      />
                    </FieldWrapper>
                  )}

                  <FieldWrapper
                    id="reg-password"
                    label="Password"
                    error={errors.password}
                    hint="At least 10 characters with at least one letter and one number."
                  >
                    <PasswordInput
                      id="reg-password"
                      autoComplete="new-password"
                      placeholder="Min. 10 chars with letter and number"
                      value={form.password}
                      aria-invalid={Boolean(errors.password)}
                      onChange={(e) => updateField("password", e.target.value)}
                    />
                    <PasswordStrengthMeter password={form.password} />
                  </FieldWrapper>

                  <FieldWrapper
                    id="reg-confirm-password"
                    label="Confirm Password"
                    error={errors.confirmPassword}
                  >
                    <PasswordInput
                      id="reg-confirm-password"
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      value={form.confirmPassword}
                      aria-invalid={Boolean(errors.confirmPassword)}
                      onChange={(e) =>
                        updateField("confirmPassword", e.target.value)
                      }
                    />
                  </FieldWrapper>
                </div>

                <div className="flex flex-col gap-1.5 rounded-md border border-border bg-background p-3.5">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted-foreground">
                    <input
                      id="reg-terms"
                      type="checkbox"
                      checked={form.acceptedTerms}
                      aria-invalid={Boolean(errors.acceptedTerms)}
                      onChange={(e) =>
                        updateField("acceptedTerms", e.target.checked)
                      }
                      className="mt-0.5 size-4 rounded border-border bg-surface accent-primary"
                    />
                    <span>
                      I agree to the{" "}
                      <span className="font-medium text-foreground">
                        {BRAND_NAME} Terms of Use and Privacy Policy
                      </span>{" "}
                      for institutional security monitoring and reporting
                      {selectedRole === "student" ? " (required)." : " (optional)."}
                    </span>
                  </label>
                  {errors.acceptedTerms && (
                    <p className="text-xs text-danger">{errors.acceptedTerms}</p>
                  )}
                </div>

                <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-xs text-muted-foreground">
                    Passwords are hashed server-side and never logged.
                  </span>
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto"
                  >
                    {submitting ? "Creating account..." : "Create account"}
                  </Button>
                </div>
              </form>
            </div>
            )}
            </>
          )}
          </CardContent>
        </Card>
      </motion.section>
  );
}

export default function RegisterPage() {
  return (
    <SiteShell>
      <Suspense
        fallback={
          <section className="mx-auto w-full max-w-[660px] px-4 py-12">
            <Card accent="blue" className="shadow-md">
              <CardHeader>
                <CardTitle>Create an account</CardTitle>
                <CardDescription>Loading registration options...</CardDescription>
              </CardHeader>
            </Card>
          </section>
        }
      >
        <RegisterContent />
      </Suspense>
    </SiteShell>
  );
}
