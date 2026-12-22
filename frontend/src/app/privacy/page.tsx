"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Shield, SlidersHorizontal } from "lucide-react";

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
import {
  getPrivacyPolicyMetadata,
  type PrivacyPolicyResponse,
} from "@/lib/api/privacy";
import { BRAND_NAME } from "@/lib/brand";
import { usePrivacyConsent } from "@/lib/privacy-consent";

const FALLBACK_POLICY: PrivacyPolicyResponse = {
  policy_version: "dpdp-readiness-v1",
  legal_compliance_notice:
    "CampusGuard implements technical privacy and DPDP-readiness safeguards in a prototype educational cybersecurity environment. It has not undergone formal statutory certification or independent legal audit and does not claim certified legal compliance.",
  purposes: [
    {
      key: "account_identity",
      title: "Institutional account verification and access control",
      description:
        "Name, campus email, role, department, and institutional IDs are processed solely to verify institutional membership, enforce tenant isolation, and govern role-based permissions.",
      legal_basis: "Necessary for requested account access",
      optional: false,
    },
    {
      key: "incident_reporting",
      title: "Incident reporting, investigation briefs and human approval",
      description:
        "Incident descriptions, optional suspicious URLs, and uploaded screenshots stay isolated inside your institution for security review, investigation brief synthesis, and explicit human approval decisions.",
      legal_basis: "Requested security reporting",
      optional: false,
    },
    {
      key: "threat_scanning",
      title: "Link and message threat checking",
      description:
        "Scans run local models and transparent heuristics; personal identifiers are redacted before saving a 200-character preview alongside a SHA-256 hash.",
      legal_basis: "Requested scan utility",
      optional: false,
    },
    {
      key: "login_security",
      title: "Authentication audit and anomaly defense",
      description:
        "Sign-in timestamps, IP addresses, and user agents detect brute-force attacks and password spraying while keeping an institutional security audit trail.",
      legal_basis: "Account and platform security safeguard",
      optional: false,
    },
    {
      key: "external_ai_redacted",
      title: "Optional PII-redacted external AI explanations",
      description:
        "Disabled unless you explicitly opt in (and are 18+). Personal emails, phones, IDs, payment handles, secrets, and IP addresses are redacted automatically before sending sanitized text to Gemini.",
      legal_basis: "Explicit opt-in consent",
      optional: true,
    },
    {
      key: "optional_analytics",
      title: "Optional usability analytics",
      description:
        "Disabled by default and never preselected. Third-party advertising trackers are never loaded.",
      legal_basis: "Explicit opt-in consent",
      optional: true,
    },
  ],
  retention_schedule: [
    {
      record_type: "Verification and password reset tokens",
      retention_days: 30,
      purpose: "Single-use verification and recovery token expiry cleanup.",
    },
    {
      record_type: "Revoked or expired refresh tokens",
      retention_days: 30,
      purpose: "Session rotation and replay defense.",
    },
    {
      record_type: "Login attempt history",
      retention_days: 90,
      purpose: "Brute-force defense and login anomaly visibility.",
    },
    {
      record_type: "Scan previews and SHA-256 digests",
      retention_days: 180,
      purpose: "Recent scan history (PII-redacted 200-character preview and hash only).",
    },
    {
      record_type: "Read notifications",
      retention_days: 90,
      purpose: "Incident status alerts and announcements.",
    },
    {
      record_type: "Closed security incidents",
      retention_days: 365,
      purpose:
        "Institutional security investigation and audit retention guideline (reviewed manually rather than auto-deleted blindly).",
    },
    {
      record_type: "Investigation briefs and human approval decisions",
      retention_days: 365,
      purpose:
        "Institutional security investigation traceability and advisory approval audit records (reviewed administratively before archival; demo workspaces purge on exit/expiry).",
    },
    {
      record_type: "Interactive judge demo workspaces",
      retention_days: 1,
      purpose:
        "Isolated synthetic demo sessions auto-expire after 120 minutes or immediately on exit.",
    },
  ],
  minor_protections:
    "Accounts declared as under 18 require an affirmative parent or guardian consent declaration checkbox during signup (recorded as a self-attested declaration only in this prototype, not independent identity verification) and permanently disable optional external AI sharing and optional tracking.",
  ai_redaction_summary:
    "External AI explanations run only when explicitly consented by eligible adult accounts, after automated PII redaction of emails, phone numbers, national/campus IDs, cards/UPIs, URL credentials, query secrets, API tokens, and IPs.",
  grievance_officer: {
    name: "CampusGuard Privacy and Grievance Desk",
    email: null,
    privacy_contact_email: null,
    grievance_portal_path: "/grievance",
    email_contact_configured: false,
    contact_note:
      "Submit privacy requests, correction inquiries, or grievances directly through the tracked CampusGuard Grievance Desk (/grievance).",
    response_sla_hours: 48,
  },
};

