import { apiFetch } from "../api";
import type { MonitoringScenarioKey } from "./security-monitoring";
import type { IncidentSeverity } from "./types";

export type DigitalTwinScenarioKey =
  | "normal_baseline"
  | "phishing_awareness"
  | "portal_unavailability"
  | "unusual_auth_activity"
  | "exam_disruption"
  | "comms_interruption";

export type DigitalTwinAuditEventType =
  | "simulation_started"
  | "decision_recorded"
  | "simulation_completed"
  | "scenario_replayed";

export interface DigitalTwinScenarioPreset {
  key: DigitalTwinScenarioKey;
  title: string;
  category: string;
  severity: IncidentSeverity;
  summary: string;
  linked_m7_scenario: MonitoringScenarioKey;
  duration_seconds_estimate: number;
  safety_note: string;
}

export interface DigitalTwinCrossLinkIncident {
  id: string;
  reference: string;
  type: string;
  severity: string;
  status: string;
  preview: string;
}

export interface DigitalTwinCrossLinkInvestigation {
  id: string;
  reference: string;
  title: string;
  priority: string;
  review_status: string;
}

export interface DigitalTwinContextResponse {
  environment_label: "Campus Digital Twin — Simulated Environment";
  simulated_environment: boolean;
  synthetic_scope_note: string;
  institution_id: string;
  institution_name: string;
  is_demo: boolean;
  recommended_scenario: DigitalTwinScenarioKey;
  active_m7_scenario: MonitoringScenarioKey | null;
  available_scenarios: DigitalTwinScenarioPreset[];
  incident_count: number;
  investigation_count: number;
  m7_open_events_count: number;
  linked_demo_incidents: DigitalTwinCrossLinkIncident[];
  linked_demo_investigations: DigitalTwinCrossLinkInvestigation[];
}

export interface DigitalTwinAuditRequest {
  event_type: DigitalTwinAuditEventType;
  scenario_key: DigitalTwinScenarioKey;
  decision_id?: string | null;
  decision_label?: string | null;
  recovery_score?: number | null;
}

export interface DigitalTwinAuditResponse {
  recorded: boolean;
  action: string;
  scenario_key: DigitalTwinScenarioKey;
}

export async function getDigitalTwinContext(
  m7Scenario?: MonitoringScenarioKey | null,
  signal?: AbortSignal,
): Promise<DigitalTwinContextResponse> {
  const qs = m7Scenario ? `?m7_scenario=${encodeURIComponent(m7Scenario)}` : "";
  return apiFetch<DigitalTwinContextResponse>(`/api/admin/digital-twin/context${qs}`, {
    signal,
  });
}

export async function recordDigitalTwinAuditEvent(
  payload: DigitalTwinAuditRequest,
): Promise<DigitalTwinAuditResponse> {
  return apiFetch<DigitalTwinAuditResponse>("/api/admin/digital-twin/audit-event", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
