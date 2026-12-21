"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Mail, ShieldAlert } from "lucide-react";

import { SiteShell } from "@/components/layout/site-shell";
import { CollectionPrivacyNotice } from "@/components/privacy/collection-notice";
import {
  ControlledSelect,
  FieldWrapper,
  type SelectOption,
} from "@/components/register/form-controls";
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
import { apiFetch } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import {
  getPrivacyPolicyMetadata,
  submitPrivacyGrievance,
  type GrievanceOfficerInfo,
  type GrievanceSubmitResponse,
  type PrivacyRequestCategory,
} from "@/lib/api/privacy";
import { useAuth } from "@/lib/auth";
import { isValidEmail } from "@/lib/validation";

interface InstitutionOption {
  id: string;
  name: string;
  code: string;
}

const CATEGORY_OPTIONS: SelectOption[] = [
  { value: "access", label: "Data access request" },
  { value: "correction", label: "Data correction / update" },
  { value: "erasure", label: "Account or data erasure" },
  { value: "consent_withdrawal", label: "Consent withdrawal inquiry" },
  { value: "minor_protection", label: "Child / parent-guardian privacy issue" },
  { value: "grievance", label: "Privacy grievance / complaint" },
  { value: "other", label: "Other privacy inquiry" },
];

export default function GrievancePage() {
  const { user } = useAuth();
  const [officer, setOfficer] = useState<GrievanceOfficerInfo>({
    name: "CampusGuard Privacy and Grievance Desk",
    email: null,
    privacy_contact_email: null,
    grievance_portal_path: "/grievance",
    email_contact_configured: false,
    contact_note:
      "Submit your inquiry below for tracked administrator review with a 48-hour acknowledgement SLA.",
    response_sla_hours: 48,
  });
  const [institutions, setInstitutions] = useState<InstitutionOption[]>([]);

  const [contactName, setContactName] = useState(user?.full_name ?? "");
  const [contactEmail, setContactEmail] = useState(user?.email ?? "");
  const [institutionId, setInstitutionId] = useState(
    user?.institution_id ?? "",
  );
  const [category, setCategory] = useState<PrivacyRequestCategory>("grievance");
  const [details, setDetails] = useState("");

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<GrievanceSubmitResponse | null>(
    null,
  );

  useEffect(() => {
    const controller = new AbortController();
    getPrivacyPolicyMetadata(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setOfficer(res.grievance_officer);
        }
      })
      .catch(() => {
        // Keep documented fallback metadata cleanly.
      });

    apiFetch<InstitutionOption[]>("/api/institutions", {
      skipAuth: true,
      skipAuthRedirect: true,
      signal: controller.signal,
    })
      .then((items) => {
        if (!controller.signal.aborted) {
          setInstitutions(items);
        }
      })
      .catch(() => {
        // Institution list is optional on public grievance requests.
      });

    return () => controller.abort();
  }, []);

  const institutionOptions: SelectOption[] = [
    { value: "", label: "Platform-wide / General" },
    ...institutions.map((item) => ({
      value: item.id,
      label: `${item.name} (${item.code})`,
    })),
  ];

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (contactName.trim().length < 2) {
      setFormError("Enter your name (at least 2 characters).");
      return;
    }
    if (!isValidEmail(contactEmail)) {
      setFormError("Enter a valid email address for follow-up.");
      return;
    }
    if (details.trim().length < 10) {
      setFormError("Describe your privacy request or grievance (at least 10 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitPrivacyGrievance(
        {
          contact_name: contactName.trim(),
          contact_email: contactEmail.trim().toLowerCase(),
          category,
          details: details.trim(),
          institution_id: user?.institution_id || institutionId || null,
        },
        Boolean(user),
      );
      setSubmitted(res);
      setDetails("");
    } catch (err) {
      setFormError(
        formatApiError(err, "Unable to submit privacy request right now.", {
          rateLimit: "Too many grievance submissions from this network. Try again later.",
        }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SiteShell>
      <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="space-y-3">
          <Badge variant="secondary">Grievance redressal</Badge>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink">
            Privacy Officer and Grievance Desk
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground">
            Submit questions, correction requests, parent or guardian child-data
            inquiries, or complaints about personal information handling.
          </p>
        </div>

        <div className="mt-6 grid gap-6">
          <Card accent="blue">
            <CardHeader className="border-b border-border">
              <div className="flex items-center gap-2">
                <Mail className="size-4 text-primary" strokeWidth={1.6} aria-hidden="true" />
                <CardTitle>Designated Grievance Officer contact</CardTitle>
              </div>
              <CardDescription>
                Prototype privacy desk point of contact for Data Principal grievances.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-md border border-border bg-background p-3.5">
                <p className="text-xs text-muted-foreground">Contact desk</p>
                <p className="mt-1 font-medium text-foreground">{officer.name}</p>
                {officer.email ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Email:{" "}
                    <a
                      href={`mailto:${officer.email}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {officer.email}
                    </a>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Tracked intake form below generates a GRV reference for your
                    institution or platform privacy administrator.
                  </p>
                )}
              </div>
              <div className="rounded-md border border-border bg-background p-3.5">
                <p className="text-xs text-muted-foreground">
                  Privacy desk and target response
                </p>
                <p className="mt-1 font-medium text-foreground">
                  {officer.privacy_contact_email ? (
                    <a
                      href={`mailto:${officer.privacy_contact_email}`}
                      className="text-primary hover:underline"
                    >
                      {officer.privacy_contact_email}
                    </a>
                  ) : (
                    "Online Grievance Desk (Active)"
                  )}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Target acknowledgement: within {officer.response_sla_hours} hours
                </p>
              </div>
            </CardContent>
          </Card>

          <CollectionPrivacyNotice
            title="Notice before submitting a privacy request"
            purpose="Contact details and request descriptions are used solely to review and resolve your privacy grievance or Data Principal request."
            retention="Requests remain scoped to the selected institution (or platform privacy desk) and are scrubbed on account erasure."
          />

          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Submit a grievance or rights request</CardTitle>
              <CardDescription>
                You can also manage instant exports, consent withdrawal, and account
                erasure directly from{" "}
                <Link href="/app/profile#privacy-controls" className="text-primary hover:underline">
                  Account Privacy Controls
                </Link>
                .
              </CardDescription>
            </CardHeader>

            <CardContent>
              {submitted ? (
                <div className="space-y-4 rounded-md border border-success/30 bg-success-subtle p-4 text-sm">
                  <div className="flex items-center gap-2 font-semibold text-success">
                    <CheckCircle2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Request recorded ({submitted.reference})
                  </div>
                  <p className="text-muted-foreground">{submitted.message}</p>
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setSubmitted(null)}
                    >
                      Submit another inquiry
                    </Button>
                    <Link
                      href="/privacy"
                      className={buttonVariants({ variant: "ghost", size: "sm" })}
                    >
                      Return to Privacy Notice
                    </Link>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-4">
                  {formError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger-subtle p-3 text-sm text-danger"
                    >
                      <ShieldAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FieldWrapper id="grv-name" label="Your name">
                      <Input
                        id="grv-name"
                        placeholder="Alex Rivera"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                      />
                    </FieldWrapper>

                    <FieldWrapper id="grv-email" label="Contact email">
                      <Input
                        id="grv-email"
                        type="email"
                        placeholder="name@example.test"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                      />
                    </FieldWrapper>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FieldWrapper id="grv-category" label="Request type">
                      <ControlledSelect
                        id="grv-category"
                        placeholder="Select request category"
                        value={category}
                        options={CATEGORY_OPTIONS}
                        onChange={(v) => setCategory(v as PrivacyRequestCategory)}
                      />
                    </FieldWrapper>

                    {!user?.institution_id && (
                      <FieldWrapper id="grv-institution" label="Institution" optional>
                        <ControlledSelect
                          id="grv-institution"
                          placeholder="Platform-wide / General"
                          value={institutionId}
                          options={institutionOptions}
                          onChange={(v) => setInstitutionId(v)}
                        />
                      </FieldWrapper>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="grv-details">Details</Label>
                    <textarea
                      id="grv-details"
                      rows={4}
                      maxLength={4000}
                      placeholder="Describe your privacy request, correction details, or concern (avoid unnecessary passwords or secrets)..."
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors duration-150 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35"
                    />
                  </div>

                  <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <Link
                      href="/privacy"
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Read Privacy Notice
                    </Link>
                    <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
                      {submitting ? "Submitting request..." : "Submit privacy request"}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </SiteShell>
  );
}