export default function PrivacyPolicyPage() {
  const { openPreferences, optionalAnalyticsEnabled } = usePrivacyConsent();
  const [policy, setPolicy] = useState<PrivacyPolicyResponse>(FALLBACK_POLICY);

  useEffect(() => {
    const controller = new AbortController();
    getPrivacyPolicyMetadata(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setPolicy(res);
        }
      })
      .catch(() => {
        // Keep documented fallback disclosure visible cleanly if backend is offline.
      });
    return () => controller.abort();
  }, []);

  return (
    <SiteShell>
      <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">Policy {policy.policy_version}</Badge>
            <Badge variant="outline">DPDP readiness safeguards</Badge>
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {BRAND_NAME} Privacy Notice and Data Rights
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-muted-foreground">
            Clear summary of what personal information CampusGuard collects, why it
            is processed, how long records are kept, how children&apos;s data and
            AI inputs are protected, and how you can access, withdraw consent, or
            erase your data.
          </p>
        </div>

        <div
          role="note"
          className="mt-6 rounded-lg border border-border bg-sky-100/70 p-4 text-sm leading-relaxed text-foreground"
        >
          <p className="font-semibold">Compliance verification notice</p>
          <p className="mt-1 text-muted-foreground">
            {policy.legal_compliance_notice}
          </p>
        </div>

        <div className="mt-8 grid gap-6">
          <Card accent="blue">
            <CardHeader className="border-b border-border">
              <CardTitle>Purposes of processing and data minimization</CardTitle>
              <CardDescription>
                We collect only fields needed to verify institutional access, handle
                reported cyber threats, and safeguard accounts.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {policy.purposes.map((item) => (
                <div
                  key={item.key}
                  className="rounded-md border border-border bg-background p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-foreground">
                      {item.title}
                    </h2>
                    <Badge variant={item.optional ? "secondary" : "default"}>
                      {item.optional ? "Optional opt-in" : "Core security"}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                  <p className="mt-2 text-xs text-foreground">
                    <span className="font-medium">Basis:</span> {item.legal_basis}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card accent="teal" id="children">
              <CardHeader className="border-b border-border">
                <CardTitle>Children&apos;s personal information safeguards</CardTitle>
                <CardDescription>
                  Special protections applied when a user declares age under 18.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
                <p>{policy.minor_protections}</p>
                <ul className="list-disc space-y-1 pl-5 text-xs">
                  <li>
                    Self-attested parent or legal guardian consent declaration required
                    at signup (identity not independently verified in prototype).
                  </li>
                  <li>Optional external AI sharing permanently blocked on minor accounts.</li>
                  <li>Optional tracking and usability analytics locked off automatically.</li>
                </ul>
              </CardContent>
            </Card>

            <Card accent="blue">
              <CardHeader className="border-b border-border">
                <CardTitle>AI PII redaction and consent rules</CardTitle>
                <CardDescription>
                  Personal information is scrubbed before optional external AI explanation.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
                <p>{policy.ai_redaction_summary}</p>
                <p className="text-xs">
                  Optional consent checkboxes are never preselected and can be withdrawn
                  at any time without losing core incident reporting or local ML scan
                  protection.
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Documented data retention schedule</CardTitle>
              <CardDescription>
                Records are bounded by automated retention cleanups matching these
                documented lifetimes.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Data category</th>
                    <th className="py-2.5 pr-4 font-medium">Maximum retention</th>
                    <th className="py-2.5 font-medium">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {policy.retention_schedule.map((row) => (
                    <tr key={row.record_type}>
                      <td className="py-3 pr-4 font-medium text-foreground">
                        {row.record_type}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 text-xs text-primary">
                        {row.retention_days} {row.retention_days === 1 ? "day" : "days"}
                      </td>
                      <td className="py-3 text-xs text-muted-foreground">
                        {row.purpose}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card id="rights">
            <CardHeader className="border-b border-border">
              <CardTitle>Your data rights, choices, and grievance redressal</CardTitle>
              <CardDescription>
                Access your exported records, update or withdraw consent, erase your
                account, or contact the Grievance Officer.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 rounded-md border border-border bg-background p-4 text-xs leading-relaxed sm:grid-cols-2">
                <div>
                  <p className="font-semibold text-foreground">Grievance Officer</p>
                  <p className="mt-1 text-muted-foreground">
                    {policy.grievance_officer.name}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {policy.grievance_officer.email ? (
                      <>
                        Email:{" "}
                        <a
                          href={`mailto:${policy.grievance_officer.email}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {policy.grievance_officer.email}
                        </a>
                      </>
                    ) : (
                      <>
                        Direct intake:{" "}
                        <Link
                          href={policy.grievance_officer.grievance_portal_path || "/grievance"}
                          className="font-medium text-primary hover:underline"
                        >
                          Tracked Grievance Desk (/grievance)
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    Privacy desk and response SLA
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {policy.grievance_officer.privacy_contact_email ? (
                      <>
                        Contact:{" "}
                        <a
                          href={`mailto:${policy.grievance_officer.privacy_contact_email}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {policy.grievance_officer.privacy_contact_email}
                        </a>
                      </>
                    ) : (
                      policy.grievance_officer.contact_note
                    )}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    Target response: within {policy.grievance_officer.response_sla_hours}{" "}
                    hours
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/app/profile#privacy-controls"
                  className={buttonVariants({ variant: "default" })}
                >
                  <Shield className="size-4" strokeWidth={1.6} aria-hidden="true" />
                  Manage consent, export, or erasure
                </Link>
                <Link
                  href="/grievance"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Submit a grievance or rights request
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  onClick={openPreferences}
                >
                  <SlidersHorizontal className="size-4" strokeWidth={1.6} aria-hidden="true" />
                  Privacy choices (
                  {optionalAnalyticsEnabled ? "Optional analytics on" : "Essential only"})
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </SiteShell>
  );
}
