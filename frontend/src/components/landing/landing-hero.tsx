"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BellRing, ShieldAlert } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "cn";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import {
  MotionProgressBar,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { retryBackendConnection } from "@/lib/api/readiness";
import { BASE_TRANSITION, MOTION_EASE } from "@/lib/motion";

const SAMPLE_STEPS = [
  "New",
  "Under review",
  "Investigating",
  "Resolved",
  "Closed",
] as const;

export function LandingHero() {
  const prefersReduced = useSafeReducedMotion();
  const wakeState = useBackendReadiness({ autoCheckOnMount: true });
  const [stepIndex, setStepIndex] = useState(0);
  const [notifVisible, setNotifVisible] = useState(false);

  useEffect(() => {
    if (prefersReduced) {
      return;
    }
    const t1 = window.setTimeout(() => setStepIndex(1), 420);
    const t2 = window.setTimeout(() => setStepIndex(2), 780);
    const t3 = window.setTimeout(() => setNotifVisible(true), 1020);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [prefersReduced]);

  const activeStep = prefersReduced ? 2 : stepIndex;
  const showNotif = prefersReduced || notifVisible;

  return (
    <section
      aria-labelledby="landing-hero-heading"
      className="bg-wash-hero relative overflow-x-clip pt-16 lg:pt-24"
    >
      <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 pb-16 sm:px-6 lg:grid-cols-12 lg:pb-24">
        <div className="flex flex-col items-start gap-5 lg:col-span-6">
          <motion.div
            data-cg-motion="true"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { ...BASE_TRANSITION, delay: 0 }
            }
          >
            <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-100 px-3 py-1 text-xs font-medium text-primary-hover">
              Built for colleges and universities
            </span>
          </motion.div>

          <motion.h1
            id="landing-hero-heading"
            data-cg-motion="true"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { ...BASE_TRANSITION, delay: 0.08 }
            }
            className="font-serif text-4xl font-semibold tracking-tight text-ink sm:text-[48px] sm:leading-[1.12]"
          >
            Report suspicious activity. Get it{" "}
            <span className="relative inline-block whitespace-nowrap">
              handled
              <svg
                aria-hidden="true"
                viewBox="0 0 180 14"
                fill="none"
                className="pointer-events-none absolute -bottom-1.5 left-0 h-3 w-full"
                preserveAspectRatio="none"
              >
                <motion.path
                  d="M3 10.5C42 4.5 112 3.2 177 8.5"
                  stroke="var(--primary)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  initial={
                    prefersReduced ? { pathLength: 1 } : { pathLength: 0 }
                  }
                  animate={{ pathLength: 1 }}
                  transition={
                    prefersReduced
                      ? { duration: 0 }
                      : { duration: 0.55, delay: 0.35, ease: MOTION_EASE }
                  }
                />
              </svg>
            </span>
            .
          </motion.h1>

          <motion.p
            data-cg-motion="true"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { ...BASE_TRANSITION, delay: 0.16 }
            }
            className="max-w-xl text-base leading-relaxed text-muted-foreground"
          >
            Students and faculty can report phishing emails, unusual logins, and
            questionable links in one shared portal. Campus security teams
            review connected cases, approve next steps, and keep a clear record
            from intake to resolution.
          </motion.p>

          <motion.div
            data-cg-motion="true"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { ...BASE_TRANSITION, delay: 0.24 }
            }
            className="space-y-2.5 pt-1"
          >
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/demo"
                className={buttonVariants({ variant: "default" })}
              >
                Explore Live Demo
              </Link>
              <Link
                href="/login"
                className={buttonVariants({ variant: "outline" })}
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className={buttonVariants({ variant: "outline" })}
              >
                Create account
              </Link>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              No signup required. Explore an isolated campus with fictional
              demonstration data.
            </p>
          </motion.div>

          <motion.div
            data-cg-motion="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { ...BASE_TRANSITION, delay: 0.32 }
            }
            className="w-full space-y-3 pt-1"
          >
            <p className="text-xs text-muted-foreground">
              Every action is recorded. Important actions need administrator
              approval.
            </p>
            {wakeState.status === "connecting" && wakeState.elapsedMs >= 2500 && (
              <BackendStartupBanner
                wakeState={wakeState}
                showImmediately={false}
                connectingTitle="Preparing CampusGuard..."
                connectingDescription="The security service is starting. Your first visit may take around a minute."
                onRetry={() => void retryBackendConnection()}
              />
            )}
          </motion.div>
        </div>

        {/* Layered Product Preview over flat sky-200 offset backdrop */}
        <div
          aria-label="Sample incident report, risk estimate, and notification preview"
          className="lg:col-span-6"
        >
          <motion.div
            data-cg-motion="true"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { duration: 0.45, ease: MOTION_EASE, delay: 0.15 }
            }
            className="relative px-1 pt-4 pb-6 sm:px-4"
          >
            {/* Flat sky-200 panel offset behind layered preview cards */}
            <div
              aria-hidden="true"
              className="absolute top-0 right-0 bottom-2 left-6 rounded-xl bg-sky-200 sm:left-8"
            />

            <div className={cn("relative z-10", !prefersReduced && "hero-drift")}>
              {/* Tiny Risk Estimate Card overlapping top edge */}
              <div className="mb-3 ml-auto flex w-full max-w-[260px] flex-col gap-2 rounded-lg border border-border bg-surface p-3.5 shadow-lg sm:-mt-3 sm:-mr-2 sm:mb-[-18px] sm:relative sm:z-20">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <ShieldAlert
                      className="size-4 text-primary"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>Risk 82 / 100</span>
                  </div>
                  <Badge variant="destructive">Likely phishing</Badge>
                </div>
                <MotionProgressBar percent={82} barClassName="bg-danger" />
                <span className="text-[11px] text-muted-foreground">
                  Sample data
                </span>
              </div>

              {/* Large Incident Card */}
              <div className="rounded-lg border border-border border-t-[3px] border-t-primary bg-surface p-5 shadow-lg sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium text-primary-hover">
                      INC-2026-0042
                    </span>
                    <Badge variant="amber">Phishing</Badge>
                    <Badge variant="teal">Active triage</Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    Sample data
                  </span>
                </div>

                {/* Animated Status Stepper (New -> Under review -> Investigating once) */}
                <div className="py-4">
                  <p className="mb-2.5 text-xs font-medium text-muted-foreground">
                    Status progression
                  </p>
                  <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 xl:flex-nowrap xl:gap-x-0">
                    {SAMPLE_STEPS.map((label, idx) => {
                      const isDone = idx < activeStep;
                      const isCurrent = idx === activeStep;
                      const connectorFilled = idx < activeStep;
                      return (
                        <li
                          key={label}
                          className={cn(
                            "flex items-center",
                            idx < SAMPLE_STEPS.length - 1
                              ? "xl:flex-1"
                              : "",
                          )}
                        >
                          <div className="flex items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "size-3 shrink-0 rounded-full border transition-all duration-300 motion-reduce:transition-none",
                                isDone
                                  ? "border-primary bg-primary"
                                  : isCurrent
                                    ? "border-2 border-primary bg-surface ring-2 ring-primary/25"
                                    : "border-border bg-surface",
                              )}
                            />
                            <span
                              className={cn(
                                "whitespace-nowrap text-[11px] transition-colors duration-300 motion-reduce:transition-none",
                                isCurrent
                                  ? "font-semibold text-primary-hover"
                                  : isDone
                                    ? "font-medium text-ink"
                                    : "text-muted-foreground",
                              )}
                            >
                              {label}
                            </span>
                          </div>
                          {idx < SAMPLE_STEPS.length - 1 && (
                            <div
                              aria-hidden="true"
                              className="relative mx-2 hidden h-px flex-1 overflow-hidden bg-border xl:block"
                            >
                              <div
                                className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                                style={{ width: connectorFilled ? "100%" : "0%" }}
                              />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>

                <p className="rounded-md border border-border bg-background p-3.5 text-sm leading-relaxed text-ink">
                  Message asks students to confirm financial aid details on{" "}
                  <span className="font-mono text-xs text-primary-hover">
                    aid-portal.example.test
                  </span>{" "}
                  before end of day.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>Assigned to: Campus security analyst</span>
                  <span>Department: Financial Aid</span>
                </div>
              </div>

              {/* Smaller Overlapping Notification Card */}
              <motion.div
                data-cg-motion="true"
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={
                  showNotif
                    ? { opacity: 1, y: 0, scale: 1 }
                    : { opacity: 0, y: 12, scale: 0.96 }
                }
                transition={
                  prefersReduced
                    ? { duration: 0 }
                    : { duration: 0.25, ease: MOTION_EASE }
                }
                className="relative z-20 mt-3 rounded-lg border border-border border-t-[3px] border-t-teal bg-surface p-4 shadow-lg sm:-mt-5 sm:-ml-3 sm:w-[340px]"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="flex size-8 shrink-0 items-center justify-center rounded-md bg-teal-tint text-teal-dark"
                    aria-hidden="true"
                  >
                    <BellRing className="size-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        Notification
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Sample data · 14m ago
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-ink">
                      Your report INC-2026-0042 is now under review.
                    </p>
                  </div>
                </div>
              </motion.div>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Curved SVG Divider into solid primary-blue Facts band */}
      <div aria-hidden="true" className="-mb-px w-full leading-none">
        <svg
          viewBox="0 0 1440 56"
          preserveAspectRatio="none"
          className="block h-10 w-full sm:h-14"
        >
          <path
            d="M0,18 C360,56 1080,2 1440,34 L1440,56 L0,56 Z"
            className="fill-primary"
          />
        </svg>
      </div>
    </section>
  );
}
