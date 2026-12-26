"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  History,
  LayoutGrid,
  List,
  MonitorPlay,
  Network,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { cn } from "cn";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { CardGridSkeleton, PortalErrorState } from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import { useSafeReducedMotion } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  getDigitalTwinContext,
  recordDigitalTwinAuditEvent,
  type DigitalTwinContextResponse,
  type DigitalTwinScenarioKey,
} from "@/lib/api/digital-twin";
import { useAuth } from "@/lib/auth";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import type { MonitoringScenarioKey } from "@/lib/api/security-monitoring";
import {
  computeOutcomeComparison,
  evaluateSimulationFrame,
  getScenarioDefinition,
  pruneFutureDecisions,
} from "@/lib/digital-twin/engine";
import {
  CAMPUS_FACILITIES,
  DIGITAL_TWIN_SCENARIOS,
  SCENARIO_SELECTION_ORDER,
} from "@/lib/digital-twin/scenarios";
import type {
  CampusNodeId,
  SimulationDecisionOption,
} from "@/lib/digital-twin/types";

import { CampusMapSvg } from "./campus-map-svg";
import { DecisionContextPanel } from "./decision-context-panel";
import { FacilityInspectorDrawer } from "./facility-inspector-drawer";
import { HEALTH_VISUALS, severityBadgeVariant } from "./status-helpers";

