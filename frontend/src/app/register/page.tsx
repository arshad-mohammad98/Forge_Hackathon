"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck, UserPlus } from "lucide-react";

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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  FACULTY_DESIGNATIONS,
  MOCK_DEPARTMENTS,
  MOCK_INSTITUTIONS,
  STUDENT_SEMESTERS,
  STUDENT_YEARS,
} from "@/lib/mock-data";
import {
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  validateProfileImage,
} from "@/lib/validation";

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
  institutionCode: string;
  adminDesignation: string;
  contactNumber: string;
  adminInvitationCode: string;
  phone: string;
  profilePictureName: string;
  acceptedTerms: boolean;
}

type FormErrors = Partial<Record<keyof RegisterFormState | "profilePicture", string>>;

interface SubmissionSummary {
  role: RegistrationRole;
  message: string;
  statusLabel: "Pending Verification" | "Pending Approval";
  institutionName: string;
  email: string;
}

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
  institutionCode: "",
  adminDesignation: "",
  contactNumber: "",
  adminInvitationCode: "",
  phone: "",
  profilePictureName: "",
  acceptedTerms: false,
};

const ROLE_TITLES: Record<RegistrationRole, string> = {
  student: "Student Registration",
  faculty: "Faculty Registration",
  admin: "Administrator Registration",
};

const ROLE_DESCRIPTIONS: Record<RegistrationRole, string> = {
  student:
    "Create your student account to submit threat reports and track security advisories.",
  faculty:
    "Register with your academic department for campus threat reporting and alerts.",
  admin:
    "Request security administrator access using your institution and invitation codes.",
};

