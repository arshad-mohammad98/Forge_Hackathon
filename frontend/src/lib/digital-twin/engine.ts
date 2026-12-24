import {
  CAMPUS_FACILITIES,
  DIGITAL_TWIN_SCENARIOS,
} from "./scenarios";
import type {
  CampusNodeId,
  DecisionBranchTag,
  DigitalTwinScenarioDefinition,
  EvaluatedSimulationFrame,
  FacilityHealthState,
  FacilityRuntimeState,
  FacilityStepPatch,
  OutcomeComparisonSummary,
  SimulationDecisionCheckpoint,
  SimulationDecisionOption,
  SimulationMetrics,
  TimelineComparisonPoint,
} from "./types";
import type { DigitalTwinScenarioKey } from "@/lib/api/digital-twin";

export const HEALTH_STATE_SCORES: Record<FacilityHealthState, number> = {
  healthy: 100,
  restored: 96,
  recovering: 76,
  attention_required: 62,
  disrupted: 28,
};

export const HEALTH_STATE_LABELS: Record<FacilityHealthState, string> = {
  healthy: "Healthy",
  attention_required: "Attention Required",
  disrupted: "Disrupted",
  recovering: "Recovering",
  restored: "Restored",
};

const TOTAL_FACILITY_WEIGHT = CAMPUS_FACILITIES.reduce(
  (acc, node) => acc + node.baseWeight,
  0,
);
const TOTAL_FICTIONAL_USERS = CAMPUS_FACILITIES.reduce(
  (acc, node) => acc + node.fictionalUsersCount,
  0,
);

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function getScenarioDefinition(
  key: DigitalTwinScenarioKey,
): DigitalTwinScenarioDefinition {
  return DIGITAL_TWIN_SCENARIOS[key] ?? DIGITAL_TWIN_SCENARIOS.phishing_awareness;
}

export function createInitialFacilityStates(): Record<
  CampusNodeId,
  FacilityRuntimeState
> {
  const initial = {} as Record<CampusNodeId, FacilityRuntimeState>;
  for (const def of CAMPUS_FACILITIES) {
    initial[def.id] = {
      definition: def,
      healthState: "healthy",
      loadPct: 36,
      statusSummary: "Operating within normal parameters",
      operationalImpact: def.defaultOperationalNote,
      recommendedAction: "Continue standard monitoring checklist",
      affectedServices: [...def.criticalServices],
    };
  }
  return initial;
}

function applyPatches(
  target: Record<CampusNodeId, FacilityRuntimeState>,
  patches: Partial<Record<CampusNodeId, FacilityStepPatch>> | undefined,
): void {
  if (!patches) return;
  for (const [rawId, patch] of Object.entries(patches)) {
    if (!patch) continue;
    const nodeId = rawId as CampusNodeId;
    const current = target[nodeId];
    if (!current) continue;
    target[nodeId] = {
      ...current,
      healthState: patch.state,
      statusSummary: patch.statusSummary,
      operationalImpact: patch.operationalImpact,
      recommendedAction: patch.recommendedAction,
      affectedServices: patch.affectedServices
        ? [...patch.affectedServices]
        : current.affectedServices,
      loadPct: clamp(patch.loadPct ?? current.loadPct, 5, 100),
    };
  }
}

function findSelectedOption(
  checkpoint: SimulationDecisionCheckpoint,
  selectedChoices: Record<string, string>,
  fallbackToBaseline: boolean,
): SimulationDecisionOption | undefined {
  const chosenId = selectedChoices[checkpoint.id];
  if (chosenId) {
    const found = checkpoint.options.find((opt) => opt.id === chosenId);
    if (found) return found;
  }
  if (!fallbackToBaseline) return undefined;
  return (
    checkpoint.options.find((opt) => opt.id === checkpoint.baselineDefaultOptionId) ??
    checkpoint.options[checkpoint.options.length - 1]
  );
}

interface AggregatedDecisions {
  branchTag: DecisionBranchTag;
  durationFactor: number;
  usersImpactFactor: number;
  recoveryBoostPct: number;
  continuityBonus: number;
  coordinationTimeMinutes: number;
  chosenLabels: string[];
}

