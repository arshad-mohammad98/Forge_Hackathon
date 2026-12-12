import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardList,
  DatabaseZap,
  FileSearch,
  GraduationCap,
  LockKeyhole,
  MailWarning,
  Network,
  Radar,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { cn } from "cn";

import { BackendHealthPill } from "@/components/backend-health-pill";
import { SiteShell } from "@/components/layout/site-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Report",
    description:
      "Students and faculty submit suspicious emails, messages, URLs, or anomalies in seconds.",
    icon: MailWarning,
    tone: "text-primary bg-primary/10 border-primary/25",
  },
  {
    step: "02",
    title: "Analyze",
    description:
      "ML risk scoring and Gemini explanations evaluate threat indicators safely as untrusted data.",
    icon: FileSearch,
    tone: "text-primary bg-primary/10 border-primary/25",
  },
  {
    step: "03",
    title: "Connect",
    description:
      "Related campus reports and indicators are linked inside an institution-scoped threat graph.",
    icon: Network,
    tone: "text-warning bg-warning/10 border-warning/25",
  },
  {
    step: "04",
    title: "Respond",
    description:
      "AI proposes remediation steps, while campus admins review and explicitly approve every action.",
    icon: UserCheck,
    tone: "text-success bg-success/10 border-success/25",
  },
  {
    step: "05",
    title: "Audit",
    description:
      "Every triage status change, admin decision, and response step writes an audit log entry.",
    icon: ClipboardList,
    tone: "text-foreground bg-secondary border-border",
  },
] as const;

const PLATFORM_FEATURES = [
  {
    code: "M3",
    title: "Phishing Detection",
    description:
      "Automated risk scoring and indicator extraction for suspicious emails, spoofed logins, and malicious links.",
    icon: MailWarning,
  },
  {
    code: "M4",
    title: "Threat Graph",
    description:
      "Interactive correlation map linking shared domains, senders, and targets across an institution.",
    icon: Network,
  },
  {
    code: "M5",
    title: "AI Analyst",
    description:
      "Clear investigation briefs and context summaries grounded strictly in verified report evidence.",
    icon: Bot,
  },
  {
    code: "M5",
    title: "Approval Workflow",
    description:
      "Zero autonomous enforcement: AI suggests response plans that wait for explicit administrator approval.",
    icon: CheckCircle2,
  },
  {
    code: "M7",
    title: "Leak Detection",
    description:
      "Monitors synthetic and authorized breach feeds alongside campus network anomaly signals.",
    icon: DatabaseZap,
  },
  {
    code: "M8",
    title: "Attack Simulator",
    description:
      "Campus digital twin modeling probable attack paths (outputs explicitly labeled as estimates).",
    icon: Radar,
  },
  {
    code: "M9",
    title: "Awareness",
    description:
      "Role-aware security guidance and predictive risk trend estimates tailored for students and faculty.",
    icon: GraduationCap,
  },
  {
    code: "M6",
    title: "Audit Logs",
    description:
      "Immutable, institution-scoped audit trail recording every consequential analyst and admin action.",
    icon: ClipboardList,
  },
] as const;

export default function LandingPage() {
  return (
    <SiteShell>
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-border/70">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="flex flex-col gap-6 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-3">
                <Badge
                  variant="outline"
                  className="border-primary/35 bg-primary/10 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-primary"
                >
                  Multi-Institution Campus SOC
                </Badge>
                <BackendHealthPill />
              </div>

              <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.12]">
                Intelligent Threat Defense Built for{" "}
                <span className="text-primary">Educational Institutions</span>
              </h1>

              <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                Students and faculty report suspicious activity in seconds.
                CyberShield Campus correlates incidents with ML and AI
                explanations, then puts verified campus administrators in full
                control of every approved response and audit record.
              </p>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                <Link
                  href="/register"
                  className={cn(
                    buttonVariants({ variant: "default", size: "lg" }),
                    "h-11 gap-2 px-6 text-sm font-semibold shadow-sm",
                  )}
                >
                  Create Institution Account
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/login"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "lg" }),
                    "h-11 px-6 text-sm",
                  )}
                >
                  Sign In to Portal
                </Link>
              </div>
            </div>

            {/* Security Governance Card */}
            <div className="lg:col-span-5">
              <Card className="border-border/90 bg-card/90 shadow-lg">
                <CardHeader className="border-b border-border/70 pb-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs uppercase tracking-wider text-primary">
                      Security Guardrails
                    </span>
                    <Badge
                      variant="outline"
                      className="border-success/35 bg-success/10 font-mono text-[11px] text-success"
                    >
                      Human-in-the-Loop
                    </Badge>
                  </div>
                  <CardTitle className="pt-1 text-lg">
                    Built for Multi-Campus Isolation & Accountability
                  </CardTitle>
                  <CardDescription>
                    Every tenant operates inside strict institutional boundaries
                    with explicit approval gates.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3.5 pt-4 text-sm">
                  <div className="flex items-start gap-3 rounded-lg border border-border/70 bg-muted/40 p-3">
                    <LockKeyhole
                      className="mt-0.5 size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-medium text-foreground">
                        Tenant-Scoped Data Access
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Incidents, threat graphs, and audit records stay
                        strictly scoped to your institution.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 rounded-lg border border-border/70 bg-muted/40 p-3">
                    <ShieldCheck
                      className="mt-0.5 size-4 shrink-0 text-success"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-medium text-foreground">
                        Zero Unsupervised AI Actions
                      </p>
                      <p className="text-xs text-muted-foreground">
                        AI recommendations remain proposals until reviewed and
                        approved by an authorized admin.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 rounded-lg border border-border/70 bg-muted/40 p-3">
                    <ClipboardList
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-medium text-foreground">
                        End-to-End Audit Trail
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Account approvals, escalations, and containment actions
                        are logged with timestamps and actors.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works (5-Step Loop) */}
      <section id="how-it-works" className="border-b border-border/70 bg-card/25">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="mb-10 flex flex-col gap-2">
            <span className="font-mono text-xs uppercase tracking-wider text-primary">
              Core Loop
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              How It Works
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
              A closed-loop workflow connecting campus reporters, AI triage, and
              administrator governance.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {WORKFLOW_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <Card
                  key={item.step}
                  className="relative border-border/80 bg-card/85 transition-colors hover:border-primary/40"
                >
                  <CardHeader className="gap-3">
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "flex size-9 items-center justify-center rounded-lg border",
                          item.tone,
                        )}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-xs font-medium text-muted-foreground">
                        {item.step}
                      </span>
                    </div>
                    <CardTitle className="text-base">{item.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Platform Features Grid */}
      <section id="features">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="mb-10 flex flex-col gap-2">
            <span className="font-mono text-xs uppercase tracking-wider text-primary">
              Platform Modules
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Security Operations Across Campus
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
              Purpose-built capabilities spanning threat detection, graph
              correlation, proactive defense simulation, and campus awareness.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORM_FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card
                  key={feature.title}
                  className="border-border/80 bg-card/80 transition-colors hover:border-primary/40"
                >
                  <CardHeader className="gap-3">
                    <div className="flex items-center justify-between">
                      <span className="flex size-9 items-center justify-center rounded-lg border border-border bg-secondary/70 text-primary">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <Badge
                        variant="outline"
                        className="border-border bg-muted/50 font-mono text-[10px] text-muted-foreground"
                      >
                        {feature.code}
                      </Badge>
                    </div>
                    <CardTitle className="text-base">{feature.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {feature.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