export default function RegisterPage() {
  const [selectedRole, setSelectedRole] = useState<RegistrationRole | null>(
    null,
  );
  const [form, setForm] = useState<RegisterFormState>(INITIAL_FORM_STATE);
  const [profilePictureError, setProfilePictureError] = useState<string | null>(
    null,
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [submission, setSubmission] = useState<SubmissionSummary | null>(null);

  const institutionOptions = useMemo<SelectOption[]>(
    () =>
      MOCK_INSTITUTIONS.map((inst) => ({
        value: inst.id,
        label: `${inst.name} (${inst.city})`,
      })),
    [],
  );

  const departmentOptions = useMemo<SelectOption[]>(
    () =>
      MOCK_DEPARTMENTS.map((dept) => ({
        value: dept.id,
        label: dept.name,
      })),
    [],
  );

  const facultyDesignationOptions = useMemo<SelectOption[]>(
    () => FACULTY_DESIGNATIONS.map((item) => ({ value: item, label: item })),
    [],
  );

  const yearOptions = useMemo<SelectOption[]>(
    () => STUDENT_YEARS.map((item) => ({ value: item, label: item })),
    [],
  );

  const semesterOptions = useMemo<SelectOption[]>(
    () => STUDENT_SEMESTERS.map((item) => ({ value: item, label: item })),
    [],
  );

  function updateField<K extends keyof RegisterFormState>(
    key: K,
    value: RegisterFormState[K],
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  }

  function handleSelectRole(role: RegistrationRole) {
    setSelectedRole(role);
    setForm(INITIAL_FORM_STATE);
    setErrors({});
    setProfilePictureError(null);
    setSubmission(null);
  }

  function validateForRole(role: RegistrationRole): FormErrors {
    const next: FormErrors = {};

    if (!form.fullName.trim()) {
      next.fullName = "Full name is required.";
    }

    const emailLabel =
      role === "student"
        ? "College email"
        : role === "faculty"
          ? "Official college email"
          : "Official email";
    if (!form.email.trim()) {
      next.email = `${emailLabel} is required.`;
    } else if (!isValidEmail(form.email)) {
      next.email = `Enter a valid ${emailLabel.toLowerCase()}.`;
    }

    if (!form.password) {
      next.password = "Password is required.";
    } else if (form.password.length < MIN_PASSWORD_LENGTH) {
      next.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    }

    if (!form.confirmPassword) {
      next.confirmPassword = "Please confirm your password.";
    } else if (form.confirmPassword !== form.password) {
      next.confirmPassword = "Passwords do not match.";
    }

    if (!form.institutionId) {
      next.institutionId = "Select an institution from the list.";
    }

    if (role === "student") {
      if (!form.studentId.trim()) {
        next.studentId = "Student ID / Enrollment Number is required.";
      }
      if (!form.departmentId) {
        next.departmentId = "Department is required.";
      }
      if (!form.courseDegree.trim()) {
        next.courseDegree = "Course / Degree is required.";
      }
      if (!form.currentYear) {
        next.currentYear = "Current year is required.";
      }
      if (!form.semester) {
        next.semester = "Semester is required.";
      }
    }

    if (role === "faculty") {
      if (!form.employeeId.trim()) {
        next.employeeId = "Employee ID is required.";
      }
      if (!form.departmentId) {
        next.departmentId = "Department is required.";
      }
      if (!form.facultyDesignation) {
        next.facultyDesignation = "Designation is required.";
      }
    }

    if (role === "admin") {
      if (!form.employeeId.trim()) {
        next.employeeId = "Employee ID is required.";
      }
      if (!form.institutionCode.trim()) {
        next.institutionCode = "Institution code is required.";
      }
      if (!form.adminDesignation.trim()) {
        next.adminDesignation = "Designation is required.";
      }
      if (!form.contactNumber.trim()) {
        next.contactNumber = "Contact number is required.";
      }
      if (!form.adminInvitationCode.trim()) {
        next.adminInvitationCode = "Admin invitation code is required.";
      }
    }

    if (profilePictureError) {
      next.profilePicture = profilePictureError;
    }

    if (!form.acceptedTerms) {
      next.acceptedTerms = "You must accept the Terms and Privacy Policy.";
    }

    return next;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRole) return;

    const validationErrors = validateForRole(selectedRole);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const institution = MOCK_INSTITUTIONS.find(
      (item) => item.id === form.institutionId,
    );

    const outcomeByRole: Record<
      RegistrationRole,
      Pick<SubmissionSummary, "message" | "statusLabel">
    > = {
      student: {
        message: "Account created (prototype). Next: email verification",
        statusLabel: "Pending Verification",
      },
      faculty: {
        message:
          "Account created (prototype). Next: institution administrator approval",
        statusLabel: "Pending Approval",
      },
      admin: {
        message:
          "Account created (prototype). Next: super administrator approval",
        statusLabel: "Pending Approval",
      },
    };

    const outcome = outcomeByRole[selectedRole];

    setSubmission({
      role: selectedRole,
      message: outcome.message,
      statusLabel: outcome.statusLabel,
      institutionName: institution?.name ?? "Selected Institution",
      email: form.email.trim(),
    });

    // Never keep passwords in memory or state after submission.
    setForm((prev) => ({
      ...prev,
      password: "",
      confirmPassword: "",
    }));
    setErrors({});
  }

  return (
    <SiteShell>
      <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-8 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge
              variant="outline"
              className="border-primary/35 bg-primary/10 font-mono text-[11px] uppercase tracking-wider text-primary"
            >
              Prototype Onboarding
            </Badge>
            <span className="text-xs text-muted-foreground">
              Select one role below — no data is stored or sent.
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Register Your Campus Account
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
            Choose your institutional role to complete the role-specific
            registration workflow. Institutions are limited to verified mock
            directory entries.
          </p>
        </div>

        <RoleCards
          selectedRole={selectedRole}
          onSelectRole={handleSelectRole}
        />

        {!selectedRole && (
          <Card className="mt-6 border-dashed border-border bg-card/50">
            <CardContent className="flex items-center gap-3 py-8 text-sm text-muted-foreground">
              <UserPlus className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Select <strong>Student</strong>, <strong>Faculty</strong>, or{" "}
                <strong>Administrator</strong> above to reveal its registration
                form.
              </span>
            </CardContent>
          </Card>
        )}

        {selectedRole && submission && (
          <Card className="mt-6 border-success/40 bg-card/95 shadow-lg">
            <CardHeader className="gap-3 border-b border-border/70 pb-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-success">
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                  <span className="font-mono text-xs uppercase tracking-wider">
                    Registration Submitted
                  </span>
                </div>
                <Badge
                  variant="outline"
                  className="border-warning/45 bg-warning/15 font-mono text-xs text-warning"
                >
                  {submission.statusLabel}
                </Badge>
              </div>
              <CardTitle className="text-xl">{submission.message}</CardTitle>
              <CardDescription>
                Role:{" "}
                <span className="capitalize text-foreground">
                  {submission.role}
                </span>{" "}
                · Institution:{" "}
                <span className="text-foreground">
                  {submission.institutionName}
                </span>{" "}
                · Email:{" "}
                <span className="text-foreground">{submission.email}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3 pt-5">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleSelectRole(selectedRole)}
              >
                Reset Form
              </Button>
              <Link
                href="/login"
                className="inline-flex h-8 items-center rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/85"
              >
                Go to Login
              </Link>
            </CardContent>
          </Card>
        )}

        {selectedRole && !submission && (
          <Card className="mt-6 border-border/90 bg-card/95 shadow-xl">
            <CardHeader className="border-b border-border/70 pb-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-xl">
                    {ROLE_TITLES[selectedRole]}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {ROLE_DESCRIPTIONS[selectedRole]}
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
                      An institution code and administrator invitation code are
                      required before super-admin review.
                    </p>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  {/* Full Name (all roles) */}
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

                  {/* Email (all roles, role-specific label) */}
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
                      placeholder="name@institution.edu"
                      value={form.email}
                      aria-invalid={Boolean(errors.email)}
                      onChange={(e) => updateField("email", e.target.value)}
                    />
                  </FieldWrapper>

                  {/* Institution Dropdown ONLY (all roles) */}
                  <FieldWrapper
                    id="reg-institution"
                    label="Institution"
                    error={errors.institutionId}
                    hint="Select from the registered mock institution directory."
                  >
                    <ControlledSelect
                      id="reg-institution"
                      placeholder="Select institution"
                      value={form.institutionId}
                      options={institutionOptions}
                      invalid={Boolean(errors.institutionId)}
                      onChange={(val) => updateField("institutionId", val)}
                    />
                  </FieldWrapper>

                  {/* Role-specific identifier */}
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

                  {/* Student & Faculty Department */}
                  {(selectedRole === "student" ||
                    selectedRole === "faculty") && (
                    <FieldWrapper
                      id="reg-department"
                      label="Department"
                      error={errors.departmentId}
                    >
                      <ControlledSelect
                        id="reg-department"
                        placeholder="Select department"
                        value={form.departmentId}
                        options={departmentOptions}
                        invalid={Boolean(errors.departmentId)}
                        onChange={(val) => updateField("departmentId", val)}
                      />
                    </FieldWrapper>
                  )}

                  {/* Student-specific fields */}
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

                  {/* Faculty-specific designation */}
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

                  {/* Admin-specific fields */}
                  {selectedRole === "admin" && (
                    <>
                      <FieldWrapper
                        id="reg-inst-code"
                        label="Institution Code"
                        error={errors.institutionCode}
                      >
                        <Input
                          id="reg-inst-code"
                          placeholder="e.g., NBIT-204"
                          value={form.institutionCode}
                          aria-invalid={Boolean(errors.institutionCode)}
                          onChange={(e) =>
                            updateField("institutionCode", e.target.value)
                          }
                        />
                      </FieldWrapper>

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
                        id="reg-contact-number"
                        label="Contact Number"
                        error={errors.contactNumber}
                      >
                        <Input
                          id="reg-contact-number"
                          type="tel"
                          placeholder="+1 (555) 234-5678"
                          value={form.contactNumber}
                          aria-invalid={Boolean(errors.contactNumber)}
                          onChange={(e) =>
                            updateField("contactNumber", e.target.value)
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
                          placeholder="INVITE-SOC-XXXX"
                          value={form.adminInvitationCode}
                          aria-invalid={Boolean(errors.adminInvitationCode)}
                          onChange={(e) =>
                            updateField("adminInvitationCode", e.target.value)
                          }
                        />
                      </FieldWrapper>
                    </>
                  )}

                  {/* Optional Phone & Profile Picture for Student and Faculty */}
                  {(selectedRole === "student" ||
                    selectedRole === "faculty") && (
                    <>
                      <FieldWrapper
                        id="reg-phone"
                        label="Phone"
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

                      <FieldWrapper
                        id="reg-avatar"
                        label="Profile Picture"
                        optional
                        error={errors.profilePicture}
                        hint={
                          form.profilePictureName
                            ? `Selected: ${form.profilePictureName}`
                            : "PNG, JPG, or WebP up to 2 MB (not uploaded in prototype)."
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
                    </>
                  )}

                  {/* Password & Confirm Password (all roles) */}
                  <FieldWrapper
                    id="reg-password"
                    label="Password"
                    error={errors.password}
                  >
                    <Input
                      id="reg-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Create a strong password"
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

                {/* Terms & Privacy Checkbox */}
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
                      and understand that no real data is stored in this P0/UI
                      prototype.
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
                    <span>Passwords are never logged or persisted.</span>
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full px-6 font-semibold sm:w-auto"
                  >
                    Create Prototype Account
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