function aggregateDecisionsUpToStep(
  scenario: DigitalTwinScenarioDefinition,
  selectedChoices: Record<string, string>,
  stepIndex: number,
  fallbackPastDecisionsToBaseline = true,
): AggregatedDecisions {
  const activeOptions: SimulationDecisionOption[] = [];

  for (const ckpt of scenario.checkpoints) {
    const isPastCheckpoint = ckpt.triggerStepIndex < stepIndex;
    const isCurrentResolved =
      ckpt.triggerStepIndex === stepIndex && Boolean(selectedChoices[ckpt.id]);
    if (!isPastCheckpoint && !isCurrentResolved) continue;

    const option = findSelectedOption(
      ckpt,
      selectedChoices,
      fallbackPastDecisionsToBaseline,
    );
    if (option) activeOptions.push(option);
  }

  if (activeOptions.length === 0) {
    return {
      branchTag: scenario.key === "normal_baseline" ? "proactive" : "delayed",
      durationFactor: 1,
      usersImpactFactor: 1,
      recoveryBoostPct: scenario.key === "normal_baseline" ? 28 : 0,
      continuityBonus: scenario.key === "normal_baseline" ? 28 : 0,
      coordinationTimeMinutes: 0,
      chosenLabels: [],
    };
  }

  let tagScore = 0;
  let durationSum = 0;
  let usersSum = 0;
  let recoveryBoostTotal = 0;
  let continuityTotal = 0;
  let totalCoordMinutes = 0;

  for (const opt of activeOptions) {
    if (opt.branchTag === "proactive") tagScore += 2;
    else if (opt.branchTag === "balanced") tagScore += 1;
    durationSum += opt.durationFactor;
    usersSum += opt.usersImpactFactor;
    recoveryBoostTotal += opt.recoveryBoostPct;
    continuityTotal += opt.continuityBonus;
    totalCoordMinutes += opt.coordinationTimeMinutes;
  }

  const avgTagScore = tagScore / activeOptions.length;
  const branchTag: DecisionBranchTag =
    avgTagScore >= 1.5 ? "proactive" : avgTagScore >= 0.75 ? "balanced" : "delayed";

  return {
    branchTag,
    durationFactor: clamp(durationSum / activeOptions.length, 0.35, 1.1),
    usersImpactFactor: clamp(usersSum / activeOptions.length, 0.28, 1.15),
    recoveryBoostPct: clamp(Math.round(recoveryBoostTotal / activeOptions.length), 0, 35),
    continuityBonus: clamp(Math.round(continuityTotal / activeOptions.length), 0, 30),
    coordinationTimeMinutes: totalCoordMinutes,
    chosenLabels: activeOptions.map((o) => o.label),
  };
}

/**
 * Remove any recorded decisions for checkpoints at or ahead of a rewind target step.
 * Preserves decisions belonging strictly before targetStepIndex so rewinding never keeps stale future paths.
 */
export function pruneFutureDecisions(
  scenarioKey: DigitalTwinScenarioKey,
  selectedChoices: Record<string, string>,
  targetStepIndex: number,
): Record<string, string> {
  const scenario = getScenarioDefinition(scenarioKey);
  const pruned: Record<string, string> = {};
  for (const ckpt of scenario.checkpoints) {
    if (ckpt.triggerStepIndex < targetStepIndex && selectedChoices[ckpt.id]) {
      pruned[ckpt.id] = selectedChoices[ckpt.id];
    }
  }
  return pruned;
}

