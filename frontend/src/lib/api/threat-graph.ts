import { apiFetch } from "../api";
import type {
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
} from "./types";

export type ThreatGraphTimeRange = "24h" | "7d" | "30d" | "90d";
export type CorrelationConfidence = "high" | "medium" | "low";
export type ThreatGraphConfidenceFilter = "all" | "medium" | "high";
export type GraphNodeType =
  | "incident"
  | "domain"
  | "message_pattern"
  | "department"
  | "potential_campaign";
export type GraphEdgeType =
  | "shares_url"
  | "shares_domain"
  | "similar_message"
  | "belongs_to_department"
  | "associated_with_campaign";

export interface ThreatGraphFilters {
  time_range: ThreatGraphTimeRange;
  department_id: string | null;
  severity: IncidentSeverity | null;
  status: IncidentStatus | null;
  min_confidence: ThreatGraphConfidenceFilter;
  search: string | null;
}

export interface EvidenceItem {
  code:
    | "IDENTICAL_URL"
    | "SAME_HOST"
    | "HIGH_MESSAGE_SIMILARITY"
    | "TEMPORAL_PROXIMITY"
    | "STRUCTURAL_MEMBERSHIP";
  strength: "strong" | "supporting" | "contextual" | "structural";
  weight: number;
  explanation: string;
  related_incident_id: string | null;
  related_incident_reference: string | null;
  indicator_value: string | null;
}

export interface RelatedIncidentBrief {
  incident_id: string;
  reference: string;
  type: IncidentType;
  category: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  ai_risk_score: number | null;
  department_name: string | null;
  created_at: string;
  confidence: CorrelationConfidence;
  relationship_score: number;
  shared_indicators: string[];
  explanation: string;
  evidence: EvidenceItem[];
}

export interface IncidentNodeDetail {
  id: string;
  reference: string;
  type: IncidentType;
  category: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  ai_risk_score: number | null;
  threat_score: number | null;
  ai_classification: string | null;
  department_id: string | null;
  department_name: string | null;
  created_at: string;
  sanitized_domains: string[];
  sanitized_urls: string[];
  pattern_terms: string[];
  related_incident_references: string[];
  related_incidents: RelatedIncidentBrief[];
  associated_campaign_ids: string[];
  associated_campaign_titles: string[];
  evidence: EvidenceItem[];
}

export interface DomainIncidentRef {
  id: string;
  reference: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  ai_risk_score: number | null;
  department_name: string | null;
  created_at: string;
  sanitized_url: string | null;
}

export interface DomainNodeDetail {
  hostname: string;
  incident_count: number;
  highest_risk_score: number | null;
  department_names: string[];
  earliest_report_at: string | null;
  latest_report_at: string | null;
  sanitized_urls: string[];
  related_incidents: DomainIncidentRef[];
}

export interface MessagePatternNodeDetail {
  pattern_id: string;
  label: string;
  key_terms: string[];
  incident_count: number;
  department_names: string[];
  earliest_report_at: string | null;
  latest_report_at: string | null;
  explanation: string;
  related_incidents: DomainIncidentRef[];
}

export interface DepartmentNodeDetail {
  id: string;
  name: string;
  incident_count: number;
  highest_severity: IncidentSeverity | null;
  highest_risk_score: number | null;
  campaign_count: number;
  related_incidents: DomainIncidentRef[];
}

export interface CampaignDetail {
  id: string;
  badge_label: "Potential campaign";
  title: string;
  category_summary: string;
  evidence_summary: string;
  uncertainty_explanation: string;
  investigation_priority: "high" | "medium" | "low";
  incident_count: number;
  department_count: number;
  affected_departments: string[];
  highest_risk_score: number | null;
  earliest_report_at: string;
  latest_report_at: string;
  shared_indicators: string[];
  relationship_evidence: EvidenceItem[];
  related_incidents: DomainIncidentRef[];
}

export interface ThreatGraphNode {
  id: string;
  type: GraphNodeType;
  label: string;
  subtitle: string | null;
  importance: number;
  incident: IncidentNodeDetail | null;
  domain: DomainNodeDetail | null;
  message_pattern: MessagePatternNodeDetail | null;
  department: DepartmentNodeDetail | null;
  campaign: CampaignDetail | null;
}

