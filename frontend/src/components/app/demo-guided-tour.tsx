"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

interface TourStepItem {
  number: number;
  title: string;
  description: string;
  targetHref: string;
  targetLabel: string;
  recommendedRole: "student" | "faculty" | "admin";
}

const TOUR_STEPS: readonly TourStepItem[] = [
  {
    number: 1,
    title: "Scan suspicious content",
    description:
      "Open the scanner and pick one of the built-in harmless samples to run the real ML + heuristic analysis pipeline.",
    targetHref: "/app/scan",
    targetLabel: "Open AI scanner",
    recommendedRole: "student",
  },
  {
    number: 2,
    title: "Submit an incident",
    description:
      "Click 'Report this as an incident' from scan results (or open Report incident) to file a tracked report under Student.",
    targetHref: "/app/report",
    targetLabel: "Open report form",
    recommendedRole: "student",
  },
  {
    number: 3,
    title: "Switch to Administrator",
    description:
      "Use the Switch Role control in the Demo Environment toolbar above to move into the security administrator view.",
    targetHref: "/app/incidents",
    targetLabel: "View incident queue",
    recommendedRole: "admin",
  },
  {
    number: 4,
    title: "Inspect Threat Graph (M4)",
    description:
      "Open Threat graph under Administrator, select the potential scholarship phishing campaign containing your new report, and click Analyze campaign.",
    targetHref: "/app/threat-graph",
    targetLabel: "Open threat graph",
    recommendedRole: "admin",
  },
  {
    number: 5,
    title: "Generate brief & submit proposals (M5)",
    description:
      "In AI analyst, generate the campaign investigation brief, inspect separated facts and ML scores, and submit defensive recommendations for approval.",
    targetHref: "/app/ai-analyst",
    targetLabel: "Open AI analyst",
    recommendedRole: "admin",
  },
  {
    number: 6,
    title: "Review Human Approval Queue (M5)",
    description:
      "Open Approvals to approve one advisory recommendation and reject another with a reason before anything is recorded as authorized.",
    targetHref: "/app/approvals",
    targetLabel: "Open approvals",
    recommendedRole: "admin",
  },
  {
    number: 7,
    title: "Explore Security Monitoring (M7)",
    description:
      "Open Security monitoring under Administrator, switch to Authentication failure burst, inspect statistical evidence and fictional exposures, mark an event reviewed, and escalate it into a demonstration incident.",
    targetHref: "/app/security-monitoring",
    targetLabel: "Open security monitoring",
    recommendedRole: "admin",
  },
  {
    number: 8,
    title: "Explore Digital Twin (M8)",
    description:
      "Open Digital twin under Administrator, launch a guided campus resilience drill, pause at a human response checkpoint, and compare simulated recovery outcomes.",
    targetHref: "/app/digital-twin",
    targetLabel: "Open digital twin",
    recommendedRole: "admin",
  },
  {
    number: 9,
    title: "Inspect Security Analytics & Reports (M6)",
    description:
      "Open Analytics to view period deltas, department attention scores, the submission heatmap, and export synthetic PDF or CSV reports.",
    targetHref: "/app/analytics",
    targetLabel: "Open analytics",
    recommendedRole: "admin",
  },
  {
    number: 10,
    title: "Inspect Predictive Intelligence (M9)",
    description:
      "Open Predictions under Administrator to review the synthetic 7-day & 30-day statistical forecast, chronological holdout MAE vs naive baseline, and awareness priorities.",
    targetHref: "/app/predictions",
    targetLabel: "Open predictions",
    recommendedRole: "admin",
  },
  {
    number: 11,
    title: "Complete Awareness Lesson & Quiz (M9 Student -> Admin)",
    description:
      "Switch to Student to complete a short Awareness module and server-graded quiz on /app/awareness, then return to Administrator -> Admin Analytics to see updated participation.",
    targetHref: "/app/awareness",
    targetLabel: "Open awareness centre",
    recommendedRole: "student",
  },
  {
    number: 12,
    title: "Verify audit logs (M6–M9)",
    description:
      "Inspect Audit Logs for server-recorded monitoring scenario switches, Digital Twin milestones, awareness progress, investigations, approvals, and report exports.",
    targetHref: "/app/audit-logs",
    targetLabel: "Open audit logs",
    recommendedRole: "admin",
  },
];

export function DemoGuidedTour() {
  const {
    user,
    demoTourOpen,
    demoTourStep,
    setDemoTourOpen,
    setDemoTourStep,
    switchDemoRoleAction,
  } = useAuth();

  useEffect(() => {
    if (!demoTourOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDemoTourOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [demoTourOpen, setDemoTourOpen]);

  if (!user?.is_demo || !demoTourOpen) {
    return null;
  }

  const safeIndex = Math.max(0, Math.min(TOUR_STEPS.length - 1, demoTourStep));
  const step = TOUR_STEPS[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === TOUR_STEPS.length - 1;
  const needsAdminSwitch =
    step.recommendedRole === "admin" && user.role !== "admin";

  return (
    <aside
      role="region"
      aria-label="Guided demo walkthrough"
      className="fixed right-4 bottom-4 left-4 z-40 sm:left-auto sm:w-96"
    >
      <div className="rounded-lg border border-primary/30 bg-surface p-4 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="default" className="gap-1">
              <Compass className="size-3" strokeWidth={1.75} aria-hidden="true" />
              Step {step.number} of {TOUR_STEPS.length}
            </Badge>
            <span className="text-xs text-muted-foreground">Guided tour</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close guided tour"
            onClick={() => setDemoTourOpen(false)}
          >
            <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
          </Button>
        </div>

        <h3 className="mt-2.5 text-sm font-semibold text-foreground">
          {step.title}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {step.description}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {needsAdminSwitch ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void switchDemoRoleAction("admin")}
            >
              Switch to Administrator
            </Button>
          ) : (
            <Link
              href={step.targetHref}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {step.targetLabel}
            </Link>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setDemoTourOpen(false)}
          >
            Skip Tour
          </Button>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDemoTourStep(safeIndex - 1)}
              >
                <ArrowLeft className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Back
              </Button>
            )}
            {isLast ? (
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => setDemoTourOpen(false)}
              >
                <CheckCircle2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Finish
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => setDemoTourStep(safeIndex + 1)}
              >
                Next
                <ArrowRight className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>

        <div className="mt-2.5 flex gap-1" aria-hidden="true">
          {TOUR_STEPS.map((item, idx) => (
            <span
              key={item.number}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors duration-150",
                idx <= safeIndex ? "bg-primary" : "bg-sky-100",
              )}
            />
          ))}
        </div>
      </div>
    </aside>
  );
}
