"use client";

import { Building2, ClipboardCheck, UserCheck, type LucideIcon } from "lucide-react";

import {
  MotionReveal,
  MotionStaggerGroup,
  MotionStaggerItem,
} from "@/components/motion/primitives";
import { TONE_CLASSES, type PaletteTone } from "@/lib/motion";

const TRUST_PILLARS: readonly {
  title: string;
  description: string;
  tone: PaletteTone;
  icon: LucideIcon;
}[] = [
  {
    title: "Humans approve important actions",
    description:
      "Suggested responses and triage changes remain proposals until an authorized campus administrator explicitly approves them.",
    tone: "blue",
    icon: UserCheck,
  },
  {
    title: "Every action is recorded",
    description:
      "Registrations, account approvals, assignments, severity overrides, and resolutions write entries to a read-only audit log.",
    tone: "teal",
    icon: ClipboardCheck,
  },
  {
    title: "Each institution's data stays separate",
    description:
      "Backend queries scope incidents, directories, notifications, and logs strictly by institution ID so cross-tenant access is blocked.",
    tone: "violet",
    icon: Building2,
  },
];

export function LandingSafetyTrust() {
  return (
    <section
      aria-labelledby="safety-trust-heading"
      className="border-b border-border bg-primary-tint py-14 lg:py-20"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <MotionReveal>
          <h2
            id="safety-trust-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            Built so people stay in control
          </h2>
        </MotionReveal>

        <MotionStaggerGroup className="mt-8 grid gap-6 md:grid-cols-3">
          {TRUST_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            const toneStyle = TONE_CLASSES[pillar.tone];
            return (
              <MotionStaggerItem
                key={pillar.title}
                className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
              >
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-md ${toneStyle.iconBox}`}
                >
                  <Icon className="size-4" strokeWidth={1.75} />
                </span>
                <h3 className="text-base font-semibold text-foreground">
                  {pillar.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {pillar.description}
                </p>
              </MotionStaggerItem>
            );
          })}
        </MotionStaggerGroup>

        <p className="mt-8 text-xs font-medium text-primary-dark">
          Automated results are estimates and are labeled that way.
        </p>
      </div>
    </section>
  );
}