export interface ThreatGraphEdge {
  id: string;
  source: string;
  target: string;
  type: GraphEdgeType;
  label: string;
  confidence: CorrelationConfidence;
  score: number;
  explanation: string;
  evidence: EvidenceItem[];
}

export interface ThreatGraphSummary {
  related_incidents: number;
  shared_indicators: number;
  potential_campaigns: number;
  affected_departments: number;
  total_matching_incidents: number;
  isolated_incidents: number;
  candidate_limit: number;
  node_limit: number;
  edge_limit: number;
  truncated_reasons: string[];
  disclaimer: string;
}

export interface ThreatGraphResponse {
  nodes: ThreatGraphNode[];
  edges: ThreatGraphEdge[];
  campaigns: CampaignDetail[];
  isolated_incidents: IncidentNodeDetail[];
  summary: ThreatGraphSummary;
  filters: ThreatGraphFilters;
  generated_at: string;
  truncated: boolean;
  total_matching_incidents: number;
}

export interface ThreatGraphSummaryResponse {
  summary: ThreatGraphSummary;
  top_campaigns: CampaignDetail[];
  filters: ThreatGraphFilters;
  generated_at: string;
}

export interface IncidentCorrelationResponse {
  incident: IncidentNodeDetail;
  direct_relationships: RelatedIncidentBrief[];
  shared_domains: DomainNodeDetail[];
  shared_patterns: MessagePatternNodeDetail[];
  associated_campaigns: CampaignDetail[];
  limitations: string;
  generated_at: string;
}

export interface CampaignCorrelationResponse {
  campaign: CampaignDetail;
  pairwise_links: RelatedIncidentBrief[];
  limitations: string;
  generated_at: string;
}

export interface ThreatGraphQueryParams {
  time_range?: ThreatGraphTimeRange;
  department_id?: string;
  severity?: IncidentSeverity;
  status?: IncidentStatus;
  min_confidence?: ThreatGraphConfidenceFilter;
  search?: string;
}

function buildThreatGraphQueryString(params: ThreatGraphQueryParams = {}): string {
  const qs = new URLSearchParams();
  if (params.time_range) qs.set("time_range", params.time_range);
  if (params.department_id) qs.set("department_id", params.department_id);
  if (params.severity) qs.set("severity", params.severity);
  if (params.status) qs.set("status", params.status);
  if (params.min_confidence) qs.set("min_confidence", params.min_confidence);
  if (params.search && params.search.trim()) {
    qs.set("search", params.search.trim());
  }
  const suffix = qs.toString();
  return suffix ? `?${suffix}` : "";
}

export async function getThreatGraph(
  params: ThreatGraphQueryParams = {},
  signal?: AbortSignal,
): Promise<ThreatGraphResponse> {
  return apiFetch<ThreatGraphResponse>(
    `/api/admin/threat-graph${buildThreatGraphQueryString(params)}`,
    { signal },
  );
}

export async function getThreatGraphSummary(
  params: ThreatGraphQueryParams = {},
  signal?: AbortSignal,
): Promise<ThreatGraphSummaryResponse> {
  return apiFetch<ThreatGraphSummaryResponse>(
    `/api/admin/threat-graph/summary${buildThreatGraphQueryString(params)}`,
    { signal },
  );
}

export async function getIncidentCorrelation(
  incidentId: string,
  timeRange: ThreatGraphTimeRange = "90d",
): Promise<IncidentCorrelationResponse> {
  return apiFetch<IncidentCorrelationResponse>(
    `/api/admin/threat-graph/incidents/${encodeURIComponent(incidentId)}?time_range=${timeRange}`,
  );
}

export async function getCampaignCorrelation(
  campaignId: string,
  timeRange: ThreatGraphTimeRange = "30d",
): Promise<CampaignCorrelationResponse> {
  return apiFetch<CampaignCorrelationResponse>(
    `/api/admin/threat-graph/campaigns/${encodeURIComponent(campaignId)}?time_range=${timeRange}`,
  );
}
