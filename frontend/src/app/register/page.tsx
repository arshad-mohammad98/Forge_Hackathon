"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { SiteShell } from "@/components/layout/site-shell";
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
import { ApiError, apiFetch } from "@/lib/api";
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

export default function RegisterPage() {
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

  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] =
    useState<RegisterApiResponse | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string>("");

  const fetchInstitutions = () =>
    apiFetch<InstitutionOption[]>("/api/institutions", {
      skipAuth: true,
      skipAuthRedirect: true,
    });

  const handleRetryInstitutions = async () => {
    setInstitutionsLoading(true);
    setInstitutionsError(null);
    try {
      const data = await fetchInstitutions();
      setInstitutions(data);
    } catch (err) {
      setInstitutionsError(
        err instanceof ApiError
          ? err.detail
          : "Failed to load institutions directory from backend.",
      );
    } finally {
      setInstitutionsLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetchInstitutions()
      .then((data) => {
        if (!cancelled) {
          setInstitutions(data);
          setInstitutionsError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setInstitutionsError(
            err instanceof ApiError
              ? err.detail
              : "Failed to load institutions directory from backend.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInstitutionsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!form.institutionId) {
      return;
    }

    let cancelled = false;
    apiFetch<DepartmentOption[]>(
      `/api/institutions/${form.institutionId}/departments`,
      {
        skipAuth: true,
        skipAuthRedirect: true,
      },
    )
      .then((data) => {
        if (!cancelled) {
          setDepartments(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDepartments([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDepartmentsLoading(false);
        }
      });

    return () => {
      cancelled = true;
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
      setDepartmentsLoading(Boolean(value));
    }
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setServerError(null);
  };

  const handleRoleChange = (role: RegistrationRole) => {
    setSelectedRole(role);
    setErrors({});
    setServerError(null);
    setSubmittedResult(null);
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
    if (!selectedRole) return;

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
      // Clear sensitive password inputs immediately from state after registration.
      setForm((prev) => ({
        ...prev,
        password: "",
        confirmPassword: "",
        adminInvitationCode: "",
      }));
    } catch (err) {
      if (err instanceof ApiError) {
        const mapped = mapBackendFieldErrors(err.fieldErrors, selectedRole);
        if (Object.keys(mapped).length > 0) {
          setErrors((prev) => ({ ...prev, ...mapped }));
        }
        setServerError(err.detail);
      } else {
        setServerError(
          err instanceof Error
            ? err.message
            : "Registration failed due to a network error.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resetRegistration = () => {
    setSubmittedResult(null);
    setSubmittedEmail("");
    setForm(INITIAL_FORM_STATE);
    setErrors({});
    setServerError(null);
    setProfilePictureError(null);
  };

  return (
    <SiteShell>
      <section className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-8 max-w-2xl">
          <Badge
            variant="outline"
            className="mb-3 border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
          >
            Institution-Scoped Onboarding
          </Badge>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Register an Institutional Account
          </h1>
          <p className="mt-2 text-sm text-muted-foreground sm:text-base">
            Choose your campus role below. Your email domain must match your
            selected institution&apos;s verified domain.
          </p>
        </div>

        <RoleCards
          selectedRole={selectedRole}
          onSelectRole={handleRoleChange}
        />

        {institutionsError && (
          <div
            role="alert"
            className="mt-6 flex flex-col justify-between gap-3 rounded-lg border border-danger/45 bg-danger/10 p-4 text-sm sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5 text-danger">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{institutionsError}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRetryInstitutions()}
              className="shrink-0 gap-1.5"
            >
              <RefreshCw className="size-3.5" />
              Retry loading institutions
            </Button>
          </div>
        )}

        {!selectedRole && (
          <Card className="mt-8 border-dashed border-border/80 bg-card/50">
            <CardContent className="flex flex-col items-center py-10 text-center">
              <ShieldCheck
                className="mb-3 size-8 text-primary"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                Select a role card above to continue registration
              </p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">
                Student, Faculty, and Administrator onboarding routes enforce
                separate verification and approval workflows on the backend.
              </p>
            </CardContent>
          </Card>
        )}

        {selectedRole && submittedResult && (
          <Card className="mt-8 border-success/45 bg-card/90 shadow-lg shadow-black/20">
            <CardHeader className="border-b border-border/60">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className="size-6 text-success"
                    aria-hidden="true"
                  />
                  <CardTitle className="text-xl">
                    Check your email to verify your account
                  </CardTitle>
                </div>
                <Badge
                  variant="outline"
                  className="border-warning/45 bg-warning/10 font-mono text-xs text-warning"
                >
                  Status: {submittedResult.status}
                </Badge>
              </div>
              <CardDescription className="pt-1 text-foreground/90">
                {submittedResult.message}
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4 pt-5 text-sm">
              <div className="rounded-lg border border-border/70 bg-muted/35 p-4 text-xs leading-relaxed text-muted-foreground">
                <p className="mb-1.5 flex items-center gap-2 font-semibold text-foreground">
                  <MailCheck className="size-4 text-primary" />
                  Verification target: {submittedEmail}
                </p>
                {submittedResult.role === "student" && (
                  <p>
                    Next step: open your verification link. Once verified, your
                    student account immediately becomes{" "}
                    <span className="font-mono text-success">active</span> and
                    you can sign in.
                  </p>
                )}
                {submittedResult.role === "faculty" && (
                  <p>
                    Next step: open your verification link. Verified faculty
                    accounts move to{" "}
                    <span className="font-mono text-warning">
                      pending_approval
                    </span>{" "}
                    until your institution&apos;s security administrator approves
                    your access.
                  </p>
                )}
                {submittedResult.role === "admin" && (
                  <p>
                    Next step: open your verification link. Your administrator
                    invitation is marked as used, and your account moves to{" "}
                    <span className="font-mono text-warning">
                      pending_approval
                    </span>{" "}
                    for Super Admin review.
                  </p>
                )}
                <p className="mt-2 text-[11px] text-primary">
                  Local dev tip: with <code>EMAIL_BACKEND=console</code>, copy
                  the verification URL printed in the backend server terminal.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/login"
                  className={buttonVariants({ variant: "default" })}
                >
                  Continue to Sign In
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetRegistration}
                >
                  Register Another Account
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {selectedRole && !submittedResult && (
          <Card className="mt-8 border-border/80 bg-card/90 shadow-lg shadow-black/20">
            <CardHeader className="border-b border-border/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-xl capitalize">
                    {selectedRole} Registration Form
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {selectedRole === "student" &&
                      "Register with your college email, enrollment ID, and academic details."}
                    {selectedRole === "faculty" &&
                      "Register with your official faculty email and employee ID for admin review."}
                    {selectedRole === "admin" &&
                      "Register an institution administrator account with a valid one-time invitation code."}
                  </CardDescription>
                </div>
                <Badge
                  variant="outline"
                  className="border-primary/35 bg-primary/10 font-mono text-[11px] capitalize text-primary"
                >
                  {selectedRole}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="pt-6">
              {selectedRole === "admin" && (
                <div
                  role="note"
                  className="mb-6 flex items-start gap-3 rounded-lg border border-warning/45 bg-warning/10 p-3.5 text-sm text-foreground"
                >
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-warning"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-medium text-warning">
                      Administrator access is by invitation only.
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Obtain a one-time invitation code from a Super Admin for
                      your institution before completing registration.
                    </p>
                  </div>
                </div>
              )}

              {serverError && (
                <div
                  role="alert"
                  className="mb-6 flex items-start gap-2.5 rounded-lg border border-danger/45 bg-danger/10 p-3.5 text-sm text-danger"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{serverError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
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
                        : selectedInstitution
                          ? `Institution code: ${selectedInstitution.code}`
                          : "Select an active institution from the directory."
                    }
                  >
                    <ControlledSelect
                      id="reg-institution"
                      placeholder={
                        institutionsLoading
                          ? "Loading institutions..."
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
                    error={errors.departmentId}
                    hint={
                      !form.institutionId
                        ? "Select an institution first."
                        : departmentsLoading
                          ? "Loading departments..."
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
                            : "Select department"
                      }
                      value={form.departmentId}
                      options={departmentOptions}
                      invalid={Boolean(errors.departmentId)}
                      onChange={(val) => updateField("departmentId", val)}
                    />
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
                  >
                    <Input
                      id="reg-password"
                      type="password"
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
                    <Input
                      id="reg-confirm-password"
                      type="password"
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

                <div className="flex flex-col gap-1.5 rounded-lg border border-border/80 bg-muted/30 p-3.5">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted-foreground">
                    <input
                      id="reg-terms"
                      type="checkbox"
                      checked={form.acceptedTerms}
                      aria-invalid={Boolean(errors.acceptedTerms)}
                      onChange={(e) =>
                        updateField("acceptedTerms", e.target.checked)
                      }
                      className="mt-0.5 size-4 rounded border-border bg-background accent-primary"
                    />
                    <span>
                      I agree to the{" "}
                      <span className="font-medium text-foreground">
                        CyberShield Campus Terms of Use and Privacy Policy
                      </span>{" "}
                      for institutional cybersecurity monitoring and reporting.
                    </span>
                  </label>
                  {errors.acceptedTerms && (
                    <p className="text-xs text-danger">{errors.acceptedTerms}</p>
                  )}
                </div>

                <div className="flex flex-col-reverse gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <ShieldCheck
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    <span>Passwords are hashed server-side and never logged.</span>
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    disabled={submitting}
                    className="w-full px-6 font-semibold sm:w-auto"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 size-4 animate-spin" />
                        Creating Account...
                      </>
                    ) : (
                      "Create Institutional Account"
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </section>
    </SiteShell>
  );
}
