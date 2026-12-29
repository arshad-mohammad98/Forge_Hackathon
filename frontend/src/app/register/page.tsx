"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { SiteShell } from "@/components/layout/site-shell";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import { CollectionPrivacyNotice } from "@/components/privacy/collection-notice";
import {
  EvaluationSignupPanel,
  type EvaluationFormState,
  INITIAL_EVAL_FORM,
} from "@/components/register/evaluation-form";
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
import {
  ApiError,
  apiFetch,
  getExplicitServerDetail,
  isTransientError,
} from "@/lib/api";
import {
  type DemoConfigResponse,
  getDemoConfig,
} from "@/lib/api/demo";
import { formatApiError } from "@/lib/api/error-messages";
import {
  type EmailDeliveryStatus,
  type EvaluationConfigResponse,
  type VerificationDeliveryStage,
  getEvaluationConfig,
  trackVerificationDelivery,
} from "@/lib/api/evaluation";
import {
  ensureBackendReady,
  fetchWithColdStartRecovery,
  markBackendReady,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";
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
  email_delivery_status?: EmailDeliveryStatus;
  email_delivery_tracking_id?: string | null;
}

function createClientClickKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `regdemo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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
  adminInvitationCode: string;
  ageGroup: "" | "adult" | "minor";
  guardianConsentConfirmed: boolean;
  guardianEmail: string;
  acceptedTerms: boolean;
  aiRedactedLlmConsent: boolean;
  optionalAnalyticsConsent: boolean;
}

type FormErrors = Partial<Record<keyof RegisterFormState, string>>;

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
  adminInvitationCode: "",
  ageGroup: "",
  guardianConsentConfirmed: false,
  guardianEmail: "",
  acceptedTerms: false,
  aiRedactedLlmConsent: false,
  optionalAnalyticsConsent: false,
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
    guardian_consent_confirmed: "guardianConsentConfirmed",
    guardian_email: "guardianEmail",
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

const REGISTRATION_UNAVAILABLE_MESSAGE =
  "We couldn't connect to the registration service. Please retry. Your entered details will be preserved.";

function RegisterModeParamSync({
  onModeParam,
}: {
  onModeParam: (modeParam: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const modeParam = searchParams.get("mode")?.trim().toLowerCase() ?? null;

  useEffect(() => {
    onModeParam(modeParam);
  }, [modeParam, onModeParam]);

  return null;
}

function RegisterContent() {
  const router = useRouter();
  const { user, startDemo, switchToDemoFromAuthenticated } = useAuth();
  const prefersReduced = useSafeReducedMotion();
  const lastModeParamRef = useRef<string | null>(null);
  const evalReqSeqRef = useRef(0);
  const instReqSeqRef = useRef(0);
  const deptReqSeqRef = useRef(0);
  const demoReqSeqRef = useRef(0);
  const deliveryAbortRef = useRef<AbortController | null>(null);

  const [accountMode, setAccountMode] =
    useState<AccountRegistrationMode>("institutional");
  const [evalForm, setEvalForm] =
    useState<EvaluationFormState>(INITIAL_EVAL_FORM);
  const [evalConfig, setEvalConfig] =
    useState<EvaluationConfigResponse | null>(null);
  const [evalConfigLoading, setEvalConfigLoading] = useState(true);
  const [evalConfigError, setEvalConfigError] = useState<string | null>(null);

  const [demoConfig, setDemoConfig] = useState<DemoConfigResponse | null>(null);
  const [startingDemoRole, setStartingDemoRole] = useState<
    "student" | "faculty" | "admin" | null
  >(null);
  const [pendingDemoConfirmRole, setPendingDemoConfirmRole] = useState<
    "student" | "faculty" | "admin" | null
  >(null);
  const [demoLaunchError, setDemoLaunchError] = useState<string | null>(null);

  const [selectedRole, setSelectedRole] = useState<RegistrationRole | null>(
    null,
  );
  const [form, setForm] = useState<RegisterFormState>(INITIAL_FORM_STATE);
  const [errors, setErrors] = useState<FormErrors>({});

  const [institutions, setInstitutions] = useState<InstitutionOption[]>([]);
  const [institutionsLoading, setInstitutionsLoading] = useState(true);
  const [institutionsError, setInstitutionsError] = useState<string | null>(
    null,
  );

  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [departmentsError, setDepartmentsError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<
    "idle" | "creating" | "preparing"
  >("idle");
  const [deliveryOutcome, setDeliveryOutcome] =
    useState<VerificationDeliveryStage>("sent");
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] =
    useState<RegisterApiResponse | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string>("");
  const [resendingVerification, setResendingVerification] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const wakeState = useBackendReadiness({ autoCheckOnMount: false });

  useEffect(() => {
    return () => {
      deliveryAbortRef.current?.abort();
    };
  }, []);

  const handleModeParam = useCallback((modeParam: string | null) => {
    if (modeParam === lastModeParamRef.current) return;
    lastModeParamRef.current = modeParam;
    if (modeParam === "evaluation") {
      setAccountMode("evaluation");
    } else if (modeParam === "institutional") {
      setAccountMode("institutional");
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleRetryEvaluationConfig = useCallback(async () => {
    const reqId = ++evalReqSeqRef.current;
    setEvalConfigLoading(true);
    setEvalConfigError(null);
    try {
      const cfg = await fetchWithColdStartRecovery(() => getEvaluationConfig());
      if (evalReqSeqRef.current === reqId) {
        setEvalConfig(cfg);
        setEvalConfigError(null);
      }
    } catch (err) {
      if (evalReqSeqRef.current === reqId) {
        setEvalConfigError(
          formatApiError(err, REGISTRATION_UNAVAILABLE_MESSAGE, {
            rateLimit:
              "Too many configuration requests right now. Wait a moment and retry.",
            serviceUnavailable: REGISTRATION_UNAVAILABLE_MESSAGE,
          }),
        );
      }
    } finally {
      if (evalReqSeqRef.current === reqId) {
        setEvalConfigLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const reqId = ++evalReqSeqRef.current;
    fetchWithColdStartRecovery(() => getEvaluationConfig(controller.signal), {
      signal: controller.signal,
    })
      .then((cfg) => {
        if (!controller.signal.aborted && evalReqSeqRef.current === reqId) {
          setEvalConfig(cfg);
          setEvalConfigError(null);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && evalReqSeqRef.current === reqId) {
          setEvalConfigError(
            formatApiError(err, REGISTRATION_UNAVAILABLE_MESSAGE, {
              rateLimit:
                "Too many configuration requests right now. Wait a moment and retry.",
              serviceUnavailable: REGISTRATION_UNAVAILABLE_MESSAGE,
            }),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && evalReqSeqRef.current === reqId) {
          setEvalConfigLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const reqId = ++demoReqSeqRef.current;
    fetchWithColdStartRecovery(() => getDemoConfig(controller.signal), {
      signal: controller.signal,
    })
      .then((cfg) => {
        if (!controller.signal.aborted && demoReqSeqRef.current === reqId) {
          setDemoConfig(cfg);
        }
      })
      .catch(() => {
        // Demo launch remains guarded; fallback route /demo stays linked.
      });
    return () => controller.abort();
  }, []);

  const fetchInstitutions = useCallback(
    () =>
      apiFetch<InstitutionOption[]>("/api/institutions", {
        skipAuth: true,
        skipAuthRedirect: true,
      }),
    [],
  );

  const handleRetryInstitutions = useCallback(async () => {
    const reqId = ++instReqSeqRef.current;
    setInstitutionsLoading(true);
    setInstitutionsError(null);
    try {
      const data = await fetchWithColdStartRecovery(fetchInstitutions);
      if (instReqSeqRef.current === reqId) {
        setInstitutions(data);
        setInstitutionsError(null);
      }
    } catch (err) {
      if (instReqSeqRef.current === reqId) {
        setInstitutionsError(
          formatApiError(err, REGISTRATION_UNAVAILABLE_MESSAGE, {
            rateLimit:
              "Too many directory requests right now. Wait a moment and retry.",
            serviceUnavailable: REGISTRATION_UNAVAILABLE_MESSAGE,
          }),
        );
      }
    } finally {
      if (instReqSeqRef.current === reqId) {
        setInstitutionsLoading(false);
      }
    }
  }, [fetchInstitutions]);

  const handleRetryDepartments = useCallback(async () => {
    if (!form.institutionId) return;
    const reqId = ++deptReqSeqRef.current;
    const institutionId = form.institutionId;
    setDepartmentsLoading(true);
    setDepartmentsError(null);
    try {
      const data = await fetchWithColdStartRecovery(() =>
        apiFetch<DepartmentOption[]>(
          `/api/institutions/${institutionId}/departments`,
          {
            skipAuth: true,
            skipAuthRedirect: true,
          },
        ),
      );
      if (deptReqSeqRef.current === reqId) {
        setDepartments(data);
        setDepartmentsError(null);
      }
    } catch (err) {
      if (deptReqSeqRef.current === reqId) {
        setDepartments([]);
        setDepartmentsError(
          formatApiError(
            err,
            "Unable to load departments for this institution. Please retry.",
            {
              serviceUnavailable: REGISTRATION_UNAVAILABLE_MESSAGE,
            },
          ),
        );
      }
    } finally {
      if (deptReqSeqRef.current === reqId) {
        setDepartmentsLoading(false);
      }
    }
  }, [form.institutionId]);

  const handleUnifiedRetryConnection = useCallback(() => {
    void retryBackendConnection().then((ok) => {
      if (ok) {
        if (institutionsError || institutions.length === 0) {
          void handleRetryInstitutions();
        }
        if (evalConfigError || !evalConfig) {
          void handleRetryEvaluationConfig();
        }
        if (form.institutionId && (departmentsError || departments.length === 0)) {
          void handleRetryDepartments();
        }
      }
    });
  }, [
    departments.length,
    departmentsError,
    evalConfig,
    evalConfigError,
    form.institutionId,
    handleRetryDepartments,
    handleRetryEvaluationConfig,
    handleRetryInstitutions,
    institutions.length,
    institutionsError,
  ]);

  useEffect(() => {
    const onOnline = () => {
      if (
        wakeState.status === "offline" ||
        wakeState.status === "unavailable" ||
        institutionsError ||
        evalConfigError ||
        departmentsError
      ) {
        handleUnifiedRetryConnection();
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [
    departmentsError,
    evalConfigError,
    handleUnifiedRetryConnection,
    institutionsError,
    wakeState.status,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const reqId = ++instReqSeqRef.current;
    fetchWithColdStartRecovery(fetchInstitutions, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted && instReqSeqRef.current === reqId) {
          setInstitutions(data);
          setInstitutionsError(null);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && instReqSeqRef.current === reqId) {
          setInstitutionsError(
            formatApiError(err, REGISTRATION_UNAVAILABLE_MESSAGE, {
              rateLimit:
                "Too many directory requests right now. Wait a moment and retry.",
              serviceUnavailable: REGISTRATION_UNAVAILABLE_MESSAGE,
            }),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && instReqSeqRef.current === reqId) {
          setInstitutionsLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [fetchInstitutions]);

  useEffect(() => {
    if (!form.institutionId) {
      return;
    }

    const controller = new AbortController();
    const reqId = ++deptReqSeqRef.current;
    const institutionId = form.institutionId;
    fetchWithColdStartRecovery(
      () =>
        apiFetch<DepartmentOption[]>(
          `/api/institutions/${institutionId}/departments`,
          {
            skipAuth: true,
            skipAuthRedirect: true,
            signal: controller.signal,
          },
        ),
      {
        signal: controller.signal,
      },
    )
      .then((data) => {
        if (!controller.signal.aborted && deptReqSeqRef.current === reqId) {
          setDepartments(data);
          setDepartmentsError(null);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && deptReqSeqRef.current === reqId) {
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
        if (!controller.signal.aborted && deptReqSeqRef.current === reqId) {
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
      if (key === "ageGroup" && value === "minor") {
        next.aiRedactedLlmConsent = false;
        next.optionalAnalyticsConsent = false;
      }
      if (key === "ageGroup" && value === "adult") {
        next.guardianConsentConfirmed = false;
        next.guardianEmail = "";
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

    if (!form.ageGroup) {
      next.ageGroup = "Select an age group to apply required privacy safeguards.";
    }
    if (form.ageGroup === "minor") {
      if (!form.guardianConsentConfirmed) {
        next.guardianConsentConfirmed =
          "Verifiable parent or legal guardian consent is required for users under 18.";
      }
      if (form.guardianEmail.trim() && !isValidEmail(form.guardianEmail)) {
        next.guardianEmail = "Enter a valid parent or guardian email address.";
      }
    }

    if (!form.acceptedTerms) {
      next.acceptedTerms =
        "You must acknowledge the Privacy Notice and Terms of Use to register.";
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
    const isMinor = form.ageGroup === "minor";
    const basePayload = {
      full_name: form.fullName.trim(),
      email: emailNormalized,
      password: form.password,
      confirm_password: form.confirmPassword,
      institution_id: form.institutionId,
      ai_redacted_llm_consent: isMinor ? false : form.aiRedactedLlmConsent,
      optional_analytics_consent: isMinor ? false : form.optionalAnalyticsConsent,
      is_minor: isMinor,
      guardian_consent_confirmed: isMinor ? form.guardianConsentConfirmed : false,
      guardian_email:
        isMinor && form.guardianEmail.trim()
          ? form.guardianEmail.trim().toLowerCase()
          : null,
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
    setSubmitStage("creating");
    deliveryAbortRef.current?.abort();
    const deliveryController = new AbortController();
    deliveryAbortRef.current = deliveryController;

    try {
      const response = await apiFetch<RegisterApiResponse>(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
        skipAuth: true,
        skipAuthRedirect: true,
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

      setSubmittedEmail(emailNormalized);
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
      // Clear sensitive password inputs immediately from state after registration.
      setForm((prev) => ({
        ...prev,
        password: "",
        confirmPassword: "",
        adminInvitationCode: "",
      }));
    } catch (err) {
      if (isTransientError(err)) {
        // Keep form values in memory, never auto-replay POST registration, and show
        // only the unified BackendStartupBanner ("Connecting to CampusGuard").
        setServerError(null);
        void ensureBackendReady({ force: true });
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
      setSubmitStage("idle");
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
    deliveryAbortRef.current?.abort();
    setSubmittedResult(null);
    setSubmittedEmail("");
    setDeliveryOutcome("sent");
    setSubmitStage("idle");
    setResendNotice(null);
    setResendError(null);
    setForm(INITIAL_FORM_STATE);
    setDepartments([]);
    setDepartmentsError(null);
    setErrors({});
    setServerError(null);
  };

  const launchDemoFromRegister = async (
    role: "student" | "faculty" | "admin",
    confirmedSwitch = false,
  ) => {
    if (startingDemoRole !== null) return;
    if (user && !user.is_demo && !confirmedSwitch) {
      setPendingDemoConfirmRole(role);
      setDemoLaunchError(null);
      return;
    }

    setPendingDemoConfirmRole(null);
    setDemoLaunchError(null);
    setStartingDemoRole(role);
    try {
      if (wakeState.status !== "ready") {
        const ready = await ensureBackendReady();
        if (!ready) return;
      }
      const clickKey = createClientClickKey();
      if (user && !user.is_demo) {
        await switchToDemoFromAuthenticated(role, {
          startTour: true,
          idempotencyKey: clickKey,
        });
      } else {
        await startDemo(role, {
          startTour: true,
          idempotencyKey: clickKey,
        });
        router.replace("/app");
      }
    } catch (err) {
      const explicitDetail = getExplicitServerDetail(err);
      if (err instanceof ApiError && err.status === 503 && explicitDetail) {
        setDemoLaunchError(explicitDetail);
      } else if (isTransientError(err)) {
        setDemoLaunchError(null);
        void ensureBackendReady({ force: true });
      } else if (err instanceof ApiError) {
        setDemoLaunchError(err.detail);
      } else {
        setDemoLaunchError(
          "Unable to launch the interactive demo right now. Open /demo or try again shortly.",
        );
      }
    } finally {
      setStartingDemoRole(null);
    }
  };

  return (
    <motion.section
      data-cg-motion="true"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : BASE_TRANSITION}
      className="mx-auto w-full max-w-[660px] px-4 py-10 sm:py-14"
    >
      <Suspense fallback={null}>
        <RegisterModeParamSync onModeParam={handleModeParam} />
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
                className={`flex flex-col gap-1.5 rounded-md border p-3.5 text-left transition-colors duration-150 ${
                  accountMode === "institutional"
                    ? "border-primary bg-accent-subtle shadow-sm"
                    : "border-border bg-surface hover:border-primary/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    OPTION A — Institutional Account
                  </span>
                  <Badge
                    className="shrink-0"
                    variant={
                      accountMode === "institutional" ? "default" : "secondary"
                    }
                  >
                    Campus domain
                  </Badge>
                </div>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  For students and faculty members of participating institutions
                  using their official email address.
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={accountMode === "evaluation"}
                onClick={() => setAccountMode("evaluation")}
                className={`flex flex-col gap-1.5 rounded-md border p-3.5 text-left transition-colors duration-150 ${
                  accountMode === "evaluation"
                    ? "border-primary bg-accent-subtle shadow-sm"
                    : "border-border bg-surface hover:border-primary/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    OPTION B — Personal Email Evaluation
                  </span>
                  <Badge
                    className="shrink-0"
                    variant={
                      accountMode === "evaluation" ? "default" : "secondary"
                    }
                  >
                    {evalConfig?.enabled
                      ? "Open"
                      : evalConfigLoading
                        ? "Checking..."
                        : evalConfigError
                          ? "Retry needed"
                          : "Disabled"}
                  </Badge>
                </div>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  Explore CampusGuard using your personal email address with a
                  verified Student evaluation account.
                </span>
              </button>
            </div>

            <div className="rounded-md border border-primary/25 bg-accent-subtle p-4">
              <div className="flex flex-col gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-foreground">
                      Want to explore Faculty or Administrator features?
                    </h2>
                    <Badge variant="secondary">Instant multi-role access</Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Launch an isolated interactive demo with fictional campus
                    data (Student, Faculty, and Administrator views with
                    instant role switching — no institutional email required).
                  </p>
                </div>

                {demoConfig && !demoConfig.enabled ? (
                  <p className="text-xs text-muted-foreground">
                    Interactive demo workspaces are currently disabled in this
                    environment.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={startingDemoRole !== null}
                      onClick={() => void launchDemoFromRegister("student")}
                    >
                      {startingDemoRole === "student"
                        ? "Launching demo..."
                        : "Explore as Student"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={startingDemoRole !== null}
                      onClick={() => void launchDemoFromRegister("faculty")}
                    >
                      {startingDemoRole === "faculty"
                        ? "Launching demo..."
                        : "Explore as Faculty"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={startingDemoRole !== null}
                      onClick={() => void launchDemoFromRegister("admin")}
                    >
                      {startingDemoRole === "admin"
                        ? "Launching demo..."
                        : "Explore as Administrator"}
                    </Button>
                    <Link
                      href="/demo"
                      className="ml-auto text-xs font-medium text-primary hover:underline"
                    >
                      Compare demo roles
                    </Link>
                  </div>
                )}

                {pendingDemoConfirmRole && user && !user.is_demo && (
                  <div
                    role="status"
                    className="rounded-md border border-warning/35 bg-surface p-3 text-xs"
                  >
                    <p className="font-medium text-foreground">
                      Signed in as {user.email}. Switch this browser tab to the{" "}
                      {pendingDemoConfirmRole === "admin"
                        ? "Administrator"
                        : pendingDemoConfirmRole === "faculty"
                          ? "Faculty"
                          : "Student"}{" "}
                      demo?
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      Switching will sign out your current account in this
                      browser tab before launching an isolated synthetic demo
                      workspace. Or open{" "}
                      <span className="font-medium text-foreground">/demo</span>{" "}
                      in a private window to keep this session untouched.
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={startingDemoRole !== null}
                        onClick={() =>
                          void launchDemoFromRegister(
                            pendingDemoConfirmRole,
                            true,
                          )
                        }
                      >
                        {startingDemoRole
                          ? "Switching to demo..."
                          : "Confirm switch to demo"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={startingDemoRole !== null}
                        onClick={() => setPendingDemoConfirmRole(null)}
                      >
                        Keep my account
                      </Button>
                    </div>
                  </div>
                )}

                {demoLaunchError && (
                  <p role="alert" className="text-xs text-danger">
                    {demoLaunchError}
                  </p>
                )}
              </div>
            </div>
          </div>

          <BackendStartupBanner
            wakeState={wakeState}
            showImmediately={false}
            unavailableDescription={REGISTRATION_UNAVAILABLE_MESSAGE}
            fallbackAction={{
              href: "/demo",
              label: "Explore the interactive demo without creating an account.",
            }}
            onRetry={handleUnifiedRetryConnection}
          />

          {accountMode === "evaluation" ? (
            <EvaluationSignupPanel
              config={evalConfig}
              configLoading={evalConfigLoading}
              configError={evalConfigError}
              onRetryConfig={() => void handleRetryEvaluationConfig()}
              form={evalForm}
              onFormChange={setEvalForm}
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

            {institutionsLoading &&
              institutions.length === 0 &&
              wakeState.status !== "connecting" &&
              wakeState.status !== "offline" &&
              wakeState.status !== "unavailable" && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-md border border-border bg-background px-3.5 py-2 text-xs text-muted-foreground"
                >
                  Loading participating institutions in the background — choose your
                  account role below while the directory loads.
                </div>
              )}

            {institutionsError &&
              wakeState.status !== "connecting" &&
              wakeState.status !== "offline" &&
              wakeState.status !== "unavailable" && (
              <div
                role="alert"
                className="flex flex-col justify-between gap-3 rounded-md border border-danger/30 bg-danger-subtle p-3.5 text-sm sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <p className="text-danger">{institutionsError}</p>
                  <p className="text-xs text-muted-foreground">
                    Your selected role and entered fields stay preserved. Retry below or{" "}
                    <Link href="/demo" className="font-medium text-primary hover:underline">
                      explore the interactive demo without creating an account.
                    </Link>
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleRetryInstitutions()}
                  className="shrink-0"
                >
                  Retry connection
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
                    {deliveryOutcome === "failed"
                      ? "Your account was created, but email delivery needs attention"
                      : deliveryOutcome === "pending_unknown"
                        ? "Your account has been created"
                        : "Your account has been created. Check your email to verify your account."}
                  </h2>
                  <Badge
                    variant={
                      deliveryOutcome === "failed"
                        ? "destructive"
                        : submittedResult.status === "active"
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

                {deliveryOutcome === "failed" ? (
                  <div
                    role="alert"
                    className="rounded-md border border-danger/30 bg-danger-subtle p-3.5 text-xs leading-relaxed text-danger"
                  >
                    <p className="mb-1.5 font-semibold">
                      We could not confirm delivery of the verification email to{" "}
                      {submittedEmail}.
                    </p>
                    <p className="text-foreground">
                      Your institutional account record is saved. Click{" "}
                      <span className="font-medium">Resend verification email</span>{" "}
                      below to try again or check your address before signing in.
                    </p>
                  </div>
                ) : (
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
                      {deliveryOutcome === "pending_unknown"
                        ? "Your verification email is queued. Check your inbox or spam folder in 1 to 2 minutes, or request a fresh email below."
                        : "Did not receive the email? Check your spam folder or request another verification email below."}
                    </p>
                  </div>
                )}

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
                    variant={deliveryOutcome === "failed" ? "default" : "outline"}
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

                <div className="space-y-3 rounded-md border border-border bg-background p-3.5">
                  <p className="text-xs font-semibold text-foreground">
                    Age confirmation and under-18 protection
                  </p>
                  <div
                    className="grid gap-2.5 sm:grid-cols-2"
                    role="radiogroup"
                    aria-label="Age group confirmation"
                  >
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
                        Under-18 protection safeguards active: optional external AI
                        sharing and optional analytics tracking are locked off.
                      </p>
                      <label className="flex cursor-pointer items-start gap-2.5 text-muted-foreground">
                        <input
                          id="reg-guardian-consent"
                          type="checkbox"
                          checked={form.guardianConsentConfirmed}
                          aria-invalid={Boolean(errors.guardianConsentConfirmed)}
                          onChange={(e) =>
                            updateField(
                              "guardianConsentConfirmed",
                              e.target.checked,
                            )
                          }
                          className="mt-0.5 size-4 rounded border-border accent-primary"
                        />
                        <span>
                          I declare that parent or legal guardian consent has been
                          provided for this under-18 registration (recorded as a
                          self-attested declaration; not independently identity-verified
                          in this prototype) (required).
                        </span>
                      </label>
                      {errors.guardianConsentConfirmed && (
                        <p className="text-xs text-danger">
                          {errors.guardianConsentConfirmed}
                        </p>
                      )}
                      <FieldWrapper
                        id="reg-guardian-email"
                        label="Parent or guardian email"
                        optional
                        error={errors.guardianEmail}
                      >
                        <Input
                          id="reg-guardian-email"
                          type="email"
                          placeholder="guardian@example.test"
                          value={form.guardianEmail}
                          onChange={(e) =>
                            updateField("guardianEmail", e.target.value)
                          }
                        />
                      </FieldWrapper>
                    </div>
                  )}
                </div>

                <CollectionPrivacyNotice
                  title="Data minimization and privacy notice at collection"
                  purpose="We collect only your institutional identity, role/academic verification fields, and hashed credentials needed for domain verification, tenant isolation, and incident workflows. Optional profile photos and phone numbers are omitted."
                  retention="Audit and login security records follow documented retention windows (90-365 days). You can export your data, withdraw consent, or erase your account anytime."
                />

                <div className="flex flex-col gap-3 rounded-md border border-border bg-background p-3.5">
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
                      I acknowledge the{" "}
                      <Link
                        href="/privacy"
                        className="font-medium text-primary hover:underline"
                      >
                        {BRAND_NAME} Privacy Notice and Terms of Use
                      </Link>{" "}
                      for institutional security reporting and role access (required).
                    </span>
                  </label>
                  {errors.acceptedTerms && (
                    <p className="text-xs text-danger">{errors.acceptedTerms}</p>
                  )}

                  {form.ageGroup !== "minor" ? (
                    <div className="space-y-2 border-t border-border pt-2.5">
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted-foreground">
                        <input
                          id="reg-ai-consent"
                          type="checkbox"
                          checked={form.aiRedactedLlmConsent}
                          onChange={(e) =>
                            updateField("aiRedactedLlmConsent", e.target.checked)
                          }
                          className="mt-0.5 size-4 rounded border-border bg-surface accent-primary"
                        />
                        <span>
                          Optional: Allow PII-redacted external AI explanations for
                          my scans and reports (unchecked by default; local offline
                          explanations run otherwise).
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted-foreground">
                        <input
                          id="reg-analytics-consent"
                          type="checkbox"
                          checked={form.optionalAnalyticsConsent}
                          onChange={(e) =>
                            updateField(
                              "optionalAnalyticsConsent",
                              e.target.checked,
                            )
                          }
                          className="mt-0.5 size-4 rounded border-border bg-surface accent-primary"
                        />
                        <span>
                          Optional: Allow aggregated usability analytics (unchecked by
                          default; zero third-party ad trackers).
                        </span>
                      </label>
                    </div>
                  ) : (
                    <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                      Optional external AI sharing and optional analytics are
                      disabled automatically for under-18 accounts.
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
                        : "Passwords are hashed server-side and never logged."}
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
                        : "Create account"}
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
      <RegisterContent />
    </SiteShell>
  );
}
