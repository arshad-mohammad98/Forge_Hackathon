"use client";

import { motion } from "motion/react";
import { cn } from "cn";

import { useSafeReducedMotion } from "@/components/motion/primitives";

import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUS_ORDER,
  type IncidentStatus,
} from "@/lib/api/types";
import { MOTION_DURATIONS, MOTION_EASE } from "@/lib/motion";

export function IncidentStatusStepper({
  status,
  label = "Lifecycle progress",
}: {
  status: IncidentStatus;
  label?: string;
}) {
  const prefersReduced = useSafeReducedMotion();
  const currentStepIndex = INCIDENT_STATUS_ORDER.indexOf(status);

  return (
    <div>
      <p className="mb-3 text-xs font-medium text-muted-foreground">{label}</p>
      <ol className="flex flex-wrap items-center gap-y-3 sm:flex-nowrap">
        {INCIDENT_STATUS_ORDER.map((step, idx) => {
          const isDone = idx < currentStepIndex;
          const isCurrent = step === status;
          const connectorFilled = idx < currentStepIndex;

          return (
            <li
              key={step}
              className={cn(
                "flex items-center",
                idx < INCIDENT_STATUS_ORDER.length - 1 ? "flex-1" : "",
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex size-3.5 shrink-0 items-center justify-center rounded-full border transition-all duration-300 motion-reduce:transition-none",
                    isDone
                      ? "border-primary bg-primary"
                      : isCurrent
                        ? "border-2 border-primary bg-surface ring-2 ring-primary/25"
                        : "border-border bg-surface",
                  )}
                  aria-hidden="true"
                />
                <span
                  className={cn(
                    "whitespace-nowrap text-xs transition-colors duration-300 motion-reduce:transition-none",
                    isCurrent
                      ? "font-semibold text-primary-dark"
                      : isDone
                        ? "font-medium text-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  {INCIDENT_STATUS_LABELS[step]}
                </span>
              </div>

              {idx < INCIDENT_STATUS_ORDER.length - 1 && (
                <div
                  className="relative mx-3 hidden h-px flex-1 overflow-hidden bg-border sm:block"
                  aria-hidden="true"
                >
                  <motion.div
                    className="h-full origin-left bg-primary"
                    initial={false}
                    animate={{ scaleX: connectorFilled ? 1 : 0 }}
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : {
                            duration: MOTION_DURATIONS.stepper,
                            ease: MOTION_EASE,
                          }
                    }
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
