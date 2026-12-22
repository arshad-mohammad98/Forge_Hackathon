import { apiFetch } from "../api";
import type { ThreatGraphTimeRange } from "./threat-graph";
import type {
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  PaginatedResponse,
} from "./types";

export type InvestigationSourceType = "incident" | "campaign" | "incident_set";
export type InvestigationPriority = "low" | "medium" | "high" | "critical";
export type InvestigationReviewStatus =
  | "active"
  | "outdated"
  | "reviewed"
  | "archived";
export type EvidenceCategory =
  | "observed_fact"
  | "ml_classification"
  | "inferred_relationship"
  | "correlation_indicator";
export type RecommendationStatus =
  | "draft"
  | "pending"
  | "approved"
  | "rejected"
  | "revision_requested";
export type ApprovalDecisionAction = "approve" | "reject" | "request_revision";
export type ApprovalQueueTab =
  | "pending"
  | "approved"
  | "rejected"
  | "revision_requested"
  | "all";

export interface EvidenceEntryPublic {
  id: string;
  investigation_version: number;
  incident_id: string | null;
  incident_reference: string | null;
  category: EvidenceCategory;
  source_channel: string;
  indicator_code: string;
  label: string;
  summary: string;
  confidence: string | null;
  weight: number | null;
  sanitized_indicator: string | null;
  department_name: string | null;
  observed_at: string | null;
}

export interface RelatedIncidentSummaryItem {
  id: string;
  reference: string;
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  ai_risk_score: number | null;
  threat_score: number | null;
  ai_classification: string | null;
  category: string | null;
  department_name: string | null;
  created_at: string;
  relationship_summary: string;
}

export interface MlRiskScoreOverview {
  highest_risk_score: number | null;
  average_risk_score: number | null;
  highest_threat_score: number | null;
  dominant_classification: string;
  dominant_category: string;
  scored_incident_count: number;
  total_incident_count: number;
  per_incident_scores: Array<{
    incident_id: string;
    reference: string;
    risk_score: number | null;
    threat_score: number | null;
    classification: string | null;
    category: string | null;
    model_version: string | null;
  }>;
}

export interface RecommendationItem {
  id: string;
  reference: string;
  investigation_id: string;
  investigation_reference: string;
  investigation_title: string;
  investigation_version: number;
  catalog_key: string;
  title: string;
  explanation: string;
  supporting_evidence_refs: string[];
  suggested_priority: InvestigationPriority;
  expected_benefit: string;
  limitations: string;
  approval_status: RecommendationStatus;
  submitted_by_name: string | null;
  submitted_at: string | null;
  submission_note: string | null;
  decision_version: number;
  decided_by_name: string | null;
  decided_at: string | null;
  latest_decision_reason: string | null;
  is_execution_advisory: boolean;
  requires_new_review: boolean;
  created_at: string;
  updated_at: string;
}

export interface ApprovalDecisionItem {
  id: string;
  investigation_id: string;
  investigation_reference: string;
  investigation_version: number;
  recommendation_id: string;
  recommendation_reference: string;
  recommendation_title: string;
  reviewer_id: string | null;
  reviewer_name: string;
  action: ApprovalDecisionAction;
  previous_status: RecommendationStatus;
  new_status: RecommendationStatus;
  reason: string | null;
  decision_seq: number;
  created_at: string;
}

export interface InvestigationVersionSnapshot {
  version: number;
  generated_at: string;
  generated_by_name: string | null;
  title: string;
  priority: InvestigationPriority;
  priority_score: number;
  why_this_priority: string;
  threat_classification: string;
  analysis_method: string;
  model_version: string;
  executive_summary: string;
  potential_impact: string;
  ml_risk_scores: Record<string, unknown>;
  shared_indicators: string[];
  affected_departments: string[];
  false_positive_explanations: string[];
  uncertainty_limitations: string;
}

export interface ExternalAiEligibilityStatus {
  permitted: boolean;
  reason: string;
  active_mode: string;
}

