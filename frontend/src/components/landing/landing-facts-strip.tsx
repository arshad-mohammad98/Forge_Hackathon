"use client";

import {
  MotionCountUp,
  MotionStaggerGroup,
  MotionStaggerItem,
} from "@/components/motion/primitives";
import { TONE_CLASSES, type PaletteTone } from "@/lib/motion";

const PRODUCT_FACTS: readonly {
  value: number;
  label: string;
  tone: PaletteTone;
}[] = [
  {
    value: 5,
    label: "Steps from report to record",
    tone: "blue",
  },
  {
    value: 3,
    label: "Roles with separate permissions",
    tone: "teal",
  },
  {
    value: 1,
    label: "Audit trail for every action",
    tone: "amber",
  },
  {
    value: 0,
    label: "Automatic actions without approval",
    tone: "violet",
  },
];

export function LandingFactsStrip() {
  return (
    <section
      aria-labelledby="facts-strip-heading"
      className="border-y border-border bg-surface py-12"
    >
      <h2 id="facts-strip-heading" className="sr-only">
        Platform design facts
      </h2>

      <MotionStaggerGroup className="mx-auto grid max-w-[1200px] gap-6 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        {PRODUCT_FACTS.map((fact) => {
          const toneStyle = TONE_CLASSES[fact.tone];
          return (
            <MotionStaggerItem
              key={fact.label}
              className={`flex flex-col gap-1.5 rounded-lg border border-border bg-background p-4 shadow-sm ${toneStyle.topBorder}`}
            >
              <p
                className={`font-serif text-4xl font-semibold tracking-tight ${toneStyle.textDark}`}
              >
                <MotionCountUp value={fact.value} />
              </p>
              <p className="text-sm text-muted-foreground">{fact.label}</p>
            </MotionStaggerItem>
          );
        })}
      </MotionStaggerGroup>
    </section>
  );
}
