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
  AlertTriangle,
  ArrowRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  Gauge,
  LayoutGrid,
  List,
  Network,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { cn } from "cn";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { PageHeader } from "@/components/app/page-header";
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
import { useAuth } from "@/lib/auth";
import {
  CAMPUS_FACILITIES,
  DIGITAL_TWIN_SCENARIOS,
  SCENARIO_SELECTION_ORDER,
} from "@/lib/digital-twin/scenarios";
import type { CampusNodeId } from "@/lib/digital-twin/types";
import { TONE_CLASSES } from "@/lib/motion";

import { CampusMapSvg } from "./campus-map-svg";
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

  const [contextData, setContextData] = useState<DigitalTwinContextResponse | null>(
    null,
  );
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

  const auditedRunKeysRef = useRef<Set<string>>(new Set());
  const auditedCompleteKeysRef = useRef<Set<string>>(new Set());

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
        // Audit logging is advisory telemetry; keep instant simulator UX smooth.
      });
    },
    [scenarioKey],
  );

  // Clean playback loop: pauses automatically on decision checkpoints, completion, or unmount.
  useEffect(() => {
    if (!isPlaying) return undefined;
    if (frame.pendingCheckpoint !== null || frame.isCompleted) {
      const id = window.setTimeout(() => setIsPlaying(false), 0);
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
      if (nextIndex >= max || nextStep?.checkpointId) {
        // Defer pause check to next frame check cleanly if pending checkpoint appears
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
  ]);

  // Emit completion audit event at most once per scenario run session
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
    setScenarioKey(nextKey);
    setStepIndex(0);
    setSelectedChoices({});
    setSelectedNodeId(getScenarioDefinition(nextKey).primaryTriggerNode);
  }, []);

  const handleRestart = useCallback(() => {
    setIsPlaying(false);
    setStepIndex(0);
    setSelectedChoices({});
    setSelectedNodeId(getScenarioDefinition(scenarioKey).primaryTriggerNode);
  }, [scenarioKey]);

  const handleReplayAnotherStrategy = useCallback(() => {
    logAuditOnce("scenario_replayed");
    setStepIndex(0);
    setSelectedChoices({});
    setSelectedNodeId(getScenarioDefinition(scenarioKey).primaryTriggerNode);
    setIsPlaying(true);
  }, [logAuditOnce, scenarioKey]);

  const handleStartGuided = useCallback(() => {
    const targetKey: DigitalTwinScenarioKey =
      scenarioKey === "normal_baseline" ? "phishing_awareness" : scenarioKey;
    setScenarioKey(targetKey);
    setSelectedChoices({});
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
    (checkpointId: string, optionId: string, optionLabel: string) => {
      setSelectedChoices((prev) => ({ ...prev, [checkpointId]: optionId }));
      logAuditOnce("decision_recorded", {
        decisionId: optionId,
        decisionLabel: optionLabel,
      });
      // Advance immediately into the consequence step cleanly and keep running smoothly
      setStepIndex((prev) =>
        Math.min(frame.scenario.steps.length - 1, prev + 1),
      );
      setIsPlaying(true);
    },
    [frame.scenario.steps.length, logAuditOnce],
  );

  const selectedFacility =
    frame.facilities[selectedNodeId] ?? frame.facilities.academic_block;
  const maxStep = Math.max(0, frame.scenario.steps.length - 1);
  const guidedStageLabel = frame.isCompleted
    ? "Step 4 of 4: Compare outcomes & replay"
    : frame.pendingCheckpoint
      ? "Step 3 of 4: Weigh trade-offs & pick a response"
      : stepIndex <= 1
        ? "Step 1 of 4: Watch initial disruption spread"
        : "Step 2 of 4: Click any building to inspect impact";

  return (
    <RoleGuard allowedRoles={["admin"]}>
      <div className="space-y-6">
        <PageHeader
          title="Campus Digital Twin & Security Resilience Simulator"
          badge="Campus Digital Twin — Simulated Environment"
          description="Interactive educational tabletop model for exploring cyber & operational campus disruptions and human response outcomes."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={handleStartGuided}
                data-testid="start-guided-sim-btn"
              >
                <Sparkles className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                Start Guided Simulation (~2 min)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRestart}
              >
                <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Reset run
              </Button>
            </div>
          }
        />

        <BackendStartupBanner
          wakeState={readiness}
          onRetry={() => void retryBackendConnection()}
        />

        {/* Mandatory Synthetic Environment Banner */}
        <div
          role="note"
          className="flex flex-col gap-2 rounded-lg border border-primary/25 bg-primary-tint/55 px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
          data-testid="simulated-environment-banner"
        >
          <div className="flex items-start gap-2.5">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-primary"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="font-semibold text-primary-dark">
                Campus Digital Twin — Simulated Environment
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {contextData?.synthetic_scope_note ??
                  "All nine fictional buildings, service statuses, and continuity projections are synthetic educational models. Zero live networks, devices, or external targets are contacted."}
              </p>
            </div>
          </div>
          {guidedActive && (
            <div className="flex flex-col items-start gap-1.5 sm:items-end shrink-0">
              <Badge variant="default">Guided simulation mode active</Badge>
              <span className="text-[11px] font-medium text-primary-dark">
                {guidedStageLabel}
              </span>
            </div>
          )}
        </div>

        {loading ? (
          <CardGridSkeleton count={3} />
        ) : error ? (
          <PortalErrorState
            error={error}
            onRetry={() => void loadContext()}
          />
        ) : (
          <>
            {/* Scenario Selector Strip (compact 6-scenario bar keeps interactive map above fold) */}
            <section aria-label="Disruption scenario library" className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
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
                        "flex min-w-0 flex-col justify-between rounded-lg border px-2.5 py-2 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "border-primary bg-primary-tint/75 shadow-sm"
                          : "border-border bg-surface hover:bg-background hover:shadow-sm",
                      )}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <Badge variant={severityBadgeVariant(def.severity)}>
                            {def.severity === "low" ? "Baseline" : `${def.severity}`}
                          </Badge>
                          <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                            {backendMeta
                              ? `~${backendMeta.duration_seconds_estimate}s`
                              : ""}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs font-semibold leading-snug text-foreground">
                          {def.title}
                        </p>
                      </div>
                      <p className="mt-1.5 text-[10px] font-medium text-primary-dark">
                        {active ? "Selected in simulator" : "Load scenario"}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs">
                <p className="min-w-0 text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {frame.scenario.title}:{" "}
                  </span>
                  {frame.scenario.learningObjective}
                </p>
                <span className="shrink-0 text-[11px] text-primary-dark">
                  {frame.scenario.fictionalActorsLabel}
                </span>
              </div>
            </section>

            {/* Primary Live Simulation KPIs */}
            <section
              aria-label="Simulated campus metrics"
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Card accent="blue">
                <CardHeader className="pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <CardDescription className="text-xs">
                      Simulated campus health
                    </CardDescription>
                    <span
                      aria-hidden="true"
                      className={`flex size-8 items-center justify-center rounded-md ${TONE_CLASSES.blue.iconBox}`}
                    >
                      <Activity className="size-4" strokeWidth={1.75} />
                    </span>
                  </div>
                  <p className="font-serif text-3xl font-normal tabular-nums text-primary-dark">
                    {frame.metrics.campusHealthPct}%
                  </p>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Availability {frame.metrics.serviceAvailabilityPct}% · Weighted across 9 units
                </CardContent>
              </Card>

              <Card accent="amber">
                <CardHeader className="pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <CardDescription className="text-xs">
                      Affected fictional users
                    </CardDescription>
                    <span
                      aria-hidden="true"
                      className={`flex size-8 items-center justify-center rounded-md ${TONE_CLASSES.amber.iconBox}`}
                    >
                      <Users className="size-4" strokeWidth={1.75} />
                    </span>
                  </div>
                  <p className="font-serif text-3xl font-normal tabular-nums text-amber-dark">
                    {frame.metrics.affectedFictionalUsers}
                  </p>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Synthetic exercise cohort only ({frame.currentStep.timeLabel})
                </CardContent>
              </Card>

              <Card accent="teal">
                <CardHeader className="pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <CardDescription className="text-xs">
                      Recovery progress
                    </CardDescription>
                    <span
                      aria-hidden="true"
                      className={`flex size-8 items-center justify-center rounded-md ${TONE_CLASSES.teal.iconBox}`}
                    >
                      <Gauge className="size-4" strokeWidth={1.75} />
                    </span>
                  </div>
                  <p className="font-serif text-3xl font-normal tabular-nums text-teal-dark">
                    {frame.metrics.recoveryProgressPct}%
                  </p>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Est. remaining: {frame.metrics.estimatedRecoveryMinutes} min · Delay:{" "}
                  {frame.metrics.responseDelayMinutes} min
                </CardContent>
              </Card>

              <Card accent="blue">
                <CardHeader className="pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <CardDescription className="text-xs">
                      Continuity score
                    </CardDescription>
                    <span
                      aria-hidden="true"
                      className={`flex size-8 items-center justify-center rounded-md ${TONE_CLASSES.blue.iconBox}`}
                    >
                      <Compass className="size-4" strokeWidth={1.75} />
                    </span>
                  </div>
                  <p className="font-serif text-3xl font-normal tabular-nums text-primary-dark">
                    {frame.metrics.continuityScore}/100
                  </p>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Elapsed simulated disruption: {frame.metrics.disruptionDurationMinutes} min
                </CardContent>
              </Card>
            </section>

            {/* Interactive Decision Checkpoint Callout (Auto-pauses simulation clearly) */}
            {frame.pendingCheckpoint && (
              <Card
                accent="amber"
                className="border-amber/60 bg-amber-tint/35"
                data-testid="decision-checkpoint-card"
              >
                <CardHeader className="border-b border-border/80 pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="amber" className="gap-1">
                        <AlertTriangle className="size-3" strokeWidth={2} aria-hidden="true" />
                        Simulation paused at decision point
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {frame.currentStep.timeLabel}
                      </span>
                    </div>
                  </div>
                  <CardTitle className="mt-1.5 text-base">
                    {frame.pendingCheckpoint.title}
                  </CardTitle>
                  <CardDescription className="text-xs text-foreground">
                    {frame.pendingCheckpoint.question} —{" "}
                    <span className="text-muted-foreground">
                      {frame.pendingCheckpoint.contextNote}
                    </span>
                  </CardDescription>
                </CardHeader>

                <CardContent className="grid gap-3 pt-4 md:grid-cols-3">
                  {frame.pendingCheckpoint.options.map((opt) => (
                    <div
                      key={opt.id}
                      className="flex flex-col justify-between rounded-lg border border-border bg-surface p-3.5 shadow-sm"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant={
                              opt.branchTag === "proactive"
                                ? "teal"
                                : opt.branchTag === "balanced"
                                  ? "default"
                                  : "outline"
                            }
                          >
                            {opt.branchTag === "proactive"
                              ? "Proactive option"
                              : opt.branchTag === "balanced"
                                ? "Moderate option"
                                : "Delayed baseline"}
                          </Badge>
                          <span className="text-[11px] tabular-nums text-muted-foreground">
                            ~{opt.coordinationTimeMinutes}m prep
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-foreground">
                          {opt.label}
                        </p>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {opt.rationale}
                        </p>
                        <div className="space-y-1 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                          <p>
                            <span className="font-medium text-foreground">Cost: </span>
                            {opt.resourceCost}
                          </p>
                          <p>
                            <span className="font-medium text-foreground">Trade-off: </span>
                            {opt.serviceTradeoff}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={opt.branchTag === "proactive" ? "default" : "outline"}
                        className="mt-3 w-full"
                        data-testid={`decision-option-${opt.id}`}
                        onClick={() =>
                          handleChooseDecision(
                            frame.pendingCheckpoint!.id,
                            opt.id,
                            opt.label,
                          )
                        }
                      >
                        Choose &amp; continue
                      </Button>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {/* Interactive Map + Timeline + Contextual Drawer */}
            <section
              data-testid="campus-map-stage"
              className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]"
            >
              <div className="min-w-0 space-y-4">
                {/* Timeline Playback & Narration Control Bar */}
                <Card accent="blue" data-testid="timeline-playback-card">
                  <CardContent className="space-y-3 py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
                              Pause
                            </>
                          ) : (
                            <>
                              <Play className="size-3.5" strokeWidth={1.7} />
                              {frame.isCompleted
                                ? "Replay"
                                : stepIndex > 0
                                  ? "Resume"
                                  : "Start"}
                            </>
                          )}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={stepIndex <= 0}
                          aria-label="Previous simulation step"
                          onClick={() => {
                            setIsPlaying(false);
                            const nextIdx = Math.max(0, stepIndex - 1);
                            setSelectedChoices((prev) =>
                              pruneFutureDecisions(scenarioKey, prev, nextIdx),
                            );
                            setStepIndex(nextIdx);
                          }}
                        >
                          <ChevronLeft className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={stepIndex >= maxStep}
                          aria-label="Next simulation step"
                          onClick={() => {
                            setIsPlaying(false);
                            setStepIndex((prev) => Math.min(maxStep, prev + 1));
                          }}
                        >
                          <ChevronRight className="size-4" />
                        </Button>

                        <div
                          className="ml-1 inline-flex items-center rounded-md border border-border bg-background p-0.5"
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
                            Map view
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
                            Accessible list
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Interactive Scrubber */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <Clock3 className="size-3.5 text-primary" aria-hidden="true" />
                          <span>
                            Step {stepIndex + 1} of {frame.scenario.steps.length} ·{" "}
                            {frame.currentStep.timeLabel}
                          </span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {guidedActive && (
                            <Badge variant="default">{guidedStageLabel}</Badge>
                          )}
                          <Badge variant={severityBadgeVariant(frame.effectiveSeverity)}>
                            {frame.effectiveSeverity} event severity
                          </Badge>
                        </div>
                      </div>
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

                    {/* Active Step Narration */}
                    <div className="rounded-md border border-border bg-background/70 p-3">
                      <p className="text-sm font-semibold text-foreground">
                        {frame.effectiveTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {frame.effectiveDescription}
                      </p>
                    </div>
                  </CardContent>
                </Card>

                {/* Isometric SVG Campus Map OR Keyboard-Accessible Facility Grid */}
                {viewMode === "map" ? (
                  <CampusMapSvg
                    facilities={frame.facilities}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={(nodeId) => setSelectedNodeId(nodeId)}
                    activeFlowEdges={frame.activeFlowEdges}
                    isPlaying={isPlaying}
                    prefersReduced={prefersReduced}
                  />
                ) : (
                  <Card data-testid="accessible-facility-list">
                    <CardHeader className="border-b border-border pb-3">
                      <CardTitle className="text-base">
                        Accessible facility status directory (9 simulated campus nodes)
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Select any row to inspect dependencies, load, and recommended action.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-2.5 pt-4 sm:grid-cols-2">
                      {CAMPUS_FACILITIES.map((def) => {
                        const runtime = frame.facilities[def.id];
                        const visual = HEALTH_VISUALS[runtime.healthState];
                        const Icon = visual.icon;
                        const active = def.id === selectedNodeId;
                        return (
                          <button
                            key={def.id}
                            type="button"
                            onClick={() => setSelectedNodeId(def.id)}
                            className={cn(
                              "flex flex-col justify-between rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              active
                                ? "border-primary bg-primary-tint/55"
                                : "border-border bg-surface hover:bg-background",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {def.name} ({def.shortCode})
                              </span>
                              <Badge variant={visual.badgeVariant} className="gap-1">
                                <Icon className="size-3" strokeWidth={2} aria-hidden="true" />
                                <span>{visual.label}</span>
                              </Badge>
                            </div>
                            <p className="mt-1.5 text-xs text-muted-foreground">
                              {runtime.statusSummary} · Load {runtime.loadPct}%
                            </p>
                          </button>
                        );
                      })}
                    </CardContent>
                  </Card>
                )}
              </div>

              {/* Contextual Building Inspector Drawer */}
              <div className="min-w-0">
                <FacilityInspectorDrawer
                  facility={selectedFacility}
                  onSelectDependency={(id) => setSelectedNodeId(id)}
                  linkedM7Scenario={frame.scenario.linkedM7Scenario}
                />
              </div>
            </section>

            {/* Before vs. After Resilience Comparison (Lazy Loaded Recharts) */}
            <OutcomeComparisonPanel
              comparison={comparison}
              onReplayDifferentStrategy={handleReplayAnotherStrategy}
              prefersReduced={prefersReduced}
            />

            {/* Connected CampusGuard Workflows (Strict Tenant & Demo Scope) */}
            <Card accent="blue" data-testid="twin-crosslinks-card">
              <CardHeader className="border-b border-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      Explore connected CampusGuard defense workflows
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {contextData?.is_demo
                        ? `Isolated Judge Demo workspace (${contextData.institution_name}) — sample records linked below remain separated per judge session.`
                        : `${contextData?.institution_name ?? "Institution"} — ${contextData?.incident_count ?? 0} authorized incident(s), ${contextData?.investigation_count ?? 0} investigation brief(s), ${contextData?.m7_open_events_count ?? 0} open simulated monitoring event(s).`}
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
