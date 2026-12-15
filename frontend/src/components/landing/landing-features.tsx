"use client";

import { BarChart3, Check, FileWarning, ScanSearch } from "lucide-react";
import { motion } from "motion/react";

import {
  MotionCountUp,
  MotionProgressBar,
  MotionReveal,
  MotionStaggerGroup,
  MotionStaggerItem,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { MOTION_EASE, VIEWPORT_ONCE } from "@/lib/motion";

const ALSO_INCLUDED = [
  {
    title: "Threat connections",
    description:
      "Links recurring URLs, domains, and target departments across separate campus submissions.",
  },
  {
    title: "Investigation support",
    description:
      "Helps analysts summarize evidence and review reporter updates alongside private notes.",
  },
  {
    title: "Approval workflow",
    description:
      "Requires explicit administrator review before any suggested response plan moves forward.",
  },
  {
    title: "Data leak checks",
    description:
      "Surfaces synthetic credential and domain exposure notices scoped to your institution.",
  },
  {
    title: "Login pattern review",
    description:
      "Tracks recent sign-in history and flags unusual authentication spikes for administrator review.",
  },
  {
    title: "Awareness quizzes",
    description:
      "Provides practical phishing checks and campus hygiene reminders for students and staff.",
  },
  {
    title: "Notifications",
    description:
      "Notifies reporters of status updates and alerts administrators when high-risk reports arrive.",
  },
  {
    title: "Audit logs",
    description:
      "Maintains a searchable, read-only history of triage actions with safe CSV export.",
  },
] as const;

export function LandingFeatures() {
  const prefersReduced = useSafeReducedMotion();

  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="scroll-mt-16"
    >
      {/* Band 1 (White): Section Header + Feature Row 1 (5 cols text / 7 cols preview) */}
      <div className="bg-surface py-16 lg:py-24">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <MotionReveal className="mb-12 max-w-2xl">
            <h2
              id="features-heading"
              className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
            >
              Built for reporting, triage, and oversight
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
              Every role works from the same verified source of truth, with
              clear visibility into status and responsibility.
            </p>
          </MotionReveal>

          <div className="grid items-center gap-10 lg:grid-cols-12">
            <MotionReveal className="flex flex-col gap-3.5 lg:col-span-5">
              <div className="flex items-center gap-2.5 text-primary-hover">
                <FileWarning
                  className="size-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium">
                  Incident intake and tracking
                </span>
              </div>
              <h3 className="font-serif text-2xl font-semibold tracking-tight text-ink">
                Report once, track to resolution
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Students and faculty submit structured reports with screenshots
                and URLs stored safely as text. Everyone involved follows clear
                status updates instead of losing track across email threads.
              </p>
              <ul className="space-y-2.5 pt-1 text-sm text-ink">
                <li className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>Unique reference number generated per report</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>Validated image screenshots up to 5 MB each</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>
                    Separate internal analyst notes and reporter updates
                  </span>
                </li>
              </ul>
            </MotionReveal>

            <MotionReveal delay={0.08} className="lg:col-span-7">
              <div className="rounded-lg border border-border border-t-[3px] border-t-primary bg-surface p-4 shadow-md transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:hover:translate-y-0 sm:p-5">
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
                  <span className="text-xs font-medium text-ink">
                    Recent reports
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Sample data
                  </span>
                </div>

                <div className="divide-y divide-border text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-medium text-primary-hover">
                        INC-2026-0041
                      </span>
                      <span className="text-xs text-ink">
                        Unexpected password prompt
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary">Suspicious login</Badge>
                      <Badge variant="outline">Under review</Badge>
                    </div>
                  </div>

                  {/* Expanded Row */}
                  <div className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-medium text-primary-hover">
                          INC-2026-0042
                        </span>
                        <span className="text-xs font-medium text-ink">
                          Fake registrar login email
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="default">Phishing</Badge>
                        <Badge variant="warning">High</Badge>
                      </div>
                    </div>
                    <div className="mt-2.5 rounded-md border border-border bg-background p-3 text-xs text-muted-foreground">
                      <p className="text-ink">
                        Submitted with 1 screenshot and domain{" "}
                        <span className="font-mono text-primary-hover">
                          login-registrar.example.test
                        </span>
                        .
                      </p>
                      <p className="mt-1.5">
                        Owner: Campus security admin · Update shared with
                        reporter
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-medium text-primary-hover">
                        INC-2026-0039
                      </span>
                      <span className="text-xs text-ink">
                        Shared drive link inquiry
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="teal">Data exposure</Badge>
                      <Badge variant="success">Resolved</Badge>
                    </div>
                  </div>
                </div>
              </div>
            </MotionReveal>
          </div>
        </div>
      </div>

      {/* Band 2 (Sky-100): Reversed Feature Row 2 (7 cols preview / 5 cols text) */}
      <div className="border-y border-border bg-sky-100 py-16 lg:py-24">
        <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <MotionReveal
            delay={0.08}
            className="order-2 lg:order-1 lg:col-span-7"
          >
            <div className="rounded-lg border border-border border-t-[3px] border-t-amber bg-surface p-4 shadow-md transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:hover:translate-y-0 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <span className="text-xs font-medium text-ink">
                  Message check preview
                </span>
                <Badge variant="destructive">Likely phishing</Badge>
              </div>

              <div className="rounded-md border border-border bg-background p-3 font-mono text-xs leading-relaxed text-ink">
                URGENT: Tuition account access expires tonight. Confirm your
                campus password at https://sso-billing.example.test/verify
              </div>

              <div className="mt-4 flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    Risk <MotionCountUp value={82} /> / 100
                  </span>
                  <span className="text-[11px] font-medium text-danger">
                    High indicator match
                  </span>
                </div>
                <MotionProgressBar
                  percent={82}
                  onView
                  barClassName="bg-danger"
                  trackClassName="bg-sky-100"
                />
              </div>

              <div className="mt-4 border-t border-border pt-3">
                <p className="text-xs font-medium text-ink">What we noticed</p>
                <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">
                  <li className="flex gap-2">
                    <span aria-hidden="true">-</span>
                    <span>
                      Urgent deadline paired with a request to enter campus
                      login credentials.
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span aria-hidden="true">-</span>
                    <span>
                      External domain does not match your institution&apos;s
                      verified sign-in address.
                    </span>
                  </li>
                </ul>
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Sample result. Automated estimate.
                </p>
              </div>
            </div>
          </MotionReveal>

          <MotionReveal className="order-1 flex flex-col gap-3.5 lg:order-2 lg:col-span-5">
            <div className="flex items-center gap-2.5 text-primary-hover">
              <ScanSearch
                className="size-5 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="text-xs font-medium">
                Self-service message check
              </span>
            </div>
            <h3 className="font-serif text-2xl font-semibold tracking-tight text-ink">
              Check a message before you click
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Paste suspicious message text or a web address to get a clear risk
              estimate and plain-language reasons without opening the link.
            </p>
            <ul className="space-y-2.5 pt-1 text-sm text-ink">
              <li className="flex items-start gap-2.5">
                <Check
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span>Submitted URLs are never visited automatically</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span>
                  Clear explanations highlight urgent lures and lookalike
                  domains
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span>One step to escalate suspicious cases to security</span>
              </li>
            </ul>
          </MotionReveal>
        </div>
      </div>

      {/* Band 3 (White): Feature Row 3 (5 cols text / 7 cols preview) + Also included */}
      <div className="bg-surface py-16 lg:py-24">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <MotionReveal className="flex flex-col gap-3.5 lg:col-span-5">
              <div className="flex items-center gap-2.5 text-primary-hover">
                <BarChart3
                  className="size-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium">
                  Operations and reporting
                </span>
              </div>
              <h3 className="font-serif text-2xl font-semibold tracking-tight text-ink">
                A clear view for administrators
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Campus administrators get one institution-scoped queue with
                incident trends, department counts, and an immutable record of
                every decision.
              </p>
              <ul className="space-y-2.5 pt-1 text-sm text-ink">
                <li className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>Filter queues by status, severity, owner, and dept</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>
                    Broadcast verified security advisories across campus
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>Export filtered audit records safely to CSV</span>
                </li>
              </ul>
            </MotionReveal>

            <MotionReveal delay={0.08} className="lg:col-span-7">
              <div className="rounded-lg border border-border border-t-[3px] border-t-teal bg-surface p-4 shadow-md transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:hover:translate-y-0 sm:p-5">
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
                  <span className="text-xs font-medium text-ink">
                    Administrator overview
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Sample data
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-md border border-border bg-background p-3">
                    <p className="text-xs text-muted-foreground">
                      Open incidents
                    </p>
                    <p className="mt-1 text-2xl font-semibold text-primary-hover">
                      <MotionCountUp value={14} />
                    </p>
                  </div>
                  <div className="rounded-md border border-border bg-background p-3">
                    <p className="text-xs text-muted-foreground">
                      High or critical open
                    </p>
                    <p className="mt-1 text-2xl font-semibold text-danger">
                      <MotionCountUp value={3} />
                    </p>
                  </div>
                </div>

                {/* Animated Plain SVG Line Chart in Primary Blue */}
                <div className="mt-4 rounded-md border border-border bg-background p-3">
                  <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span>Daily report volume (14 days)</span>
                    <span>Peak: 7 reports</span>
                  </div>
                  <svg
                    viewBox="0 0 360 88"
                    className="h-20 w-full"
                    role="img"
                    aria-label="Sample 14-day incident volume line chart"
                  >
                    <line
                      x1="0"
                      y1="20"
                      x2="360"
                      y2="20"
                      stroke="var(--border)"
                      strokeWidth="1"
                    />
                    <line
                      x1="0"
                      y1="50"
                      x2="360"
                      y2="50"
                      stroke="var(--border)"
                      strokeWidth="1"
                    />
                    <line
                      x1="0"
                      y1="80"
                      x2="360"
                      y2="80"
                      stroke="var(--border)"
                      strokeWidth="1"
                    />
                    <motion.polyline
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points="4,66 32,58 60,62 88,44 116,48 144,30 172,38 200,52 228,24 256,34 284,42 312,26 340,32 356,22"
                      initial={{ pathLength: 0, opacity: 0.4 }}
                      animate={
                        prefersReduced
                          ? { pathLength: 1, opacity: 1 }
                          : undefined
                      }
                      whileInView={
                        prefersReduced
                          ? undefined
                          : { pathLength: 1, opacity: 1 }
                      }
                      viewport={VIEWPORT_ONCE}
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { duration: 0.9, ease: MOTION_EASE }
                      }
                    />
                  </svg>
                </div>

                <div className="mt-4 divide-y divide-border border-t border-border text-xs">
                  <div className="flex items-center justify-between gap-2 py-2">
                    <span className="text-ink">
                      INC-2026-0042 assigned to campus analyst
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      12m ago
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2">
                    <span className="text-ink">
                      Campus phishing advisory sent to active users
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      2h ago
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2">
                    <span className="text-ink">
                      INC-2026-0039 marked resolved with action
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      Yesterday
                    </span>
                  </div>
                </div>
              </div>
            </MotionReveal>
          </div>

          {/* Compact Two-Column "Also included" Text List */}
          <MotionReveal className="mt-16 border-t border-border pt-12">
            <h3 className="font-serif text-xl font-semibold text-ink sm:text-2xl">
              Also included
            </h3>
            <MotionStaggerGroup className="mt-6 grid gap-x-10 gap-y-5 sm:grid-cols-2">
              {ALSO_INCLUDED.map((item) => (
                <MotionStaggerItem
                  key={item.title}
                  className="border-b border-border pb-4"
                >
                  <dt className="text-sm font-semibold text-ink">
                    {item.title}
                  </dt>
                  <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {item.description}
                  </dd>
                </MotionStaggerItem>
              ))}
            </MotionStaggerGroup>
          </MotionReveal>
        </div>
      </div>
    </section>
  );
}
