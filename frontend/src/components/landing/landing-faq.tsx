"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "cn";

import {
  MotionReveal,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import { MOTION_DURATIONS, MOTION_EASE } from "@/lib/motion";

const FAQ_ITEMS = [
  {
    question: "Who can create an account?",
    answer:
      "Students, faculty, and invited administrators belonging to an active onboarded institution can register. During signup, your email domain must match the institution you choose from the directory, and you must verify your email address before signing in.",
  },
  {
    question: "How are administrator accounts created?",
    answer:
      "Administrator access is by invitation only. A platform super administrator generates a single-use invitation code for an institution, and the invited administrator registers with that code, verifies their email, and awaits final approval.",
  },
  {
    question: "Does it visit the links I check?",
    answer:
      "No. Submitted URLs are validated for syntax, stored strictly as plain non-clickable text, and are never opened or fetched automatically by the application or the browser.",
  },
  {
    question: "Can the system take action on its own?",
    answer:
      "No. Automated checks and suggested responses remain estimates or proposals only. Every assignment, severity override, status change, and containment action requires an authorized administrator to review and approve it.",
  },
  {
    question: "Is my data shared with other institutions?",
    answer:
      "No. Every database query on incidents, attachments, user accounts, notifications, and audit logs is scoped on the backend by institution ID, and cross-institution lookups are rejected.",
  },
  {
    question: "Is this a finished product?",
    answer:
      "This is a working hackathon prototype built in phases using synthetic demonstration data. Authentication, incident intake, triage workflows, automated threat checks, login signals, dashboards, and audit logging are live, while additional modules arrive in later phases.",
  },
] as const;

export function LandingFaq() {
  const prefersReduced = useSafeReducedMotion();
  const [openIndices, setOpenIndices] = useState<Record<number, boolean>>({});

  const toggleIndex = (idx: number) => {
    setOpenIndices((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="scroll-mt-16 bg-surface py-16 lg:py-24"
    >
      <div className="mx-auto grid max-w-[1200px] items-start gap-10 px-4 sm:px-6 lg:grid-cols-12">
        <MotionReveal className="lg:col-span-4">
          <h2
            id="faq-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
          >
            Frequently asked questions
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Direct answers about access, data boundaries, link safety, and how
            the prototype operates.
          </p>
        </MotionReveal>

        <div className="divide-y divide-border rounded-lg border border-border bg-surface shadow-sm lg:col-span-8">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = Boolean(openIndices[idx]);
            const panelId = `faq-panel-${idx}`;
            const triggerId = `faq-trigger-${idx}`;
            return (
              <div key={item.question} className="px-5">
                <h3>
                  <button
                    id={triggerId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleIndex(idx)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-sm py-4 text-left text-base font-medium text-ink transition-colors duration-150 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      className={cn(
                        "size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
                        isOpen && "rotate-180 text-primary",
                      )}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </h3>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={panelId}
                      role="region"
                      aria-labelledby={triggerId}
                      initial={
                        prefersReduced ? false : { height: 0, opacity: 0 }
                      }
                      animate={{ height: "auto", opacity: 1 }}
                      exit={
                        prefersReduced ? undefined : { height: 0, opacity: 0 }
                      }
                      transition={{
                        duration: MOTION_DURATIONS.base,
                        ease: MOTION_EASE,
                      }}
                      className="overflow-hidden"
                    >
                      <div className="pb-4 pr-8 text-sm leading-relaxed text-muted-foreground">
                        {item.answer}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