export interface InvestigationListItem {
  id: string;
  reference: string;
  title: string;
  source_type: InvestigationSourceType;
  source_campaign_id: string | null;
  source_incident_count: number;
  version: number;
  priority: InvestigationPriority;
  priority_score: number;
  review_status: InvestigationReviewStatus;
  is_outdated: boolean;
  outdated_reason: string | null;
  threat_classification: string;
  analysis_method: string;
  pending_recommendation_count: number;
  draft_recommendation_count: number;
  approved_recommendation_count: number;
  affected_departments: string[];
  created_at: string;
  updated_at: string;
}

export interface InvestigationSummaryMetrics {
  active_investigations: number;
  high_priority_investigations: number;
  pending_recommendations: number;
  reviewed_investigations: number;
  draft_recommendations: number;
}

export interface PaginatedInvestigationsResponse
  extends PaginatedResponse<InvestigationListItem> {
  summary: InvestigationSummaryMetrics;
}

export interface InvestigationDetailResponse {
  id: string;
  institution_id: string;
  reference: string;
  title: string;
  source_type: InvestigationSourceType;
  source_campaign_id: string | null;
  source_incident_ids: string[];
  source_incident_references: string[];
  created_by_name: string | null;
  version: number;
  priority: InvestigationPriority;
  priority_score: number;
  why_this_priority: string;
  review_status: InvestigationReviewStatus;
  is_outdated: boolean;
  outdated_reason: string | null;
  outdated_at: string | null;
  threat_classification: string;
  executive_summary: string;
  ml_risk_scores: MlRiskScoreOverview;
  observed_facts: EvidenceEntryPublic[];
  ml_classifications: EvidenceEntryPublic[];
  inferred_relationships: EvidenceEntryPublic[];
  correlation_indicators: EvidenceEntryPublic[];
  shared_indicators: string[];
  related_incidents: RelatedIncidentSummaryItem[];
  affected_departments: string[];
  reporting_window_start: string | null;
  reporting_window_end: string | null;
  potential_impact: string;
  possible_false_positives: string[];
  uncertainty_limitations: string;
  analysis_method: string;
  model_version: string;
  external_ai_eligibility: ExternalAiEligibilityStatus;
  recommendations: RecommendationItem[];
  approval_history: ApprovalDecisionItem[];
  version_history: InvestigationVersionSnapshot[];
  advisory_notice: string;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}

export interface ApprovalQueueCounts {
  pending: number;
  approved: number;
  rejected: number;
  revision_requested: number;
  all: number;
}

export interface ApprovalQueueItem {
  id: string;
  reference: string;
  investigation_id: string;
  investigation_reference: string;
  investigation_title: string;
  investigation_version: number;
  current_investigation_version: number;
  investigation_priority: InvestigationPriority;
  investigation_outdated: boolean;
  requires_new_review: boolean;
  source_campaign_id: string | null;
  source_incident_ids: string[];
  source_incident_references: string[];
  affected_departments: string[];
  evidence_summary: string;
  catalog_key: string;
  title: string;
  explanation: string;
  supporting_evidence_refs: string[];
  suggested_priority: InvestigationPriority;
  expected_benefit: string;
  limitations: string;
  approval_status: RecommendationStatus;
  submitted_by_name: string | null;
  submitted_at: string | null;
  submission_note: string | null;
  decision_version: number;
  decided_by_name: string | null;
  decided_at: string | null;
  latest_decision_reason: string | null;
  review_history: ApprovalDecisionItem[];
  is_execution_advisory: boolean;
  created_at: string;
  updated_at: string;
}

export interface PaginatedApprovalsResponse
  extends PaginatedResponse<ApprovalQueueItem> {
  counts: ApprovalQueueCounts;
}

export interface ApprovalDetailResponse {
  item: ApprovalQueueItem;
  investigation_executive_summary: string;
  investigation_why_this_priority: string;
  investigation_analysis_method: string;
  observed_facts: EvidenceEntryPublic[];
  ml_classifications: EvidenceEntryPublic[];
  inferred_relationships: EvidenceEntryPublic[];
  advisory_notice: string;
}

export interface CreateInvestigationPayload {
  source_type: InvestigationSourceType;
  incident_id?: string;
  campaign_id?: string;
  incident_ids?: string[];
  time_range?: ThreatGraphTimeRange;
  allow_external_ai?: boolean;
}