export function evaluateSimulationFrame(
  scenarioKey: DigitalTwinScenarioKey,
  stepIndex: number,
  selectedChoices: Record<string, string> = {},
): EvaluatedSimulationFrame {
  const scenario = getScenarioDefinition(scenarioKey);
  const maxStep = Math.max(0, scenario.steps.length - 1);
  const boundedStepIndex = clamp(Math.trunc(stepIndex), 0, maxStep);

  const facilities = createInitialFacilityStates();

  for (let i = 0; i <= boundedStepIndex; i += 1) {
    const step = scenario.steps[i];
    applyPatches(facilities, step.baseFacilityPatches);

    const stepDecisions = aggregateDecisionsUpToStep(
      scenario,
      selectedChoices,
      i,
      true,
    );
    const branch = step.branchOverrides?.[stepDecisions.branchTag];
    if (branch) {
      applyPatches(facilities, branch.facilityPatches);
    }
  }

  const currentStep = scenario.steps[boundedStepIndex];
  const decisionsAtStep = aggregateDecisionsUpToStep(
    scenario,
    selectedChoices,
    boundedStepIndex,
    true,
  );
  const currentBranch = currentStep.branchOverrides?.[decisionsAtStep.branchTag];

  let weightedHealthSum = 0;
  for (const def of CAMPUS_FACILITIES) {
    const state = facilities[def.id].healthState;
    weightedHealthSum += HEALTH_STATE_SCORES[state] * def.baseWeight;
  }
  const campusHealthPct =
    TOTAL_FACILITY_WEIGHT > 0
      ? clamp(Math.round(weightedHealthSum / TOTAL_FACILITY_WEIGHT), 0, 100)
      : 100;

  const availabilityRecoveryBoost = currentBranch?.availabilityRecoveryBoostPct ?? 0;
  const serviceAvailabilityPct = clamp(
    Math.round(100 - currentStep.availabilityPenaltyPct + availabilityRecoveryBoost),
    15,
    100,
  );

  const usersMultiplier =
    currentBranch?.affectedUsersMultiplier ?? decisionsAtStep.usersImpactFactor;
  const affectedFictionalUsers = clamp(
    Math.round(currentStep.affectedUsersCount * usersMultiplier),
    0,
    TOTAL_FICTIONAL_USERS,
  );

  const durationMultiplier =
    currentBranch?.durationMultiplier ?? decisionsAtStep.durationFactor;
  const disruptionDurationMinutes = Math.max(
    0,
    Math.round(currentStep.disruptionMinutesAtStep * durationMultiplier),
  );

  const isBaseline = scenario.key === "normal_baseline";
  const progressFraction = maxStep > 0 ? boundedStepIndex / maxStep : 1;
  const recoveryProgressPct = isBaseline
    ? 100
    : clamp(
        Math.round(
          progressFraction * 72 +
            (boundedStepIndex >= 2 ? decisionsAtStep.recoveryBoostPct : 0),
        ),
        0,
        100,
      );

  const estimatedRecoveryMinutes = isBaseline
    ? 0
    : Math.max(0, Math.round((100 - recoveryProgressPct) * 0.45));

  const resolvedCheckpointCount = scenario.checkpoints.filter(
    (c) =>
      c.triggerStepIndex < boundedStepIndex ||
      (c.triggerStepIndex === boundedStepIndex && Boolean(selectedChoices[c.id])),
  ).length;
  const responseDelayMinutes = isBaseline
    ? 0
    : decisionsAtStep.coordinationTimeMinutes > 0
      ? Math.round(decisionsAtStep.coordinationTimeMinutes / Math.max(1, resolvedCheckpointCount))
      : currentStep.disruptionMinutesAtStep > 0
        ? 18
        : 0;

  const continuityScore = clamp(
    Math.round(
      campusHealthPct * 0.52 +
        serviceAvailabilityPct * 0.30 +
        decisionsAtStep.continuityBonus * 0.65,
    ),
    0,
    100,
  );

  let pendingCheckpoint: SimulationDecisionCheckpoint | null = null;
  if (currentStep.checkpointId) {
    const ckpt = scenario.checkpoints.find(
      (c) => c.id === currentStep.checkpointId,
    );
    if (ckpt && !selectedChoices[ckpt.id]) {
      pendingCheckpoint = ckpt;
    }
  }

  const activeFlowEdges: Array<{ from: CampusNodeId; to: CampusNodeId }> = [];
  if (currentStep.flowSource && currentStep.flowTargets) {
    for (const target of currentStep.flowTargets) {
      activeFlowEdges.push({ from: currentStep.flowSource, to: target });
    }
  }

  const metrics: SimulationMetrics = {
    campusHealthPct,
    serviceAvailabilityPct,
    affectedFictionalUsers,
    estimatedRecoveryMinutes,
    responseDelayMinutes,
    disruptionDurationMinutes,
    recoveryProgressPct,
    continuityScore,
  };

  return {
    scenario,
    currentStepIndex: boundedStepIndex,
    currentStep,
    effectiveTitle: currentBranch?.title ?? currentStep.title,
    effectiveDescription: currentBranch?.description ?? currentStep.description,
    effectiveSeverity: currentBranch?.severity ?? currentStep.severity,
    pendingCheckpoint,
    activeDecisionTag: decisionsAtStep.branchTag,
    facilities,
    metrics,
    activeFlowEdges,
    isCompleted: boundedStepIndex >= maxStep && pendingCheckpoint === null,
  };
}

export function buildBaselineChoiceMap(
  scenario: DigitalTwinScenarioDefinition,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const ckpt of scenario.checkpoints) {
    map[ckpt.id] = ckpt.baselineDefaultOptionId;
  }
  return map;
}

export function buildRecommendedChoiceMap(
  scenario: DigitalTwinScenarioDefinition,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const ckpt of scenario.checkpoints) {
    map[ckpt.id] = ckpt.recommendedOptionId;
  }
  return map;
}

