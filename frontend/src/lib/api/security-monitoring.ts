import { apiFetch } from "../api";
import type { IncidentSeverity } from "./types";

export type MonitoringScenarioKey =
  | "normal"
  | "after_hours"
  | "auth_burst"
  | "traffic_spike";

export type MonitoringEventType =
  | "exposure"
  | "after_hours"
  | "auth_velocity"
  | "network_anomaly";

export type MonitoringEventStatus = "open" | "reviewed" | "dismissed";
export type ExposureStatus = "exposed" | "no_exposure";
export type ExposureReviewStatus = "unresolved" | "reviewed";

export interface ScenarioOption {
  key: MonitoringScenarioKey;
  label: string;
  short_description: string;
  expected_baseline_note: string;
  highlight_badge: string;
}

export interface MonitoringOverviewMetrics {
  simulated_event_count: number;
  total_scenario_events: number;
  exposure_findings_count: number;
  total_exposure_accounts: number;
  unresolved_exposures_count: number;
  anomaly_count: number;
  events_requiring_review: number;
  linked_incidents_count: number;
}

export interface MonitoringSeverityBucket {
  severity: IncidentSeverity;
  label: string;
  count: number;
  percentage: number;
}

export interface MonitoringDepartmentBreakdown {
  department_name: string;
  event_count: number;
  open_review_count: number;
  high_critical_count: number;
  observed_activity: number;
  expected_baseline: number;
  deviation_pct: number;
  z_score: number;
}

export interface SimulatedActivityPoint {
  slot_label: string;
  hour_index: number;
  expected_baseline: number;
  observed_value: number;
  z_score: number;
  is_anomalous: boolean;
  unit_label: string;
}

export interface AnomalyIndicatorItem {
  code: string;
  title: string;
  metric_name: string;
  expected_baseline: string;
  observed_value: string;
  z_score: number;
  severity: IncidentSeverity;
  explanation: string;
  recommended_steps: string[];
}

export interface NetworkAnomalyPanelData {
  scenario_key: MonitoringScenarioKey;
  scenario_title: string;
  telemetry_unit: string;
  baseline_mean: number;
  baseline_stddev: number;
  observed_peak: number;
  peak_z_score: number;
  overall_severity: IncidentSeverity;
  statistical_summary: string;
  classification_basis: string;
  detection_method: "statistical_z_score_and_synthetic_fixture";
  ml_claim: boolean;
  activity_series: SimulatedActivityPoint[];
  indicators: AnomalyIndicatorItem[];
  department_comparison: MonitoringDepartmentBreakdown[];
  recommended_review_steps: string[];
}

export interface MonitoringExposureItem {
  id: string;
  reference: string;
  scenario_key: MonitoringScenarioKey;
  account_label: string;
  fictional_email: string;
  department_name: string;
  exposure_status: ExposureStatus;
  simulated_exposure_date: string | null;
  exposure_category: string;
  severity: string;
  affected_data_categories: string[];
  explanation: string;
  recommended_actions: string[];
  review_status: ExposureReviewStatus;
  review_note: string | null;
  reviewed_at: string | null;
}

export interface MonitoringEventItem {
  id: string;
  reference: string;
  scenario_key: MonitoringScenarioKey;
  title: string;
  event_type: MonitoringEventType;
  severity: IncidentSeverity;
  department_name: string;
  department_id: string | null;
  explanation: string;
  statistical_basis: string;
  evidence: string[];
  recommended_action: string;
  observed_value: number | null;
  baseline_value: number | null;
  z_score: number | null;
  review_status: MonitoringEventStatus;
  review_note: string | null;
  dismiss_reason: string | null;
  reviewed_at: string | null;
  linked_incident_id: string | null;
  linked_incident_reference: string | null;
  linked_investigation_id: string | null;
  linked_investigation_reference: string | null;
  event_timestamp: string;
  created_at: string;
}

