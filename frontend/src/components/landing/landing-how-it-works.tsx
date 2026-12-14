"use client";

import { motion } from "motion/react";

import {
  MotionReveal,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import {
  MOTION_DURATIONS,
  MOTION_EASE,
  TONE_CLASSES,
  VIEWPORT_ONCE,
  type PaletteTone,
} from "@/lib/motion";

const FIVE_STEPS: readonly {
  number: string;
  title: string;
  description: string;
  tone: PaletteTone;
}[] = [
  {
    number: "1",
    title: "Report",
    description:
      "Students and faculty log suspicious emails, links, or account activity with optional screenshots.",
    tone: "blue",
  },
  {
    number: "2",
    title: "Check",
    description:
      "Automated checks score phishing and risk signals while treating submitted content strictly as text.",
    tone: "coral",
  },
  {
    number: "3",
    title: "Connect",
    description:
      "Related campus reports sharing senders, URLs, or domains are grouped inside the same institution.",
    tone: "amber",
  },
  {
    number: "4",
    title: "Respond",
    description:
      "Campus administrators review evidence, assign owners, and explicitly approve any proposed response.",
    tone: "teal",
  },
  {
    number: "5",
    title: "Record",
    description:
      "Every status change, note, approval, and resolution is saved in a read-only audit log.",
    tone: "violet",
  },
];

export function LandingHowItWorks() {
  const prefersReduced = useSafeReducedMotion();

  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-16 border-y border-border bg-surface py-14 lg:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <MotionReveal className="mb-10 max-w-2xl">
          <h2
            id="how-it-works-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            From report to record in five steps
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Every submission follows one consistent path from initial intake to
            reviewed closure.
          </p>
        </MotionReveal>

        {/* Desktop horizontal row with animated connecting line / Mobile vertical stack */}
        <ol className="relative flex flex-col gap-8 pl-8 md:grid md:grid-cols-5 md:gap-6 md:pl-0">
          {/* Mobile vertical connecting line */}
          <div
            aria-hidden="true"
            className="absolute top-3 bottom-3 left-3 w-px bg-border md:hidden"
          />

          {/* Desktop horizontal track + drawing line left to right */}
          <div
            aria-hidden="true"
            className="absolute top-5 right-8 left-0 hidden h-px overflow-hidden bg-border md:block"
          >
            <motion.div
              data-cg-motion="true"
              className="h-full w-full origin-left bg-primary/65"
              initial={{ scaleX: 0 }}
              animate={prefersReduced ? { scaleX: 1 } : undefined}
              whileInView={prefersReduced ? undefined : { scaleX: 1 }}
              viewport={VIEWPORT_ONCE}
              transition={
                prefersReduced
                  ? { duration: 0 }
                  : { duration: 0.7, ease: MOTION_EASE }
              }
            />
          </div>

          {FIVE_STEPS.map((step, idx) => {
            const toneStyle = TONE_CLASSES[step.tone];
            return (
              <motion.li
                key={step.number}
                data-cg-motion="true"
                initial={{ opacity: 0, y: 12 }}
                animate={prefersReduced ? { opacity: 1, y: 0 } : undefined}
                whileInView={prefersReduced ? undefined : { opacity: 1, y: 0 }}
                viewport={VIEWPORT_ONCE}
                transition={
                  prefersReduced
                    ? { duration: 0 }
                    : {
                        duration: MOTION_DURATIONS.base,
                        ease: MOTION_EASE,
                        delay: idx * 0.08,
                      }
                }
                className="relative flex flex-col gap-2 md:pt-8"
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-2 -left-8 flex size-6 items-center justify-center rounded-full border border-border bg-surface font-serif text-sm font-semibold shadow-sm md:hidden ${toneStyle.textDark}`}
                >
                  {step.number}
                </span>

                <span
                  aria-hidden="true"
                  className={`hidden font-serif text-3xl font-semibold md:inline-block ${toneStyle.textDark}`}
                >
                  {step.number}
                </span>

                <h3 className="text-base font-semibold text-foreground">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              </motion.li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
