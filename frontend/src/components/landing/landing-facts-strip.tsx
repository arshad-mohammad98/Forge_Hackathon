"use client";

import {
  MotionCountUp,
  MotionStaggerGroup,
  MotionStaggerItem,
} from "@/components/motion/primitives";

const PRODUCT_FACTS = [
  {
    value: 5,
    label: "Steps from report to record",
  },
  {
    value: 3,
    label: "Roles with separate permissions",
  },
  {
    value: 1,
    label: "Audit trail for every action",
  },
  {
    value: 0,
    label: "Automatic actions without approval",
  },
] as const;

export function LandingFactsStrip() {
  return (
    <section
      aria-labelledby="facts-strip-heading"
      className="bg-primary py-12 text-primary-foreground sm:py-14"
    >
      <h2 id="facts-strip-heading" className="sr-only">
        Platform design facts
      </h2>

      <MotionStaggerGroup className="mx-auto grid max-w-[1200px] divide-y divide-primary-foreground/20 px-4 sm:grid-cols-2 sm:divide-y-0 sm:px-6 lg:grid-cols-4 lg:divide-x">
        {PRODUCT_FACTS.map((fact) => (
          <MotionStaggerItem
            key={fact.label}
            className="flex flex-col gap-1.5 py-5 sm:px-6 first:sm:pl-0 last:sm:pr-0 lg:py-2"
          >
            <p className="font-serif text-4xl font-semibold tracking-tight text-primary-foreground sm:text-5xl">
              <MotionCountUp value={fact.value} />
            </p>
            <p className="text-sm text-primary-foreground/90">{fact.label}</p>
          </MotionStaggerItem>
        ))}
      </MotionStaggerGroup>
    </section>
  );
}