export function computeOutcomeComparison(
  scenarioKey: DigitalTwinScenarioKey,
  selectedChoices: Record<string, string> = {},
): OutcomeComparisonSummary {
  const scenario = getScenarioDefinition(scenarioKey);
  const lastStepIndex = Math.max(0, scenario.steps.length - 1);

  const baselineMap = buildBaselineChoiceMap(scenario);
  const recommendedMap = buildRecommendedChoiceMap(scenario);
  const hasAnyUserChoice = scenario.checkpoints.some((c) =>
    Boolean(selectedChoices[c.id]),
  );

  // Use user's chosen options wherever set; for unreached checkpoints, fall back cleanly to recommended
  // so before-vs-after comparisons remain informative at any point.
  const guidedMap: Record<string, string> = {
    ...recommendedMap,
    ...selectedChoices,
  };

  const series: TimelineComparisonPoint[] = [];
  let baselinePeakUsers = 0;
  let guidedPeakUsers = 0;

  for (let i = 0; i <= lastStepIndex; i += 1) {
    const baseFrame = evaluateSimulationFrame(scenarioKey, i, baselineMap);
    const guidedFrame = evaluateSimulationFrame(scenarioKey, i, guidedMap);

    baselinePeakUsers = Math.max(
      baselinePeakUsers,
      baseFrame.metrics.affectedFictionalUsers,
    );
    guidedPeakUsers = Math.max(
      guidedPeakUsers,
      guidedFrame.metrics.affectedFictionalUsers,
    );

    series.push({
      timeLabel: baseFrame.currentStep.timeLabel,
      stepIndex: i,
      baselineHealthPct: baseFrame.metrics.campusHealthPct,
      guidedHealthPct: guidedFrame.metrics.campusHealthPct,
      baselineAffectedUsers: baseFrame.metrics.affectedFictionalUsers,
      guidedAffectedUsers: guidedFrame.metrics.affectedFictionalUsers,
    });
  }

  const baselineFinalFrame = evaluateSimulationFrame(
    scenarioKey,
    lastStepIndex,
    baselineMap,
  );
  const guidedFinalFrame = evaluateSimulationFrame(
    scenarioKey,
    lastStepIndex,
    guidedMap,
  );

  const healthGainPct =
    guidedFinalFrame.metrics.campusHealthPct -
    baselineFinalFrame.metrics.campusHealthPct;
  const recoveryMinutesSaved =
    baselineFinalFrame.metrics.disruptionDurationMinutes -
    guidedFinalFrame.metrics.disruptionDurationMinutes;
  const affectedUsersReduced = baselinePeakUsers - guidedPeakUsers;
  const continuityGainPoints =
    guidedFinalFrame.metrics.continuityScore -
    baselineFinalFrame.metrics.continuityScore;

  const chosenLabels = scenario.checkpoints
    .map((ckpt) => {
      const id = guidedMap[ckpt.id];
      return ckpt.options.find((o) => o.id === id)?.label;
    })
    .filter((label): label is string => Boolean(label));

  const selectedStrategySummary =
    scenario.key === "normal_baseline"
      ? "Steady-state baseline inspection (no disruption triggered)."
      : hasAnyUserChoice
        ? `Your selected choices: ${chosenLabels.join(" + ")}`
        : `Projected recommended strategy: ${chosenLabels.join(" + ")}`;

  const formulaNotes = [
    "Campus Health (%) = weighted average across 9 synthetic facilities (Healthy=100, Restored=96, Recovering=76, Attention Required=62, Disrupted=28).",
    "Continuity Score (0–100) = clamp(round(0.52 × Campus Health + 0.30 × Service Availability + 0.65 × Mean Decision Continuity Bonus), 0, 100).",
    "Disruption Duration (min) = round(Scenario Step Elapsed Disruption × Mean Selected Decision Duration Factor [0.45–1.00]).",
    "Peak Affected Fictional Users = max across steps of round(Snapshot Affected Users × Strategy Impact Factor); snapshots never double-count cumulative steps.",
    "Notice: all impact coefficients and timing constants are illustrative educational assumptions for emergency tabletop comparison, not empirical network measurements.",
  ];

  return {
    baselineFinal: baselineFinalFrame.metrics,
    selectedFinal: guidedFinalFrame.metrics,
    healthGainPct,
    recoveryMinutesSaved,
    affectedUsersReduced,
    continuityGainPoints,
    series,
    selectedStrategySummary,
    formulaNotes,
  };
}