export interface MonitoringOverviewResponse {
  telemetry_banner: string;
  telemetry_disclaimer: string;
  is_demo_workspace: boolean;
  can_create_demo_incident: boolean;
  demo_restriction_notice: string | null;
  detection_method: "statistical_z_score_and_synthetic_fixture";
  ml_claim: boolean;
  active_scenario: MonitoringScenarioKey;
  last_updated_at: string;
  available_scenarios: ScenarioOption[];
  available_departments: string[];
  metrics: MonitoringOverviewMetrics;
  severity_distribution: MonitoringSeverityBucket[];
  department_breakdown: MonitoringDepartmentBreakdown[];
  network_anomalies: NetworkAnomalyPanelData;
  exposures: MonitoringExposureItem[];
  events: MonitoringEventItem[];
  total_matching_events: number;
  limit: number;
  offset: number;
}

export interface EventCreateIncidentResponse {
  message: string;
  event: MonitoringEventItem;
  incident_id: string;
  incident_reference: string;
}

export interface MonitoringFilterParams {
  scenario?: MonitoringScenarioKey;
  date_from?: string;
  date_to?: string;
  department?: string;
  event_type?: MonitoringEventType;
  severity?: IncidentSeverity;
  review_status?: MonitoringEventStatus;
  search?: string;
  limit?: number;
  offset?: number;
}

export const MONITORING_EVENT_TYPE_LABELS: Record<MonitoringEventType, string> = {
  exposure: "Exposure simulation",
  after_hours: "After-hours activity",
  auth_velocity: "Authentication velocity",
  network_anomaly: "Network anomaly",
};

export const MONITORING_STATUS_LABELS: Record<MonitoringEventStatus, string> = {
  open: "Needs review",
  reviewed: "Reviewed",
  dismissed: "Dismissed",
};

export async function getSecurityMonitoringOverview(
  params: MonitoringFilterParams = {},
  signal?: AbortSignal,
): Promise<MonitoringOverviewResponse> {
  const qs = new URLSearchParams();
  if (params.scenario) qs.set("scenario", params.scenario);
  if (params.date_from) qs.set("date_from", params.date_from);
  if (params.date_to) qs.set("date_to", params.date_to);
  if (params.department && params.department !== "all") {
    qs.set("department", params.department);
  }
  if (params.event_type) qs.set("event_type", params.event_type);
  if (params.severity) qs.set("severity", params.severity);
  if (params.review_status) qs.set("review_status", params.review_status);
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  const query = qs.toString();
  return apiFetch<MonitoringOverviewResponse>(
    `/api/admin/security-monitoring/overview${query ? `?${query}` : ""}`,
    { signal },
  );
}

export async function selectMonitoringScenario(
  scenario_key: MonitoringScenarioKey,
): Promise<MonitoringOverviewResponse> {
  return apiFetch<MonitoringOverviewResponse>(
    "/api/admin/security-monitoring/scenario",
    {
      method: "POST",
      body: JSON.stringify({ scenario_key }),
    },
  );
}

export async function resetMonitoringSimulation(): Promise<MonitoringOverviewResponse> {
  return apiFetch<MonitoringOverviewResponse>(
    "/api/admin/security-monitoring/reset",
    {
      method: "POST",
      body: JSON.stringify({ confirm: true }),
    },
  );
}

export async function reviewMonitoringExposure(
  exposureId: string,
  payload: {
    review_status: ExposureReviewStatus;
    review_note?: string;
  },
): Promise<MonitoringExposureItem> {
  return apiFetch<MonitoringExposureItem>(
    `/api/admin/security-monitoring/exposures/${encodeURIComponent(exposureId)}/review`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function reviewMonitoringEvent(
  eventId: string,
  payload: {
    action: "review" | "dismiss";
    note?: string;
    dismiss_reason?: string;
  },
): Promise<MonitoringEventItem> {
  return apiFetch<MonitoringEventItem>(
    `/api/admin/security-monitoring/events/${encodeURIComponent(eventId)}/review`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function createDemoIncidentFromEvent(
  eventId: string,
): Promise<EventCreateIncidentResponse> {
  return apiFetch<EventCreateIncidentResponse>(
    `/api/admin/security-monitoring/events/${encodeURIComponent(eventId)}/create-incident`,
    {
      method: "POST",
      body: JSON.stringify({ confirm: true }),
    },
  );
}