export async function listInvestigations(
  params?: {
    priority?: InvestigationPriority;
    review_status?: InvestigationReviewStatus;
    source_type?: InvestigationSourceType;
    search?: string;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal,
): Promise<PaginatedInvestigationsResponse> {
  const sp = new URLSearchParams();
  if (params?.priority) sp.set("priority", params.priority);
  if (params?.review_status) sp.set("review_status", params.review_status);
  if (params?.source_type) sp.set("source_type", params.source_type);
  if (params?.search) sp.set("search", params.search);
  sp.set("limit", String(params?.limit ?? 20));
  sp.set("offset", String(params?.offset ?? 0));
  return apiFetch<PaginatedInvestigationsResponse>(
    `/api/admin/investigations?${sp.toString()}`,
    { signal },
  );
}

export async function getInvestigationDetail(
  investigationId: string,
  signal?: AbortSignal,
): Promise<InvestigationDetailResponse> {
  return apiFetch<InvestigationDetailResponse>(
    `/api/admin/investigations/${encodeURIComponent(investigationId)}`,
    { signal },
  );
}

export async function createInvestigation(
  payload: CreateInvestigationPayload,
): Promise<InvestigationDetailResponse> {
  return apiFetch<InvestigationDetailResponse>("/api/admin/investigations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function regenerateInvestigation(
  investigationId: string,
  payload?: { allow_external_ai?: boolean; time_range?: ThreatGraphTimeRange },
): Promise<InvestigationDetailResponse> {
  return apiFetch<InvestigationDetailResponse>(
    `/api/admin/investigations/${encodeURIComponent(investigationId)}/regenerate`,
    {
      method: "POST",
      body: JSON.stringify(payload ?? { allow_external_ai: false }),
    },
  );
}

export async function submitRecommendationsForApproval(
  investigationId: string,
  payload: { recommendation_ids: string[]; submission_note?: string },
): Promise<RecommendationItem[]> {
  return apiFetch<RecommendationItem[]>(
    `/api/admin/investigations/${encodeURIComponent(investigationId)}/recommendations/submit`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function listApprovals(
  params?: {
    status?: ApprovalQueueTab;
    priority?: InvestigationPriority;
    search?: string;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal,
): Promise<PaginatedApprovalsResponse> {
  const sp = new URLSearchParams();
  sp.set("status", params?.status ?? "pending");
  if (params?.priority) sp.set("priority", params.priority);
  if (params?.search) sp.set("search", params.search);
  sp.set("limit", String(params?.limit ?? 20));
  sp.set("offset", String(params?.offset ?? 0));
  return apiFetch<PaginatedApprovalsResponse>(
    `/api/admin/approvals?${sp.toString()}`,
    { signal },
  );
}

export async function getApprovalDetail(
  recommendationId: string,
  signal?: AbortSignal,
): Promise<ApprovalDetailResponse> {
  return apiFetch<ApprovalDetailResponse>(
    `/api/admin/approvals/${encodeURIComponent(recommendationId)}`,
    { signal },
  );
}

export async function approveRecommendation(
  recommendationId: string,
  payload: { confirm: boolean; reason?: string; expected_decision_version?: number },
): Promise<ApprovalDetailResponse> {
  return apiFetch<ApprovalDetailResponse>(
    `/api/admin/approvals/${encodeURIComponent(recommendationId)}/approve`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function rejectRecommendation(
  recommendationId: string,
  payload: { confirm: boolean; reason: string; expected_decision_version?: number },
): Promise<ApprovalDetailResponse> {
  return apiFetch<ApprovalDetailResponse>(
    `/api/admin/approvals/${encodeURIComponent(recommendationId)}/reject`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function requestRecommendationRevision(
  recommendationId: string,
  payload: { confirm: boolean; reason: string; expected_decision_version?: number },
): Promise<ApprovalDetailResponse> {
  return apiFetch<ApprovalDetailResponse>(
    `/api/admin/approvals/${encodeURIComponent(recommendationId)}/request-revision`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}
