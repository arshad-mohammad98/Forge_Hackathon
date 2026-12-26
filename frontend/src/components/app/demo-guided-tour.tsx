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
    title: "Inspect Faculty department insights",
    description:
      "Switch to Faculty to review department-scoped predictive demand trends and privacy suppression (<5 threshold) before campus-wide triage.",
    targetHref: "/app/predictions",
    targetLabel: "Open department insights",
    recommendedRole: "faculty",
  },
  {
    number: 4,
    title: "Switch to Administrator & triage incidents",
    description:
      "Switch to Administrator in the Demo Environment toolbar to review the reported incident queue and coordinate investigation.",
    targetHref: "/app/incidents",
    targetLabel: "View incident queue",
    recommendedRole: "admin",
  },
  {
    number: 5,
    title: "Inspect Threat Graph (M4)",
    description:
      "Open Threat graph under Administrator, select the potential scholarship phishing campaign containing your new report, and click Analyze campaign.",
    targetHref: "/app/threat-graph",
    targetLabel: "Open threat graph",
    recommendedRole: "admin",
  },
  {
    number: 6,
    title: "Generate brief & submit proposals (M5)",
    description:
      "In AI analyst, generate the campaign investigation brief, inspect separated facts and ML scores, and submit defensive recommendations for approval.",
    targetHref: "/app/ai-analyst",
    targetLabel: "Open AI analyst",
    recommendedRole: "admin",
  },
  {
    number: 7,
    title: "Review Human Approval Queue (M5)",
    description:
      "Open Approvals to approve one advisory recommendation and reject another with a reason before anything is recorded as authorized.",
    targetHref: "/app/approvals",
    targetLabel: "Open approvals",
    recommendedRole: "admin",
  },
  {
    number: 8,
    title: "Explore Security Monitoring (M7)",
    description:
      "Open Security monitoring under Administrator, switch to Authentication failure burst, inspect statistical evidence and fictional exposures, mark an event reviewed, and escalate it into a demonstration incident.",
    targetHref: "/app/security-monitoring",
    targetLabel: "Open security monitoring",
    recommendedRole: "admin",
  },
  {
    number: 9,
    title: "Explore Digital Twin (M8)",
    description:
      "Open Digital twin under Administrator, launch a guided campus resilience drill, pause at a human response checkpoint, and compare simulated recovery outcomes.",
    targetHref: "/app/digital-twin",
    targetLabel: "Open digital twin",
    recommendedRole: "admin",
  },
  {
    number: 10,
    title: "Inspect Analytics, Predictions & Reports (M6 & M9)",
    description:
      "Review period trends, statistical forecasts (/app/predictions), department attention scores, and synthetic PDF or CSV reporting exports.",
    targetHref: "/app/analytics/reports",
    targetLabel: "Open analytics reports",
    recommendedRole: "admin",
  },
  {
    number: 11,
    title: "Complete Awareness Lesson & Quiz (M9)",
    description:
      "Switch to Student to complete a short Awareness module and server-graded quiz on /app/awareness, then return to Administrator -> Admin Analytics to see updated participation.",
    targetHref: "/app/awareness",
    targetLabel: "Open awareness centre",
    recommendedRole: "student",
  },
  {
    number: 12,
    title: "Verify audit logs & student status (M2–M9)",
    description:
      "Inspect Audit Logs for server-recorded monitoring scenario switches, Digital Twin milestones, awareness progress, investigations, approvals, and report exports, or switch to Student -> My reports.",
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
  const targetRole = step.recommendedRole;
  const needsRoleSwitch = user.role !== targetRole;
  const switchRoleLabel =
    targetRole === "admin"
      ? "Switch to Administrator"
      : targetRole === "faculty"
        ? "Switch to Faculty"
        : "Switch to Student";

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
          {needsRoleSwitch ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void switchDemoRoleAction(targetRole)}
            >
              {switchRoleLabel}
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
            Skip tour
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
