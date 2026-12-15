"use client";

import {
  MotionReveal,
  MotionStaggerGroup,
  MotionStaggerItem,
} from "@/components/motion/primitives";

const TRUST_STATEMENTS = [
  {
    title: "Humans approve important actions",
    description:
      "Suggested responses and triage updates remain proposals until an authorized campus administrator explicitly approves them.",
  },
  {
    title: "Every action is recorded",
    description:
      "Registrations, approvals, assignments, severity overrides, and closures write entries to a read-only institutional audit log.",
  },
  {
    title: "Each institution's data stays separate",
    description:
      "Backend queries scope incidents, directories, notifications, and logs strictly by institution ID so cross-tenant access is blocked.",
  },
] as const;

export function LandingSafetyTrust() {
  return (
    <section
      aria-labelledby="safety-trust-heading"
      className="border-y border-sky-300 bg-sky-200 py-16 lg:py-20"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <MotionReveal>
          <h2
            id="safety-trust-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
          >
            Built so people stay in control
          </h2>
        </MotionReveal>

        <MotionStaggerGroup className="mt-8 grid divide-y divide-sky-300 md:grid-cols-3 md:divide-x md:divide-y-0">
          {TRUST_STATEMENTS.map((statement) => (
            <MotionStaggerItem
              key={statement.title}
              className="flex flex-col gap-2 py-5 md:px-7 first:md:pl-0 last:md:pr-0 md:py-1"
            >
              <h3 className="text-base font-semibold text-ink">
                {statement.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {statement.description}
              </p>
            </MotionStaggerItem>
          ))}
        </MotionStaggerGroup>

        <p className="mt-8 text-xs font-medium text-primary-hover">
          Automated results are estimates and are labeled that way.
        </p>
      </div>
    </section>
  );
}
