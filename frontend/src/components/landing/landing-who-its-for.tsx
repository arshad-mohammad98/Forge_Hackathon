"use client";

import { BookOpen, GraduationCap, ShieldCheck, type LucideIcon } from "lucide-react";

import {
  MotionReveal,
  MotionStaggerGroup,
  MotionStaggerItem,
} from "@/components/motion/primitives";
import { TONE_CLASSES, type PaletteTone } from "@/lib/motion";

const ROLE_CARDS: readonly {
  title: string;
  summary: string;
  tone: PaletteTone;
  icon: LucideIcon;
  capabilities: readonly string[];
}[] = [
  {
    title: "Students",
    summary:
      "Report suspicious emails, messages, or links quickly and stay informed until your case is closed.",
    tone: "blue",
    icon: GraduationCap,
    capabilities: [
      "Submit phishing, malware, or account reports with screenshots",
      "Check suspicious URLs or text without opening unknown links",
      "Follow live status steps and read updates from security staff",
      "Receive campus-wide alerts and notification inbox updates",
    ],
  },
  {
    title: "Faculty",
    summary:
      "Protect classes and research groups while tracking high-level incident trends in your department.",
    tone: "teal",
    icon: BookOpen,
    capabilities: [
      "Submit targeted threat reports tied to your verified college email",
      "Add follow-up context directly inside open incident threads",
      "View anonymized department-level incident totals and open counts",
      "Receive verified advisories affecting campus systems and courses",
    ],
  },
  {
    title: "Administrators",
    summary:
      "Coordinate campus response inside one scoped queue where every action requires explicit review.",
    tone: "violet",
    icon: ShieldCheck,
    capabilities: [
      "Filter, assign, and move incidents through strict status steps",
      "Separate private internal notes from reporter-visible updates",
      "Approve verified faculty registrations and manage institution users",
      "Inspect and export read-only audit logs scoped to your campus",
    ],
  },
];

export function LandingWhoItsFor() {
  return (
    <section
      id="who-its-for"
      aria-labelledby="who-its-for-heading"
      className="scroll-mt-16 border-y border-border bg-surface py-14 lg:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <MotionReveal className="mb-10 max-w-2xl">
          <h2
            id="who-its-for-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            Designed for everyone on campus
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Each role sees only the tools and records appropriate to its
            responsibilities.
          </p>
        </MotionReveal>

        <MotionStaggerGroup className="grid gap-6 md:grid-cols-3">
          {ROLE_CARDS.map((role) => {
            const Icon = role.icon;
            const toneStyle = TONE_CLASSES[role.tone];
            return (
              <MotionStaggerItem
                key={role.title}
                className={`flex flex-col rounded-lg border border-border bg-background p-6 shadow-sm transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0 ${toneStyle.topBorder}`}
              >
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex size-9 shrink-0 items-center justify-center rounded-md ${toneStyle.iconBox}`}
                  >
                    <Icon className="size-4" strokeWidth={1.75} />
                  </span>
                  <h3 className="font-serif text-xl font-semibold text-foreground">
                    {role.title}
                  </h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {role.summary}
                </p>
                <ul className="mt-5 space-y-2.5 border-t border-border pt-4 text-sm text-foreground">
                  {role.capabilities.map((bullet) => (
                    <li key={bullet} className="flex gap-2">
                      <span aria-hidden="true" className={toneStyle.textDark}>
                        -
                      </span>
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </MotionStaggerItem>
            );
          })}
        </MotionStaggerGroup>
      </div>
    </section>
  );
}
