"use client";

import { Check } from "lucide-react";

import { MotionReveal } from "@/components/motion/primitives";
import { BRAND_NAME } from "@/lib/brand";

const COMPARISON_ROWS = [
  {
    without: "Reports arrive by email and chat",
    withBrand: "Reports arrive in one place",
  },
  {
    without: "No one knows who is handling it",
    withBrand: "Every report has an owner and status",
  },
  {
    without: "Related reports are missed",
    withBrand: "Related reports are connected",
  },
  {
    without: "Actions are hard to trace",
    withBrand: "Every action is recorded",
  },
] as const;

export function LandingProblemApproach() {
  return (
    <section
      aria-labelledby="problem-approach-heading"
      className="bg-background py-14 lg:py-24"
    >
      <div className="mx-auto grid max-w-[1200px] items-start gap-10 px-4 sm:px-6 lg:grid-cols-12">
        <MotionReveal className="flex flex-col gap-4 lg:col-span-5">
          <h2
            id="problem-approach-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl sm:leading-tight"
          >
            Most campuses find out about threats too late
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            Suspicious emails and login alerts often land in shared department
            inboxes, helpdesk tickets, or direct messages. Without one place to
            log them, reporters never see whether anything happened, and similar
            messages targeting multiple departments look unrelated.
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            {BRAND_NAME} replaces ad-hoc forwarding with a single institutional
            queue where every report gets tracked, checked for links to other
            incidents, and resolved with clear approval.
          </p>
        </MotionReveal>

        <MotionReveal delay={0.08} className="lg:col-span-7">
          <div className="overflow-x-auto rounded-lg border border-border border-t-[3px] border-t-primary bg-surface shadow-sm transition-shadow duration-200 hover:shadow-md">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="w-1/2 px-5 py-3.5 font-medium text-muted-foreground">
                    Without a shared system
                  </th>
                  <th className="w-1/2 border-l border-border bg-primary-tint/55 px-5 py-3.5 font-semibold text-primary-dark">
                    With {BRAND_NAME}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {COMPARISON_ROWS.map((row) => (
                  <tr
                    key={row.withBrand}
                    className="transition-colors duration-150 hover:bg-background/60"
                  >
                    <td className="px-5 py-3.5 text-muted-foreground">
                      {row.without}
                    </td>
                    <td className="border-l border-border bg-primary-tint/25 px-5 py-3.5 text-foreground">
                      <span className="flex items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-teal-tint text-teal-dark"
                        >
                          <Check className="size-3.5" strokeWidth={2} />
                        </span>
                        <span>{row.withBrand}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MotionReveal>
      </div>
    </section>
  );
}