const OutcomeComparisonPanel = dynamic(
  () =>
    import("./outcome-comparison-panel").then((mod) => ({
      default: mod.OutcomeComparisonPanel,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="skeleton-shimmer h-56 rounded-lg border border-border" />
    ),
  },
);

const VALID_SCENARIO_KEYS = new Set<string>(SCENARIO_SELECTION_ORDER);
const VALID_M7_KEYS = new Set<string>([
  "normal",
  "after_hours",
  "auth_burst",
  "traffic_spike",
]);

function mapM7ToTwinKey(
  m7Param: string | null,
): DigitalTwinScenarioKey | null {
  switch (m7Param) {
    case "normal":
      return "normal_baseline";
    case "after_hours":
      return "unusual_auth_activity";
    case "auth_burst":
      return "phishing_awareness";
    case "traffic_spike":
      return "portal_unavailability";
    default:
      return null;
  }
}

export function DigitalTwinWorkbench() {
  const { demoSessionEpoch } = useAuth();
  return <DigitalTwinWorkbenchSession key={demoSessionEpoch} />;
}

function DigitalTwinWorkbenchSession() {
  const searchParams = useSearchParams();
  const prefersReduced = useSafeReducedMotion();
  const readiness = useBackendReadiness();

  const rawScenarioParam = searchParams.get("scenario");
  const rawM7Param = searchParams.get("m7_scenario");
  const validM7Query =
    rawM7Param && VALID_M7_KEYS.has(rawM7Param)
      ? (rawM7Param as MonitoringScenarioKey)
      : null;

  const [contextData, setContextData] =
    useState<DigitalTwinContextResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [scenarioKey, setScenarioKey] = useState<DigitalTwinScenarioKey>(() => {
    if (rawScenarioParam && VALID_SCENARIO_KEYS.has(rawScenarioParam)) {
      return rawScenarioParam as DigitalTwinScenarioKey;
    }
    return mapM7ToTwinKey(rawM7Param) ?? "phishing_awareness";
  });
  const [stepIndex, setStepIndex] = useState(0);
  const [selectedChoices, setSelectedChoices] = useState<Record<string, string>>(
    {},
  );
  const [selectedNodeId, setSelectedNodeId] =
    useState<CampusNodeId>("academic_block");
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [viewMode, setViewMode] = useState<"map" | "list">("map");
  const [guidedActive, setGuidedActive] = useState(false);
  const [scenarioMenuOpen, setScenarioMenuOpen] = useState(false);
  const [presentationMode, setPresentationMode] = useState(false);
  const [showEventHistory, setShowEventHistory] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [sideTab, setSideTab] = useState<"inspector" | "decision">("inspector");
  const [lastDecisionFeedback, setLastDecisionFeedback] = useState<{
    optionLabel: string;
    consequenceSummary: string;
  } | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  const auditedRunKeysRef = useRef<Set<string>>(new Set());
  const auditedCompleteKeysRef = useRef<Set<string>>(new Set());

  // Track responsive small-screen threshold for SVG framing & bottom sheet triggers
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mql = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobileViewport(mql.matches);
    const frameId = window.requestAnimationFrame(update);
    mql.addEventListener("change", update);
    return () => {
      window.cancelAnimationFrame(frameId);
      mql.removeEventListener("change", update);
    };
  }, []);

  // Escape exits Presentation Mode & closes Scenario popover cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPresentationMode(false);
        setScenarioMenuOpen(false);
        setMobileSheetOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const applyLoadedContext = useCallback(
    (res: DigitalTwinContextResponse) => {
      setContextData(res);
      if (
        !rawScenarioParam &&
        validM7Query &&
        res.recommended_scenario &&
        VALID_SCENARIO_KEYS.has(res.recommended_scenario)
      ) {
        setScenarioKey(res.recommended_scenario);
        setSelectedNodeId(
          getScenarioDefinition(res.recommended_scenario).primaryTriggerNode,
        );
      } else if (rawScenarioParam && VALID_SCENARIO_KEYS.has(rawScenarioParam)) {
        const key = rawScenarioParam as DigitalTwinScenarioKey;
        setScenarioKey(key);
        setSelectedNodeId(getScenarioDefinition(key).primaryTriggerNode);
      }
    },
    [rawScenarioParam, validM7Query],
  );

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithColdStartRecovery(() =>
        getDigitalTwinContext(validM7Query),
      );
      applyLoadedContext(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [applyLoadedContext, validM7Query]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchWithColdStartRecovery(
      () => getDigitalTwinContext(validM7Query, controller.signal),
      { signal: controller.signal },
    )
      .then((res) => {
        if (!active) return;
        applyLoadedContext(res);
        setError(null);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [applyLoadedContext, validM7Query]);

  const frame = useMemo(
    () => evaluateSimulationFrame(scenarioKey, stepIndex, selectedChoices),
    [scenarioKey, stepIndex, selectedChoices],
  );

  const comparison = useMemo(
    () => computeOutcomeComparison(scenarioKey, selectedChoices),
    [scenarioKey, selectedChoices],
  );

  const logAuditOnce = useCallback(
    (
      type:
        | "simulation_started"
        | "decision_recorded"
        | "simulation_completed"
        | "scenario_replayed",
      opts?: {
        decisionId?: string;
        decisionLabel?: string;
        recoveryScore?: number;
      },
    ) => {
      void recordDigitalTwinAuditEvent({
        event_type: type,
        scenario_key: scenarioKey,
        decision_id: opts?.decisionId ?? null,
        decision_label: opts?.decisionLabel ?? null,
        recovery_score: opts?.recoveryScore ?? null,
      }).catch(() => {
        // Advisory marker only; keep simulator smooth offline/under rate limit
      });
    },
    [scenarioKey],
  );

  // Playback loop: pauses cleanly at checkpoints, completion, or unmount
  useEffect(() => {
    if (!isPlaying) return undefined;
    if (frame.pendingCheckpoint !== null || frame.isCompleted) {
      const id = window.setTimeout(() => {
        setIsPlaying(false);
        if (frame.pendingCheckpoint !== null) {
          setSideTab("decision");
          if (window.matchMedia("(max-width: 1023px)").matches) {
            setMobileSheetOpen(true);
          }
        }
      }, 0);
      return () => window.clearTimeout(id);
    }

    const delayMs = speed === 4 ? 850 : speed === 2 ? 1600 : 3200;
    const timer = window.setInterval(() => {
      const max = frame.scenario.steps.length - 1;
      const nextIndex = Math.min(max, frame.currentStepIndex + 1);
      const nextStep = frame.scenario.steps[nextIndex];
      setStepIndex(nextIndex);
      if (nextStep?.flowTargets && nextStep.flowTargets.length > 0) {
        setSelectedNodeId(nextStep.flowTargets[0]);
      }
      if (nextStep?.checkpointId && !selectedChoices[nextStep.checkpointId]) {
        setSideTab("decision");
        if (window.matchMedia("(max-width: 1023px)").matches) {
          setMobileSheetOpen(true);
        }
      }
    }, delayMs);

    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    speed,
    frame.pendingCheckpoint,
    frame.isCompleted,
    frame.currentStepIndex,
    frame.scenario.steps,
    selectedChoices,
  ]);

  useEffect(() => {
    if (!frame.isCompleted || frame.currentStepIndex === 0) return;
    const runSignature = `${scenarioKey}:${Object.values(selectedChoices).join(",")}`;
    if (!auditedCompleteKeysRef.current.has(runSignature)) {
      auditedCompleteKeysRef.current.add(runSignature);
      logAuditOnce("simulation_completed", {
        recoveryScore: comparison.selectedFinal.continuityScore,
      });
    }
  }, [
    comparison.selectedFinal.continuityScore,
    frame.currentStepIndex,
    frame.isCompleted,
    logAuditOnce,
    scenarioKey,
    selectedChoices,
  ]);

  const handleSelectScenario = useCallback((nextKey: DigitalTwinScenarioKey) => {
    setIsPlaying(false);
    setGuidedActive(false);
    setScenarioMenuOpen(false);
    setScenarioKey(nextKey);
    setStepIndex(0);
    setSelectedChoices({});
    setLastDecisionFeedback(null);
    setSideTab("inspector");
    setSelectedNodeId(getScenarioDefinition(nextKey).primaryTriggerNode);
  }, []);

  const handleRestart = useCallback(() => {
    setIsPlaying(false);
    setStepIndex(0);
    setSelectedChoices({});
    setLastDecisionFeedback(null);
    setSideTab("inspector");
    setSelectedNodeId(getScenarioDefinition(scenarioKey).primaryTriggerNode);
  }, [scenarioKey]);

  const handleReplayAnotherStrategy = useCallback(() => {
    logAuditOnce("scenario_replayed");
    setStepIndex(0);
    setSelectedChoices({});
    setLastDecisionFeedback(null);
    setSideTab("inspector");
    setSelectedNodeId(getScenarioDefinition(scenarioKey).primaryTriggerNode);
    setIsPlaying(true);
  }, [logAuditOnce, scenarioKey]);

  const handleStartGuided = useCallback(() => {
    const targetKey: DigitalTwinScenarioKey =
      scenarioKey === "normal_baseline" ? "phishing_awareness" : scenarioKey;
    setScenarioKey(targetKey);
    setScenarioMenuOpen(false);
    setSelectedChoices({});
    setLastDecisionFeedback(null);
    setSideTab("inspector");
    setSelectedNodeId(getScenarioDefinition(targetKey).primaryTriggerNode);
    setGuidedActive(true);
    setStepIndex(1);
    setIsPlaying(true);
    if (!auditedRunKeysRef.current.has(targetKey)) {
      auditedRunKeysRef.current.add(targetKey);
      logAuditOnce("simulation_started");
    }
  }, [logAuditOnce, scenarioKey]);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (frame.isCompleted) {
      setStepIndex(0);
      setSelectedChoices({});
      setLastDecisionFeedback(null);
    } else if (stepIndex === 0) {
      setStepIndex(1);
    }
    if (!auditedRunKeysRef.current.has(scenarioKey)) {
      auditedRunKeysRef.current.add(scenarioKey);
      logAuditOnce("simulation_started");
    }
    setIsPlaying(true);
  }, [frame.isCompleted, isPlaying, logAuditOnce, scenarioKey, stepIndex]);

  const handleChooseDecision = useCallback(
    (checkpointId: string, option: SimulationDecisionOption) => {
      setSelectedChoices((prev) => ({ ...prev, [checkpointId]: option.id }));
      setLastDecisionFeedback({
        optionLabel: option.label,
        consequenceSummary: `${option.rationale} (Est. duration multiplier ${Math.round(option.durationFactor * 100)}%, cost: ${option.resourceCost}).`,
      });
      setMobileSheetOpen(false);
      logAuditOnce("decision_recorded", {
        decisionId: option.id,
        decisionLabel: option.label,
      });
      setStepIndex((prev) =>
        Math.min(frame.scenario.steps.length - 1, prev + 1),
      );
      setIsPlaying(true);
    },
    [frame.scenario.steps.length, logAuditOnce],
  );

  const handleSelectBuilding = useCallback((nodeId: CampusNodeId) => {
    setSelectedNodeId(nodeId);
    setSideTab("inspector");
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setMobileSheetOpen(true);
    }
  }, []);

  const handleStepBackward = useCallback(() => {
    setIsPlaying(false);
    const nextIdx = Math.max(0, stepIndex - 1);
    setSelectedChoices((prev) =>
      pruneFutureDecisions(scenarioKey, prev, nextIdx),
    );
    setStepIndex(nextIdx);
  }, [scenarioKey, stepIndex]);

  const handleStepForward = useCallback(() => {
    setIsPlaying(false);
    const max = frame.scenario.steps.length - 1;
    const nextIdx = Math.min(max, stepIndex + 1);
    setStepIndex(nextIdx);
    const step = frame.scenario.steps[nextIdx];
    if (step?.checkpointId && !selectedChoices[step.checkpointId]) {
      setSideTab("decision");
      if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
        setMobileSheetOpen(true);
      }
    }
  }, [frame.scenario.steps, selectedChoices, stepIndex]);

  const selectedFacility =
    frame.facilities[selectedNodeId] ?? frame.facilities.academic_block;
  const maxStep = Math.max(0, frame.scenario.steps.length - 1);
  const guidedStageLabel = frame.isCompleted
    ? "Guided tour step 4 of 4 · Compare & replay"
    : frame.pendingCheckpoint
      ? `Guided tour step 3 of 4 · Decision paused (${frame.pendingCheckpoint.options.length} ${frame.pendingCheckpoint.options.length === 1 ? "choice" : "choices"})`
      : stepIndex <= 1
        ? "Guided tour step 1 of 4 · Initial alert"
        : "Guided tour step 2 of 4 · Inspect facility";

  const activeTabIsDecision =
    frame.pendingCheckpoint !== null && sideTab === "decision";

  // Chronological event history up to current simulation step
  const timelineHistory = useMemo(() => {
    return frame.scenario.steps.slice(0, stepIndex + 1).map((step) => {
      const ckpt = step.checkpointId
        ? frame.scenario.checkpoints.find((c) => c.id === step.checkpointId)
        : null;
      const chosenId = ckpt ? selectedChoices[ckpt.id] : null;
      const chosenLabel = chosenId
        ? ckpt?.options.find((o) => o.id === chosenId)?.label ?? null
        : null;
      return {
        index: step.index,
        timeLabel: step.timeLabel,
        title:
          step.index === stepIndex
            ? frame.effectiveTitle
            : step.title,
        chosenLabel,
      };
    });
  }, [frame.effectiveTitle, frame.scenario, selectedChoices, stepIndex]);

  const metricsBar = (
    <section
      aria-label="Simulated campus metrics"
      className="grid grid-cols-2 gap-2 lg:grid-cols-4"
      data-testid="compact-metrics-strip"
    >
      <div className="rounded-lg border border-border border-t-[3px] border-t-primary bg-surface px-2.5 py-1.5 shadow-sm">
        <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
          <span className="truncate">Campus health</span>
          <span className="shrink-0 tabular-nums">Avail {frame.metrics.serviceAvailabilityPct}%</span>
        </div>
        <p className="mt-0.5 font-serif text-xl font-normal tabular-nums text-primary-dark sm:text-2xl">
          {frame.metrics.campusHealthPct}%
        </p>
      </div>

      <div className="rounded-lg border border-border border-t-[3px] border-t-amber bg-surface px-2.5 py-1.5 shadow-sm">
        <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
          <span className="truncate">Affected users</span>
          <span className="shrink-0 tabular-nums">{frame.currentStep.timeLabel}</span>
        </div>
        <p className="mt-0.5 font-serif text-xl font-normal tabular-nums text-amber-dark sm:text-2xl">
          {frame.metrics.affectedFictionalUsers}
        </p>
      </div>

      <div
        className="rounded-lg border border-border border-t-[3px] border-t-teal bg-surface px-2.5 py-1.5 shadow-sm"
        title="Modeled completion share: timeline step progression (up to 72%) plus response readiness boost"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
          <span className="font-medium">Recovery progress</span>
          <span className="shrink-0 tabular-nums">
            Elapsed {frame.metrics.disruptionDurationMinutes}m
            {frame.metrics.projectedTotalDurationMinutes > 0
              ? ` · est. ~${frame.metrics.projectedTotalDurationMinutes}m total`
              : ""}
          </span>
        </div>
        <div className="mt-0.5 flex items-baseline justify-between gap-2">
          <p className="font-serif text-xl font-normal tabular-nums text-teal-dark sm:text-2xl">
            {frame.metrics.recoveryProgressPct}%
          </p>
          <span className="text-[10px] text-muted-foreground">
            Step share + readiness
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-border border-t-[3px] border-t-primary bg-surface px-2.5 py-1.5 shadow-sm">
        <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
          <span className="truncate">Continuity</span>
          <span className="shrink-0 tabular-nums">
            {frame.metrics.isNeutralBaseline
              ? "Baseline"
              : `Bonus ${frame.metrics.decisionBonusPoints}/${frame.metrics.decisionBonusMax}`}
          </span>
        </div>
        <p className="mt-0.5 font-serif text-xl font-normal tabular-nums text-primary-dark sm:text-2xl">
          {frame.metrics.continuityScore}/100
        </p>
      </div>
    </section>
  );

  const sideContextContent = (
    <div className="flex h-full flex-col gap-2.5">
      {/* Switch between Facility Inspector and Decision Prompt cleanly */}
      <div className="inline-flex w-full rounded-md border border-border bg-surface p-0.5">
        <button
          type="button"
          onClick={() => setSideTab("inspector")}
          className={cn(
            "flex-1 rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
            !activeTabIsDecision
              ? "bg-primary-tint text-primary-dark"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Building Inspector
        </button>
        <button
          type="button"
          onClick={() => setSideTab("decision")}
          className={cn(
            "flex-1 inline-flex items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
            activeTabIsDecision
              ? "bg-amber-tint text-amber-dark"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span>
            Decision
            {frame.pendingCheckpoint
              ? ` (${frame.pendingCheckpoint.options.length} ${frame.pendingCheckpoint.options.length === 1 ? "choice" : "choices"})`
              : ""}
          </span>
          {frame.pendingCheckpoint && (
            <span className="size-2 rounded-full bg-amber-dark" aria-hidden="true" />
          )}
        </button>
      </div>

      {activeTabIsDecision || (frame.pendingCheckpoint && sideTab === "decision") ? (
        <DecisionContextPanel
          checkpoint={frame.pendingCheckpoint}
          timeLabel={frame.currentStep.timeLabel}
          situationSummary={frame.effectiveDescription}
          facilities={frame.facilities}
          lastDecisionFeedback={lastDecisionFeedback}
          onChooseOption={handleChooseDecision}
          onInspectFacility={handleSelectBuilding}
        />
      ) : (
        <FacilityInspectorDrawer
          facility={selectedFacility}
          onSelectDependency={handleSelectBuilding}
          linkedM7Scenario={frame.scenario.linkedM7Scenario}
          onCloseMobileSheet={
            mobileSheetOpen ? () => setMobileSheetOpen(false) : undefined
          }
        />
      )}
    </div>
  );

  const mainStageAndPlayback = (
    <>
      {/* 70% Campus Illustration + 30% Contextual Panel */}
      <section
        data-testid="campus-map-stage"
        className="grid gap-3.5 lg:grid-cols-[minmax(0,7fr)_minmax(310px,3fr)]"
      >
        <div className="min-w-0 space-y-2.5">
          {viewMode === "map" ? (
            <CampusMapSvg
              facilities={frame.facilities}
              selectedNodeId={selectedNodeId}
              onSelectNode={handleSelectBuilding}
              activeFlowEdges={frame.activeFlowEdges}
              isPlaying={isPlaying}
              prefersReduced={prefersReduced}
              isPresentationMode={presentationMode}
              isMobileViewport={isMobileViewport}
            />
          ) : (
            <Card data-testid="accessible-facility-list">
              <CardHeader className="border-b border-border pb-2.5">
                <CardTitle className="text-base">
                  Accessible facility status directory (9 simulated nodes)
                </CardTitle>
                <CardDescription className="text-xs">
                  Keyboard-navigable status overview of all campus buildings.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 pt-3 sm:grid-cols-2 xl:grid-cols-3">
                {CAMPUS_FACILITIES.map((def) => {
                  const runtime = frame.facilities[def.id];
                  const visual = HEALTH_VISUALS[runtime.healthState];
                  const Icon = visual.icon;
                  const active = def.id === selectedNodeId;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => handleSelectBuilding(def.id)}
                      className={cn(
                        "flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "border-primary bg-primary-tint/55"
                          : "border-border bg-surface hover:bg-background",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {def.name}
                        </span>
                        <Badge variant={visual.badgeVariant} className="gap-1">
                          <Icon className="size-3" strokeWidth={2} aria-hidden="true" />
                          <span>{visual.label}</span>
                        </Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {runtime.statusSummary} · {runtime.loadPct}% load
                      </p>
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Mobile Quick Selected-Facility Bar (Opens Bottom Sheet Cleanly) */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 lg:hidden">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground truncate">
                {selectedFacility.definition.name} ({HEALTH_VISUALS[selectedFacility.healthState].label})
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                {selectedFacility.statusSummary}
              </p>
            </div>
            <Button
              type="button"
              size="xs"
              variant={frame.pendingCheckpoint ? "default" : "outline"}
              onClick={() => {
                if (frame.pendingCheckpoint) setSideTab("decision");
                setMobileSheetOpen(true);
              }}
              data-testid="mobile-open-sheet-btn"
            >
              {frame.pendingCheckpoint ? "Respond now" : "Inspect"}
            </Button>
          </div>
        </div>

        {/* Desktop Contextual Panel (30% Right Side — bounded so stage stays crisp above fold) */}
        <div
          className={cn(
            "hidden lg:block min-w-0 lg:overflow-y-auto",
            presentationMode ? "lg:max-h-[505px]" : "lg:max-h-[525px]",
          )}
        >
          {sideContextContent}
        </div>
      </section>

      {/* Bottom Compact Playback, Timeline Scrubber & Event History Strip */}
      <Card accent="blue" data-testid="timeline-playback-card">
        <CardContent className="space-y-2.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={isPlaying ? "outline" : "default"}
                onClick={handleTogglePlay}
                disabled={Boolean(frame.pendingCheckpoint)}
                data-testid="sim-play-pause-btn"
              >
                {isPlaying ? (
                  <>
                    <Pause className="size-3.5" strokeWidth={1.7} />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="size-3.5" strokeWidth={1.7} />
                    <span>
                      {frame.isCompleted
                        ? "Replay"
                        : stepIndex > 0
                          ? "Resume"
                          : "Start"}
                    </span>
                  </>
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={stepIndex <= 0}
                aria-label="Previous simulation step"
                onClick={handleStepBackward}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={stepIndex >= maxStep}
                aria-label="Next simulation step"
                onClick={handleStepForward}
              >
                <ChevronRight className="size-4" />
              </Button>

              <div
                className="ml-0.5 inline-flex items-center rounded-md border border-border bg-background p-0.5"
                role="group"
                aria-label="Playback speed"
              >
                {([1, 2, 4] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSpeed(val)}
                    className={cn(
                      "rounded px-2 py-1 text-xs font-medium transition-colors",
                      speed === val
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {val}x
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {guidedActive && (
                <Badge variant="default">{guidedStageLabel}</Badge>
              )}
              <Badge variant={severityBadgeVariant(frame.effectiveSeverity)}>
                {frame.effectiveSeverity} event
              </Badge>
              <div className="inline-flex items-center rounded-md border border-border bg-background p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("map")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium",
                    viewMode === "map"
                      ? "bg-surface text-foreground shadow-sm"
                      : "text-muted-foreground",
                  )}
                >
                  <LayoutGrid className="size-3.5" />
                  <span>Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  data-testid="toggle-list-view-btn"
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium",
                    viewMode === "list"
                      ? "bg-surface text-foreground shadow-sm"
                      : "text-muted-foreground",
                  )}
                >
                  <List className="size-3.5" />
                  <span>List</span>
                </button>
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setShowEventHistory((prev) => !prev)}
                aria-expanded={showEventHistory}
              >
                <History className="size-3.5" aria-hidden="true" />
                <span>Event log ({timelineHistory.length})</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-foreground">
              <Clock3 className="size-3.5 text-primary" aria-hidden="true" />
              <span className="tabular-nums">
                Simulation event {stepIndex + 1} of {frame.scenario.steps.length} ·{" "}
                {frame.currentStep.timeLabel}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={maxStep}
              value={stepIndex}
              aria-label="Scrub simulation timeline step"
              onChange={(e) => {
                setIsPlaying(false);
                const nextIdx = Number(e.target.value);
                if (nextIdx < stepIndex) {
                  setSelectedChoices((prev) =>
                    pruneFutureDecisions(scenarioKey, prev, nextIdx),
                  );
                }
                setStepIndex(nextIdx);
              }}
              className="h-2 w-full cursor-pointer accent-primary"
            />
          </div>

          <div className="rounded-md border border-border bg-background/70 px-3 py-2 text-xs">
            <span className="font-semibold text-foreground">
              {frame.effectiveTitle}:{" "}
            </span>
            <span className="text-muted-foreground">
              {frame.effectiveDescription}
            </span>
          </div>

          {showEventHistory && (
            <div className="max-h-36 overflow-y-auto rounded-md border border-border bg-surface p-2.5 text-xs">
              <p className="mb-1.5 font-semibold text-foreground">
                Chronological simulation trace
              </p>
              <ul className="space-y-1">
                {timelineHistory.map((item) => (
                  <li
                    key={item.index}
                    className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/50 pb-1 last:border-b-0"
                  >
                    <span>
                      <strong className="tabular-nums text-primary-dark">
                        {item.timeLabel}
                      </strong>{" "}
                      — {item.title}
                    </span>
                    {item.chosenLabel && (
                      <Badge variant="teal" className="text-[10px]">
                        Decision: {item.chosenLabel}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );

  return (
    <RoleGuard allowedRoles={["admin"]}>
      {/* Presentation Mode Overlay (Collapses sidebar & nonessential nav, Escape exits cleanly) */}
      {presentationMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Presentation mode view"
          data-testid="presentation-mode-overlay"
          className="fixed inset-0 z-50 flex flex-col gap-2 overflow-y-auto bg-background p-2.5 sm:px-5 sm:py-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-serif text-base font-semibold text-foreground sm:text-lg">
                Campus Digital Twin — {frame.scenario.title}
              </h2>
              <Badge variant="default">Campus Digital Twin — Simulated Environment</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                onClick={handleStartGuided}
              >
                <Sparkles className="size-3.5" />
                <span>Guided run</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setPresentationMode(false)}
                data-testid="exit-presentation-btn"
              >
                <X className="size-3.5" />
                <span>Exit Presentation (Esc)</span>
              </Button>
            </div>
          </div>

          {metricsBar}
          {mainStageAndPlayback}
        </div>
      )}

      {/* Mobile Bottom Sheet for Building Inspection / Decision Prompt */}
      {mobileSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-foreground/30 lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheetOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Facility inspector and decision controls"
            data-testid="mobile-bottom-sheet"
            className="max-h-[82vh] w-full overflow-y-auto rounded-t-xl border-t border-border bg-background p-3 shadow-lg"
          >
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border" />
            {sideContextContent}
          </div>
        </div>
      )}

      {/* Standard Embedded Portal Workspace (Map First Above the Fold at 1440 & 1366) */}
      <div className="space-y-2.5">
        {/* Compact Single Header */}
        <header className="flex flex-col gap-2 border-b border-border pb-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-serif text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                Campus Digital Twin
              </h1>
              <Badge variant="default" className="gap-1">
                <ShieldCheck className="size-3" strokeWidth={1.8} aria-hidden="true" />
                <span>Simulated Environment</span>
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground" title={frame.scenario.fictionalActorsLabel}>
              Synthetic tabletop ·{" "}
              <span className="font-medium text-foreground">{frame.scenario.title}</span>{" "}
              · Synthetic personas only
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Expandable Scenario Selector */}
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={scenarioMenuOpen}
                data-testid="scenario-selector-toggle"
                onClick={() => setScenarioMenuOpen((prev) => !prev)}
                className="justify-between gap-1.5"
              >
                <span className="max-w-[min(100%,22rem)] sm:max-w-none">{frame.scenario.title}</span>
                {scenarioMenuOpen ? (
                  <ChevronUp className="size-3.5 text-muted-foreground" />
                ) : (
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                )}
              </Button>

              {scenarioMenuOpen && (
                <div
                  role="menu"
                  data-testid="scenario-selector-dropdown"
                  className="absolute right-0 z-40 mt-1.5 w-80 max-w-[92vw] rounded-lg border border-border bg-surface p-2 shadow-lg sm:w-96"
                >
                  <div className="mb-1.5 flex items-center justify-between px-1.5 pt-0.5 text-[11px] font-semibold text-muted-foreground">
                    <span>Select predefined scenario</span>
                    <button
                      type="button"
                      onClick={() => setScenarioMenuOpen(false)}
                      className="text-foreground hover:text-primary"
                    >
                      Close
                    </button>
                  </div>
                  <div className="space-y-1">
                    {SCENARIO_SELECTION_ORDER.map((key) => {
                      const def = DIGITAL_TWIN_SCENARIOS[key];
                      const active = key === scenarioKey;
                      const backendMeta = contextData?.available_scenarios.find(
                        (s) => s.key === key,
                      );
                      return (
                        <button
                          key={key}
                          type="button"
                          data-testid={`scenario-card-${key}`}
                          onClick={() => handleSelectScenario(key)}
                          className={cn(
                            "flex w-full items-start justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition-colors",
                            active
                              ? "border-primary bg-primary-tint/70"
                              : "border-transparent hover:border-border hover:bg-background",
                          )}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground">
                              {def.title}
                            </p>
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                              {def.learningObjective}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Badge variant={severityBadgeVariant(def.severity)}>
                              {def.severity === "low" ? "Baseline" : def.severity}
                            </Badge>
                            {backendMeta && (
                              <span className="text-[10px] tabular-nums text-muted-foreground">
                                ~{backendMeta.duration_seconds_estimate}s
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <Button
              type="button"
              size="sm"
              onClick={handleStartGuided}
              data-testid="start-guided-sim-btn"
            >
              <Sparkles className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>Start Guided Simulation</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPresentationMode(true)}
              data-testid="presentation-mode-btn"
            >
              <MonitorPlay className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span className="hidden sm:inline">Presentation Mode</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRestart}
              aria-label="Reset simulation"
            >
              <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span className="hidden xl:inline">Reset</span>
            </Button>
          </div>
        </header>

        <BackendStartupBanner
          wakeState={readiness}
          onRetry={() => void retryBackendConnection()}
        />

        {loading ? (
          <CardGridSkeleton count={3} />
        ) : error ? (
          <PortalErrorState error={error} onRetry={() => void loadContext()} />
        ) : (
          <>
            {metricsBar}
            {mainStageAndPlayback}

            {/* Below-the-Fold Outcome Comparison & Methodology */}
            <OutcomeComparisonPanel
              comparison={comparison}
              onReplayDifferentStrategy={handleReplayAnotherStrategy}
              prefersReduced={prefersReduced}
            />

            {/* Below-the-Fold Connected Workflows & Simulation Disclosure */}
            <Card accent="blue" data-testid="twin-crosslinks-card">
              <CardHeader className="border-b border-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      Simulation methodology &amp; connected CampusGuard workflows
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {contextData?.synthetic_scope_note ??
                        "Campus Digital Twin — Simulated Environment. Zero live campus monitoring or external infrastructure scanning occurs."}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/app/security-monitoring?scenario=${encodeURIComponent(
                        frame.scenario.linkedM7Scenario,
                      )}`}
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                    >
                      <Activity className="size-3.5" />
                      <span>M7 Security Monitoring</span>
                    </Link>
                    <Link
                      href="/app/threat-graph"
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                    >
                      <Network className="size-3.5" />
                      <span>M4 Threat Graph</span>
                    </Link>
                    <Link
                      href="/app/ai-analyst"
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                    >
                      <Bot className="size-3.5" />
                      <span>M5 AI Analyst</span>
                    </Link>
                    <Link
                      href="/app/predictions"
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                    >
                      <TrendingUp className="size-3.5" />
                      <span>M9 Predictions</span>
                    </Link>
                    <Link
                      href={`/app/awareness?module=${encodeURIComponent(
                        scenarioKey === "unusual_auth_activity"
                          ? "mfa"
                          : scenarioKey === "phishing_awareness"
                            ? "phishing"
                            : "incident_reporting",
                      )}`}
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                    >
                      <BookOpen className="size-3.5" />
                      <span>M9 Related Lesson</span>
                    </Link>
                  </div>
                </div>
              </CardHeader>

              {contextData?.is_demo &&
                (contextData.linked_demo_incidents.length > 0 ||
                  contextData.linked_demo_investigations.length > 0) && (
                  <CardContent className="grid gap-3 pt-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-foreground">
                        Demo incidents inside your isolated workspace (M2)
                      </p>
                      <ul className="space-y-1.5">
                        {contextData.linked_demo_incidents.map((inc) => (
                          <li
                            key={inc.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-foreground">
                                {inc.reference}
                              </span>{" "}
                              <span className="text-muted-foreground">
                                · {inc.preview}
                              </span>
                            </div>
                            <Link
                              href={`/app/incidents/${inc.id}`}
                              className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
                            >
                              <span>Inspect</span>
                              <ArrowRight className="size-3" />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-foreground">
                        Demo AI investigations &amp; approvals (M5)
                      </p>
                      {contextData.linked_demo_investigations.length === 0 ? (
                        <p className="rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
                          No M5 investigations generated in this workspace yet. Generate one from Incident Management or AI Security Analyst.
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {contextData.linked_demo_investigations.map((inv) => (
                            <li
                              key={inv.id}
                              className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-foreground">
                                  {inv.reference}
                                </span>{" "}
                                <span className="text-muted-foreground">
                                  · {inv.title}
                                </span>
                              </div>
                              <Link
                                href="/app/ai-analyst"
                                className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
                              >
                                <span>Open brief</span>
                                <ArrowRight className="size-3" />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </CardContent>
                )}
            </Card>
          </>
        )}
      </div>
    </RoleGuard>
  );
}
