"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BellRing } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "cn";

import { BackendHealthPill } from "@/components/backend-health-pill";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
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
      className="bg-wash-hero py-14 lg:py-24"
    >
      <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 sm:px-6 lg:grid-cols-12">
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
            <Badge variant="default">Built for colleges and universities</Badge>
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
            className="font-serif text-4xl font-semibold tracking-tight text-foreground sm:text-[46px] sm:leading-[1.12]"
          >
            Report suspicious activity. Get it handled.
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
            className="flex flex-wrap items-center gap-3 pt-1"
          >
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
            className="flex flex-wrap items-center gap-3 pt-1"
          >
            <p className="text-xs text-muted-foreground">
              Every action is recorded. Important actions need administrator
              approval.
            </p>
            <BackendHealthPill />
          </motion.div>
        </div>

        {/* Layered Product Preview with entrance + single subtle 6s drift */}
        <div
          aria-label="Sample incident report and notification preview"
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
            className="relative"
          >
            <div className={cn(!prefersReduced && "hero-drift")}>
              <div className="rounded-lg border border-border border-t-[3px] border-t-primary bg-surface p-5 shadow-lg sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium text-primary-dark">
                      INC-2026-0042
                    </span>
                    <Badge variant="coral">Phishing</Badge>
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
                  <ol className="flex flex-wrap items-center gap-y-2 sm:flex-nowrap">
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
                              ? "mr-3 sm:mr-0 sm:flex-1"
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
                                  ? "font-semibold text-primary-dark"
                                  : isDone
                                    ? "font-medium text-foreground"
                                    : "text-muted-foreground",
                              )}
                            >
                              {label}
                            </span>
                          </div>
                          {idx < SAMPLE_STEPS.length - 1 && (
                            <div
                              aria-hidden="true"
                              className="relative mx-2 hidden h-px flex-1 overflow-hidden bg-border sm:block"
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

                <p className="rounded-md border border-border bg-background p-3.5 text-sm leading-relaxed text-foreground">
                  Message asks students to confirm financial aid details on{" "}
                  <span className="font-mono text-xs text-primary-dark">
                    aid-portal.example.test
                  </span>{" "}
                  before end of day.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>Assigned to: Campus security analyst</span>
                  <span>Department: Financial Aid</span>
                </div>
              </div>

              {/* Overlapping Notification Card pops in cleanly right after stepper */}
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
                className="relative z-10 mt-3 rounded-lg border border-border border-t-[3px] border-t-teal bg-surface p-4 shadow-lg sm:-mt-5 sm:ml-auto sm:w-[350px]"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-md bg-teal-tint text-teal-dark"
                    aria-hidden="true"
                  >
                    <BellRing className="size-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        Notification
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Sample data · 14m ago
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-foreground">
                      Your report INC-2026-0042 is now under review.
                    </p>
                  </div>
                </div>
              </motion.div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
