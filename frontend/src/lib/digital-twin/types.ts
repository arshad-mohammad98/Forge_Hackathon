import type { DigitalTwinScenarioKey } from "@/lib/api/digital-twin";
import type { MonitoringScenarioKey } from "@/lib/api/security-monitoring";
import type { IncidentSeverity } from "@/lib/api/types";

export type CampusNodeId =
  | "academic_block"
  | "admin_building"
  | "central_library"
  | "computer_lab"
  | "student_hostel"
  | "exam_centre"
  | "research_building"
  | "it_services_centre"
  | "campus_wifi";

export type FacilityHealthState =
  | "healthy"
  | "attention_required"
  | "disrupted"
  | "recovering"
  | "restored";

export type DecisionBranchTag = "proactive" | "balanced" | "delayed";

export interface CampusFacilityDefinition {
  id: CampusNodeId;
  name: string;
  shortCode: string;
  zone: string;
  fictionalUsersCount: number;
  baseWeight: number;
  criticalServices: string[];
  dependencyIds: CampusNodeId[];
  defaultOperationalNote: string;
  roleSummary: string;
  /** Isometric map anchor coordinates in the 960x580 viewBox. */
  isoX: number;
  isoY: number;
  footprintType: "hall" | "tower" | "library" | "lab" | "hostel" | "exam" | "research" | "hub" | "relay";
}

export interface FacilityStepPatch {
  state: FacilityHealthState;
  statusSummary: string;
  operationalImpact: string;
  recommendedAction: string;
  affectedServices?: string[];
  loadPct?: number;
}

export interface ConditionalBranchContent {
  title: string;
  description: string;
  severity: IncidentSeverity;
  affectedUsersMultiplier: number;
  durationMultiplier: number;
  availabilityRecoveryBoostPct: number;
  facilityPatches: Partial<Record<CampusNodeId, FacilityStepPatch>>;
}

export interface SimulationDecisionOption {
  id: string;
  label: string;
  branchTag: DecisionBranchTag;
  rationale: string;
  resourceCost: string;
  serviceTradeoff: string;
  coordinationTimeMinutes: number;
  durationFactor: number;
  usersImpactFactor: number;
  recoveryBoostPct: number;
  continuityBonus: number;
}

export interface SimulationDecisionCheckpoint {
  id: string;
  triggerStepIndex: number;
  title: string;
  question: string;
  contextNote: string;
  baselineDefaultOptionId: string;
  recommendedOptionId: string;
  options: SimulationDecisionOption[];
}

export interface SimulationTimelineStep {
  index: number;
  elapsedMinutes: number;
  timeLabel: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  flowSource?: CampusNodeId;
  flowTargets?: CampusNodeId[];
  affectedUsersCount: number;
  disruptionMinutesAtStep: number;
  availabilityPenaltyPct: number;
  baseFacilityPatches: Partial<Record<CampusNodeId, FacilityStepPatch>>;
  checkpointId?: string;
  branchOverrides?: Partial<Record<DecisionBranchTag, ConditionalBranchContent>>;
}

export interface DigitalTwinScenarioDefinition {
  key: DigitalTwinScenarioKey;
  title: string;
  category: string;
  severity: IncidentSeverity;
  learningObjective: string;
  summary: string;
  linkedM7Scenario: MonitoringScenarioKey;
  fictionalActorsLabel: string;
  primaryTriggerNode: CampusNodeId;
  checkpoints: SimulationDecisionCheckpoint[];
  steps: SimulationTimelineStep[];
}

export interface FacilityRuntimeState {
  definition: CampusFacilityDefinition;
  healthState: FacilityHealthState;
  loadPct: number;
  statusSummary: string;
  operationalImpact: string;
  recommendedAction: string;
  affectedServices: string[];
}

export interface SimulationMetrics {
  campusHealthPct: number;
  serviceAvailabilityPct: number;
  affectedFictionalUsers: number;
  elapsedSimulationMinutes: number;
  disruptionDurationMinutes: number;
  projectedTotalDurationMinutes: number;
  estimatedRecoveryMinutes: number;
  responseDelayMinutes: number;
  recoveryProgressPct: number;
  continuityScore: number;
  decisionBonusPoints: number;
  decisionBonusMax: number;
  isNeutralBaseline: boolean;
}

export interface TimelineComparisonPoint {
  timeLabel: string;
  elapsedMinutes: number;
  stepIndex: number;
  baselineHealthPct: number;
  guidedHealthPct: number;
  baselineAffectedUsers: number;
  guidedAffectedUsers: number;
}

export interface EvaluatedSimulationFrame {
  scenario: DigitalTwinScenarioDefinition;
  currentStepIndex: number;
  currentStep: SimulationTimelineStep;
  effectiveTitle: string;
  effectiveDescription: string;
  effectiveSeverity: IncidentSeverity;
  pendingCheckpoint: SimulationDecisionCheckpoint | null;
  activeDecisionTag: DecisionBranchTag;
  facilities: Record<CampusNodeId, FacilityRuntimeState>;
  metrics: SimulationMetrics;
  activeFlowEdges: Array<{ from: CampusNodeId; to: CampusNodeId }>;
  isCompleted: boolean;
}

export interface OutcomeComparisonSummary {
  baselineFinal: SimulationMetrics;
  selectedFinal: SimulationMetrics;
  healthGainPercentagePoints: number;
  healthRelativeLiftPct: number | null;
  availabilityGainPercentagePoints: number;
  recoveryMinutesSaved: number;
  affectedUsersReduced: number;
  continuityGainPoints: number;
  series: TimelineComparisonPoint[];
  selectedStrategySummary: string;
  hasUserChoices: boolean;
  formulaNotes: string[];
}
