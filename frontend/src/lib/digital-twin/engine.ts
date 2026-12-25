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

  const isBaseline = scenario.key === "normal_baseline";
  const lastStepElapsed =
    scenario.steps[maxStep]?.elapsedMinutes ?? currentStep.elapsedMinutes;

  const durationMultiplier =
    currentBranch?.durationMultiplier ?? decisionsAtStep.durationFactor;

  // Keep active disruption clock strictly bounded within scenario simulation clock T+N
  const disruptionDurationMinutes =
    isBaseline || boundedStepIndex === 0
      ? 0
      : clamp(
          Math.round(currentStep.elapsedMinutes * durationMultiplier),
          0,
          currentStep.elapsedMinutes,
        );

  const projectedTotalDurationMinutes = isBaseline
    ? 0
    : Math.max(
        disruptionDurationMinutes,
        Math.round(lastStepElapsed * durationMultiplier),
      );

  const progressFraction = maxStep > 0 ? boundedStepIndex / maxStep : 1;
  const recoveryProgressPct = isBaseline
    ? 100
    : boundedStepIndex === 0
      ? 0
      : clamp(
          Math.round(
            progressFraction * 72 +
              (boundedStepIndex >= 2 ? decisionsAtStep.recoveryBoostPct : 0),
          ),
          0,
          100,
        );

  const estimatedRecoveryMinutes =
    isBaseline || boundedStepIndex >= maxStep
      ? 0
      : boundedStepIndex === 0
        ? projectedTotalDurationMinutes
        : Math.max(0, projectedTotalDurationMinutes - disruptionDurationMinutes);

  const resolvedCheckpointCount = scenario.checkpoints.filter(
    (c) =>
      c.triggerStepIndex < boundedStepIndex ||
      (c.triggerStepIndex === boundedStepIndex && Boolean(selectedChoices[c.id])),
  ).length;
  const responseDelayMinutes = isBaseline
    ? 0
    : decisionsAtStep.coordinationTimeMinutes > 0
      ? Math.round(
          decisionsAtStep.coordinationTimeMinutes /
            Math.max(1, resolvedCheckpointCount),
        )
      : boundedStepIndex > 0
        ? 18
        : 0;

  // Continuity score (0-100):
  // Neutral pre-incident steady state (T+00 / normal_baseline) holds full 18 readiness pts (100/100).
  // Once disruption begins, 18 pts depend dynamically on human response coordination & fallback choices (0-18).
  const isNeutralBaseline =
    isBaseline ||
    (boundedStepIndex === 0 &&
      currentStep.affectedUsersCount === 0 &&
      currentStep.availabilityPenaltyPct === 0);
  const decisionBonusMax = 18;
  const decisionBonusPoints = isNeutralBaseline
    ? decisionBonusMax
    : resolvedCheckpointCount === 0
      ? 0
      : clamp(Math.round((decisionsAtStep.continuityBonus / 24) * decisionBonusMax), 0, decisionBonusMax);

  const continuityScore = clamp(
    Math.round(
      campusHealthPct * 0.50 +
        serviceAvailabilityPct * 0.32 +
        decisionBonusPoints,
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
    elapsedSimulationMinutes: currentStep.elapsedMinutes,
    disruptionDurationMinutes,
    projectedTotalDurationMinutes,
    estimatedRecoveryMinutes,
    responseDelayMinutes,
    recoveryProgressPct,
    continuityScore,
    decisionBonusPoints,
    decisionBonusMax,
    isNeutralBaseline,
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
      elapsedMinutes: baseFrame.currentStep.elapsedMinutes,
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

  const healthGainPercentagePoints =
    guidedFinalFrame.metrics.campusHealthPct -
    baselineFinalFrame.metrics.campusHealthPct;
  const healthRelativeLiftPct =
    baselineFinalFrame.metrics.campusHealthPct > 0
      ? Math.round(
          (healthGainPercentagePoints /
            baselineFinalFrame.metrics.campusHealthPct) *
            100,
        )
      : null;
  const availabilityGainPercentagePoints =
    guidedFinalFrame.metrics.serviceAvailabilityPct -
    baselineFinalFrame.metrics.serviceAvailabilityPct;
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
    "Continuity Score (0–100) = clamp(round(0.50 × Campus Health + 0.32 × Service Availability + Decision Bonus [0–18 pts]), 0, 100).",
    "Decision Continuity Bonus (0–18 pts): neutral steady-state holds 18/18 pts prior to onset; drops to 0 under unmitigated disruption; recovers proportionally (0–18 pts) from option continuityBonus weights [0–24].",
    "Active Disruption Duration (min) = clamp(round(Simulation Clock T+min × Mean Selected Duration Factor [0.45–1.00]), 0, T+min), so active disruption never exceeds scenario elapsed clock.",
    "Comparison Deltas use percentage points (pp = selected% − baseline%); relative uplift (%) is reported separately only where baseline > 0.",
    "Notice: all impact coefficients, fictional populations, and coordination timing constants are illustrative educational assumptions for emergency tabletop comparison, not live empirical measurements.",
  ];

  return {
    baselineFinal: baselineFinalFrame.metrics,
    selectedFinal: guidedFinalFrame.metrics,
    healthGainPercentagePoints,
    healthRelativeLiftPct,
    availabilityGainPercentagePoints,
    recoveryMinutesSaved,
    affectedUsersReduced,
    continuityGainPoints,
    series,
    selectedStrategySummary,
    hasUserChoices: hasAnyUserChoice,
    formulaNotes,
  };
}
