import Link from "next/link";

import { BackendHealthPill } from "@/components/backend-health-pill";
import { SiteShell } from "@/components/layout/site-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const WORKFLOW_STEPS = [
  {
    number: "1",
    title: "Report",
    description:
      "Students and faculty submit suspicious emails, messages, or web links with optional screenshots.",
  },
  {
    number: "2",
    title: "Check",
    description:
      "Automated checks score phishing and malware indicators while treating submitted content as untrusted text.",
  },
  {
    number: "3",
    title: "Connect",
    description:
      "Related campus reports sharing senders, URLs, or patterns are linked inside your institution.",
  },
  {
    number: "4",
    title: "Respond",
    description:
      "Security administrators review investigation notes and approve any suggested response step before execution.",
  },
  {
    number: "5",
    title: "Record",
    description:
      "Every triage change, note, approval, and resolution is preserved in a read-only audit log.",
  },
] as const;

const INCLUDED_ITEMS = [
  {
    title: "Incident reporting and intake",
    description:
      "Guided reporting for phishing, suspicious logins, malware, and data exposure with attachment checks.",
  },
  {
    title: "Institution isolation",
    description:
      "Every report, user directory, dashboard metric, and audit entry stays strictly scoped to one institution.",
  },
  {
    title: "Triage workflow and notes",
    description:
      "Structured review steps, assignment tracking, private analyst notes, and reporter-visible updates.",
  },
  {
    title: "Human approval gate",
    description:
      "Proposed responses and severity changes require explicit review by an authorized administrator.",
  },
  {
    title: "Related-incident correlation",
    description:
      "Graph views connect recurring domains, accounts, and departments involved in a single campaign.",
  },
  {
    title: "Leak and anomaly monitoring",
    description:
      "Dedicated views for synthetic credential exposure feeds and unusual campus network activity.",
  },
  {
    title: "Attack path simulations",
    description:
      "Digital twin scenarios model potential lateral movement and are labeled clearly as estimates.",
  },
  {
    title: "Read-only audit trail",
    description:
      "Searchable administrative event history with formula-safe CSV export for institutional review.",
  },
] as const;

const AUDIENCES = [
  {
    role: "Students",
    summary:
      "Forward suspicious messages or campus portal links in under a minute without guessing who to email. Follow status updates from your own report list and receive plain-language resolution notes.",
  },
  {
    role: "Faculty",
    summary:
      "Report targeted phishing, compromised lab accounts, or accidental file exposure affecting classes and research groups. Track aggregate department incident trends without exposing sensitive individual reports.",
  },
  {
    role: "Administrators",
    summary:
      "Manage a single institutional queue with strict lifecycle controls, internal investigation threads, and user approval tools. Broadcast verified security advisories across campus and export audit logs when needed.",
  },
] as const;

export default function LandingPage() {
  return (
    <SiteShell>
      {/* Hero */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="grid items-start gap-10 lg:grid-cols-12 lg:items-center">
            <div className="flex flex-col gap-5 lg:col-span-7">
              <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground sm:text-[42px] sm:leading-[1.15]">
                Report suspicious activity. Get it handled.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
                A dedicated security reporting and response portal for colleges
                and universities. Students and faculty flag potential threats
                quickly, and campus administrators triage, investigate, and
                document every resolution in one place.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/register"
                  className={buttonVariants({ variant: "default" })}
                >
                  Create account
                </Link>
                <Link
                  href="/login"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Sign in
                </Link>
                <BackendHealthPill />
              </div>
            </div>

            {/* Static Sample Incident Summary Card */}
            <div className="lg:col-span-5">
              <Card>
                <CardHeader className="border-b border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-medium text-foreground">
                      INC-2026-0148
                    </span>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">Phishing</Badge>
                      <Badge variant="secondary">Under review</Badge>
                    </div>
                  </div>
                  <CardTitle className="pt-1">
                    Sample incident report
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <p className="text-sm leading-relaxed text-foreground">
                    Email claims campus single sign-on credentials expire today
                    and directs recipients to fake-registrar.example.test.
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                    <span>Department: Computer Science</span>
                    <span>Assigned to: Campus security</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="border-b border-border bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
          <div className="mb-8 max-w-2xl">
            <h2 className="font-sans text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              How it works
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Five steps take each campus submission from initial intake through
              verified resolution and audit documentation.
            </p>
          </div>

          <div className="grid divide-y divide-border rounded-lg border border-border bg-surface md:grid-cols-5 md:divide-x md:divide-y-0">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.number} className="flex flex-col gap-2 p-5">
                <span className="text-xs font-medium text-muted-foreground">
                  Step {step.number}
                </span>
                <h3 className="text-sm font-semibold text-foreground">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* What's included */}
      <section id="whats-included" className="border-b border-border">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
          <div className="mb-8 max-w-2xl">
            <h2 className="font-sans text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              What&apos;s included
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Built around multi-institution tenant boundaries, explicit
              administrator review, and traceable record keeping.
            </p>
          </div>

          <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {INCLUDED_ITEMS.map((item) => (
              <div
                key={item.title}
                className="border-b border-border pb-5"
              >
                <dt className="text-sm font-semibold text-foreground">
                  {item.title}
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {item.description}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Who it's for */}
      <section id="who-its-for" className="bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
          <div className="mb-8 max-w-2xl">
            <h2 className="font-sans text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Who it&apos;s for
            </h2>
          </div>

          <div className="grid gap-8 md:grid-cols-3">
            {AUDIENCES.map((item) => (
              <div
                key={item.role}
                className="rounded-lg border border-border bg-background p-5"
              >
                <h3 className="text-base font-semibold text-foreground">
                  {item.role}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {item.summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
