"use client";

import { BarChart3, FileWarning, ScanSearch } from "lucide-react";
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
import { MOTION_EASE, TONE_CLASSES, VIEWPORT_ONCE } from "@/lib/motion";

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
      className="scroll-mt-16 bg-background py-14 lg:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <MotionReveal className="mb-12 max-w-2xl">
          <h2
            id="features-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            Built for reporting, triage, and oversight
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Every role works from the same verified source of truth, with clear
            visibility into status and responsibility.
          </p>
        </MotionReveal>

        <div className="flex flex-col gap-16 lg:gap-20">
          {/* Feature Row 1: Report once, track to resolution (Coral) */}
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <MotionReveal className="flex flex-col gap-3.5 lg:col-span-5">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.coral.iconBox}`}
                >
                  <FileWarning className="size-4" strokeWidth={1.75} />
                </span>
                <p className={`text-xs font-medium ${TONE_CLASSES.coral.textDark}`}>
                  Incident intake and tracking
                </p>
              </div>
              <h3 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
                Report once, track to resolution
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Students and faculty submit structured reports with screenshots
                and URLs stored safely as text. Everyone involved follows clear
                status updates instead of losing track across email threads.
              </p>
              <ul className="space-y-2 pt-1 text-sm text-foreground">
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-coral-dark">
                    -
                  </span>
                  <span>Unique reference number generated per report</span>
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-coral-dark">
                    -
                  </span>
                  <span>Validated image screenshots up to 5 MB each</span>
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-coral-dark">
                    -
                  </span>
                  <span>
                    Separate internal analyst notes and reporter updates
                  </span>
                </li>
              </ul>
            </MotionReveal>

            <MotionReveal delay={0.08} className="lg:col-span-7">
              <div
                className={`rounded-lg border border-border bg-surface p-4 shadow-sm transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0 sm:p-5 ${TONE_CLASSES.coral.topBorder}`}
              >
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
                  <span className="text-xs font-medium text-foreground">
                    Recent reports
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Sample data
                  </span>
                </div>

                <div className="divide-y divide-border text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-medium text-primary-dark">
                        INC-2026-0041
                      </span>
                      <span className="text-xs text-foreground">
                        Unexpected password prompt
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="amber">Suspicious login</Badge>
                      <Badge variant="secondary">Under review</Badge>
                    </div>
                  </div>

                  {/* Expanded Row */}
                  <div className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-medium text-primary-dark">
                          INC-2026-0042
                        </span>
                        <span className="text-xs font-medium text-foreground">
                          Fake registrar login email
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="coral">Phishing</Badge>
                        <Badge variant="warning">High</Badge>
                      </div>
                    </div>
                    <div className="mt-2.5 rounded-md border border-border bg-background p-3 text-xs text-muted-foreground">
                      <p className="text-foreground">
                        Submitted with 1 screenshot and domain{" "}
                        <span className="font-mono text-primary-dark">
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
                      <span className="font-mono text-xs font-medium text-primary-dark">
                        INC-2026-0039
                      </span>
                      <span className="text-xs text-foreground">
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

          {/* Feature Row 2: Check a message before you click (Amber) */}
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <MotionReveal delay={0.08} className="order-2 lg:order-1 lg:col-span-7">
              <div
                className={`rounded-lg border border-border bg-surface p-4 shadow-sm transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0 sm:p-5 ${TONE_CLASSES.amber.topBorder}`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                  <span className="text-xs font-medium text-foreground">
                    Message check preview
                  </span>
                  <Badge variant="destructive">Likely phishing</Badge>
                </div>

                <div className="rounded-md border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground">
                  URGENT: Tuition account access expires tonight. Confirm your
                  campus password at https://sso-billing.example.test/verify
                </div>

                <div className="mt-4 flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">
                      Risk <MotionCountUp value={82} /> / 100
                    </span>
                    <span className="text-[11px] text-coral-dark">
                      High indicator match
                    </span>
                  </div>
                  <MotionProgressBar
                    percent={82}
                    onView
                    barClassName="bg-danger"
                  />
                </div>

                <div className="mt-4 border-t border-border pt-3">
                  <p className="text-xs font-medium text-foreground">
                    What we noticed
                  </p>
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
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.amber.iconBox}`}
                >
                  <ScanSearch className="size-4" strokeWidth={1.75} />
                </span>
                <p className={`text-xs font-medium ${TONE_CLASSES.amber.textDark}`}>
                  Self-service message check
                </p>
              </div>
              <h3 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
                Check a message before you click
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Paste suspicious message text or a web address to get a clear
                risk estimate and plain-language reasons without opening the
                link.
              </p>
              <ul className="space-y-2 pt-1 text-sm text-foreground">
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-amber-dark">
                    -
                  </span>
                  <span>Submitted URLs are never visited automatically</span>
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-amber-dark">
                    -
                  </span>
                  <span>
                    Clear explanations highlight urgent lures and lookalike
                    domains
                  </span>
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-amber-dark">
                    -
                  </span>
                  <span>One step to escalate suspicious cases to security</span>
                </li>
              </ul>
            </MotionReveal>
          </div>

          {/* Feature Row 3: A clear view for administrators (Violet) */}
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <MotionReveal className="flex flex-col gap-3.5 lg:col-span-5">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.violet.iconBox}`}
                >
                  <BarChart3 className="size-4" strokeWidth={1.75} />
                </span>
                <p
                  className={`text-xs font-medium ${TONE_CLASSES.violet.textDark}`}
                >
                  Operations and reporting
                </p>
              </div>
              <h3 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
                A clear view for administrators
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Campus administrators get one institution-scoped queue with
                incident trends, department counts, and an immutable record of
                every decision.
              </p>
              <ul className="space-y-2 pt-1 text-sm text-foreground">
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-violet-dark">
                    -
                  </span>
                  <span>Filter queues by status, severity, owner, and dept</span>
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-violet-dark">
                    -
                  </span>
                  <span>
                    Broadcast verified security advisories across campus
                  </span>
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="text-violet-dark">
                    -
                  </span>
                  <span>Export filtered audit records safely to CSV</span>
                </li>
              </ul>
            </MotionReveal>

            <MotionReveal delay={0.08} className="lg:col-span-7">
              <div
                className={`rounded-lg border border-border bg-surface p-4 shadow-sm transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0 sm:p-5 ${TONE_CLASSES.violet.topBorder}`}
              >
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
                  <span className="text-xs font-medium text-foreground">
                    Administrator overview
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Sample data
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-md border border-border border-t-2 border-t-primary bg-background p-3">
                    <p className="text-xs text-muted-foreground">
                      Open incidents
                    </p>
                    <p className="mt-1 text-2xl font-normal text-primary-dark">
                      <MotionCountUp value={14} />
                    </p>
                  </div>
                  <div className="rounded-md border border-border border-t-2 border-t-coral bg-background p-3">
                    <p className="text-xs text-muted-foreground">
                      High or critical open
                    </p>
                    <p className="mt-1 text-2xl font-normal text-coral-dark">
                      <MotionCountUp value={3} />
                    </p>
                  </div>
                </div>

                {/* Animated Plain SVG Line Chart Using Theme Tokens */}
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
                      strokeWidth="2.25"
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
                  <div className="flex items-center justify-between py-2">
                    <span className="text-foreground">
                      INC-2026-0042 assigned to campus analyst
                    </span>
                    <span className="text-muted-foreground">12m ago</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-foreground">
                      Campus phishing advisory sent to active users
                    </span>
                    <span className="text-muted-foreground">2h ago</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-foreground">
                      INC-2026-0039 marked resolved with action
                    </span>
                    <span className="text-muted-foreground">Yesterday</span>
                  </div>
                </div>
              </div>
            </MotionReveal>
          </div>
        </div>

        {/* Compact "Also included" Two-Column Text List */}
        <MotionReveal className="mt-16 border-t border-border pt-12">
          <h3 className="font-serif text-xl font-semibold text-foreground sm:text-2xl">
            Also included
          </h3>
          <MotionStaggerGroup className="mt-6 grid gap-x-10 gap-y-5 sm:grid-cols-2">
            {ALSO_INCLUDED.map((item) => (
              <MotionStaggerItem
                key={item.title}
                className="border-b border-border pb-4"
              >
                <dt className="text-sm font-semibold text-foreground">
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
    </section>
  );
}
