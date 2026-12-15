"use client";

import { useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "cn";

import {
  MotionReveal,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { FAST_TRANSITION } from "@/lib/motion";

type AudienceKey = "students" | "faculty" | "administrators";

interface AudienceTabSpec {
  key: AudienceKey;
  label: string;
  heading: string;
  summary: string;
  bullets: readonly string[];
  previewTitle: string;
  previewBadge: string;
  previewBadgeVariant: "default" | "teal" | "warning";
  previewLines: readonly { label: string; value: string }[];
  previewNote: string;
}

const AUDIENCE_TABS: readonly AudienceTabSpec[] = [
  {
    key: "students",
    label: "Students",
    heading: "Report suspicious messages in under a minute",
    summary:
      "Students get one calm portal to paste suspicious messages or screenshots, check links safely before opening them, and track campus updates.",
    bullets: [
      "Submit phishing, malware, or account alerts with screenshots",
      "Check links and message text without opening unknown sites",
      "Follow live status steps and read administrator replies",
      "Receive campus-wide advisories inside one notification inbox",
    ],
    previewTitle: "Student submission status",
    previewBadge: "Under review",
    previewBadgeVariant: "default",
    previewLines: [
      { label: "Reference", value: "INC-2026-0045" },
      { label: "Category", value: "Suspicious link" },
      { label: "Latest note", value: "Reviewed by campus security" },
    ],
    previewNote: "Sample view. Internal analyst notes stay hidden.",
  },
  {
    key: "faculty",
    label: "Faculty",
    heading: "Protect classes and see anonymized department totals",
    summary:
      "Faculty members report targeted threats tied to their verified college email while viewing aggregate incident totals for their department.",
    bullets: [
      "Submit classroom or lab threat reports directly from your portal",
      "Add follow-up context inside open report threads",
      "Review aggregate department open and resolved counts",
      "Receive verified institution advisories without inbox forwarding",
    ],
    previewTitle: "Department overview",
    previewBadge: "Aggregate only",
    previewBadgeVariant: "teal",
    previewLines: [
      { label: "Department", value: "Computer Science" },
      { label: "Open reports", value: "3 active" },
      { label: "Resolved (30d)", value: "9 completed" },
    ],
    previewNote: "Sample view. Individual reporter names are not shown.",
  },
  {
    key: "administrators",
    label: "Administrators",
    heading: "Review evidence, approve actions, and keep the record",
    summary:
      "Campus security administrators work from an institution-scoped queue where automated suggestions wait for human approval.",
    bullets: [
      "Filter, assign, and move incidents through strict status steps",
      "Keep private investigation notes separate from reporter updates",
      "Approve verified faculty accounts and manage institution users",
      "Inspect and export read-only audit logs scoped to your campus",
    ],
    previewTitle: "Response approval check",
    previewBadge: "Awaiting approval",
    previewBadgeVariant: "warning",
    previewLines: [
      { label: "Linked cases", value: "3 matching domain reports" },
      { label: "Proposed step", value: "Publish campus phishing advisory" },
      { label: "Audit entry", value: "Written on explicit approval" },
    ],
    previewNote: "Sample view. Automated proposals never run alone.",
  },
];

export function LandingWhoItsFor() {
  const prefersReduced = useSafeReducedMotion();
  const [activeKey, setActiveKey] = useState<AudienceKey>("students");

  const activeIndex = AUDIENCE_TABS.findIndex((tab) => tab.key === activeKey);
  const current = AUDIENCE_TABS[activeIndex] ?? AUDIENCE_TABS[0];

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") {
      nextIdx = (idx + 1) % AUDIENCE_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIdx = (idx - 1 + AUDIENCE_TABS.length) % AUDIENCE_TABS.length;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = AUDIENCE_TABS.length - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    const target = AUDIENCE_TABS[nextIdx];
    setActiveKey(target.key);
    const btn = document.getElementById(`who-tab-${target.key}`);
    btn?.focus();
  };

  return (
    <section
      id="who-its-for"
      aria-labelledby="who-its-for-heading"
      className="scroll-mt-16 border-t border-border bg-background py-16 lg:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <MotionReveal className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl">
            <h2
              id="who-its-for-heading"
              className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
            >
              Designed for everyone on campus
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
              Each role sees only the tools and records appropriate to its
              responsibilities.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Campus roles"
            className="inline-flex w-full rounded-lg border border-border bg-surface p-1 shadow-sm sm:w-auto"
          >
            {AUDIENCE_TABS.map((tab, idx) => {
              const selected = tab.key === activeKey;
              return (
                <button
                  key={tab.key}
                  id={`who-tab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`who-panel-${tab.key}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveKey(tab.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={cn(
                    "flex-1 cursor-pointer rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-initial",
                    selected
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-sky-100 hover:text-primary-hover",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </MotionReveal>

        <div className="mt-8 rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current.key}
              id={`who-panel-${current.key}`}
              role="tabpanel"
              aria-labelledby={`who-tab-${current.key}`}
              tabIndex={0}
              initial={prefersReduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
              transition={FAST_TRANSITION}
              className="grid items-center gap-8 lg:grid-cols-12"
            >
              <div className="flex flex-col gap-4 lg:col-span-7">
                <h3 className="font-serif text-2xl font-semibold tracking-tight text-ink">
                  {current.heading}
                </h3>
                <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                  {current.summary}
                </p>
                <ul className="mt-1 space-y-2.5 text-sm text-ink">
                  {current.bullets.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-2.5">
                      <Check
                        className="mt-0.5 size-4 shrink-0 text-primary"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-5">
                <div className="rounded-lg border border-sky-200 bg-sky-100 p-4 sm:p-5">
                  <div className="rounded-md border border-border bg-surface p-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                      <span className="text-xs font-semibold text-ink">
                        {current.previewTitle}
                      </span>
                      <Badge variant={current.previewBadgeVariant}>
                        {current.previewBadge}
                      </Badge>
                    </div>

                    <dl className="mt-3 divide-y divide-border text-xs">
                      {current.previewLines.map((line) => (
                        <div
                          key={line.label}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <dt className="text-muted-foreground">
                            {line.label}
                          </dt>
                          <dd className="font-medium text-ink text-right">
                            {line.value}
                          </dd>
                        </div>
                      ))}
                    </dl>

                    <p className="mt-3 border-t border-border pt-2.5 text-[11px] text-muted-foreground">
                      {current.previewNote}
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
