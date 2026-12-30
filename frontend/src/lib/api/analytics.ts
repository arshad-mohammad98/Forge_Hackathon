import { apiFetch, apiFetchBlob } from "../api";
import { cachedSessionRead } from "./session-cache";

export type DateRangePreset = "today" | "7d" | "30d" | "90d" | "custom";
export type TrendGranularity = "day" | "week" | "month";

export interface AnalyticsFilterQuery {
  date_range?: DateRangePreset;
  date_from?: string;
  date_to?: string;
  tz?: string;
  granularity?: TrendGranularity;
  department_id?: string;
  category?: string;
  severity?: string;
  status?: string;
  use_ai_summary?: boolean;
}

export interface AnalyticsFiltersMeta {
  date_range: DateRangePreset;
  date_from: string;
  date_to: string;
  previous_date_from: string;
  previous_date_to: string;
  timezone: string;
  granularity: TrendGranularity;
  department_id: string | null;
  department_name: string | null;
  category: string | null;
  severity: string | null;
  status: string | null;
  institution_name: string;
  is_demo: boolean;
}

export interface ComparisonMetric {
  key: string;
  label: string;
  metric_kind: "period" | "stock";
  value: number;
  previous_value: number | null;
  absolute_change: number | null;
  pct_change: number | null;
  comparison_status: "compared" | "no_previous_data" | "stock_snapshot";
  change_label: string;
  explanation: string;
  sparkline: number[];
  link_href: string;
}

export interface OverviewHeadlineStats {
  total_incidents_all_time: number;
  incidents_reported_period: number;
  incidents_reported_previous: number;
  open_incidents: number;
  high_critical_incidents_period: number;
  high_critical_open: number;
  resolved_in_period: number;
  active_investigations: number;
  pending_approvals: number;
  potential_campaigns: number;
  affected_departments_period: number;
}

export interface OverviewMetricsResponse {
  filters: AnalyticsFiltersMeta;
  metrics: ComparisonMetric[];
  headline_stats: OverviewHeadlineStats;
}

export interface TrendBucketPoint {
  bucket_key: string;
  label: string;
  start_date: string;
  end_date: string;
  reported: number;
  resolved: number;
  high_priority: number;
  previous_reported: number | null;
}

export interface TrendAnalysisResponse {
  filters: AnalyticsFiltersMeta;
  points: TrendBucketPoint[];
  totals: {
    reported: number;
    resolved: number;
    high_priority: number;
    previous_reported: number;
  };
  empty: boolean;
}

export interface AttentionFactor {
  code: string;
  label: string;
  points: number;
  max_points: number;
  detail: string;
}

export interface DepartmentAttentionItem {
  department_id: string;
  department_name: string;
  attention_score: number;
  attention_label:
    | "Low attention"
    | "Moderate attention"
    | "High attention"
    | "Priority review";
  report_count: number;
  open_count: number;
  open_high_critical_count: number;
  resolved_count: number;
  resolution_rate: number | null;
  previous_period_reports: number;
  trend_delta: number;
  trend_pct: number | null;
  trend_label: string;
  active_member_count: number | null;
  population_basis: "population_adjusted" | "report_based";
  population_note: string;
  contributing_factors: AttentionFactor[];
}

export interface ScoringWeightDoc {
  code: string;
  label: string;
  max_points: number;
  formula: string;
}

export interface DepartmentRiskResponse {
  filters: AnalyticsFiltersMeta;
  departments: DepartmentAttentionItem[];
  unassigned_incidents_count: number;
  scoring_methodology: string;
  scoring_weights: ScoringWeightDoc[];
  privacy_suppression_threshold: number;
  limitations: string;
}

export interface DistributionSlice {
  key: string;
  label: string;
  count: number;
  percentage: number;
  filter_param: string;
}

export interface DistributionAnalyticsResponse {
  filters: AnalyticsFiltersMeta;
  total_matching: number;
  by_type: DistributionSlice[];
  by_severity: DistributionSlice[];
  by_status: DistributionSlice[];
  by_analysis_category: DistributionSlice[];
  source_distribution_available: boolean;
  source_distribution_note: string;
}

export interface HeatmapCell {
  weekday: number;
  weekday_label: string;
  hour: number;
  hour_label: string;
  count: number;
  percentage: number;
}

export interface PeakActivityPeriod {
  weekday: number;
  weekday_label: string;
  hour: number;
  hour_label: string;
  count: number;
}

export interface HeatmapResponse {
  filters: AnalyticsFiltersMeta;
  timezone: string;
  total_reports: number;
  max_count: number;
  peak_period: PeakActivityPeriod | null;
  cells: HeatmapCell[];
  disclaimer: string;
}

export interface AgingBucket {
  key: string;
  label: string;
  count: number;
  percentage: number;
}

export interface ResponseTimesResponse {
  filters: AnalyticsFiltersMeta;
  median_time_to_first_review_hours: number | null;
  first_review_sample_size: number;
  median_time_to_investigation_hours: number | null;
  investigation_sample_size: number;
  median_time_to_resolution_hours: number | null;
  resolution_sample_size: number;
  resolution_rate_pct: number | null;
  resolved_count: number;
  total_period_count: number;
  unresolved_count: number;
  unresolved_median_age_hours: number | null;
  unresolved_oldest_age_hours: number | null;
  reopened_count: number;
  reopened_supported: boolean;
  outstanding_high_priority_count: number;
  skipped_invalid_timestamps: number;
  aging_buckets: AgingBucket[];
  definitions: Record<string, string>;
}

export interface CampaignIndicatorCount {
  indicator: string;
  kind: "domain" | "url_path" | "pattern";
  incident_count: number;
}

export interface CampaignHighlight {
  campaign_id: string;
  label: string;
  incident_count: number;
  departments_affected: string[];
  max_severity: string;
  confidence: string;
  status_summary: string;
}

export interface CampaignTrendPoint {
  date: string;
  linked_incidents: number;
}

export interface CampaignAnalyticsResponse {
  filters: AnalyticsFiltersMeta;
  graph_time_range: string;
  potential_campaigns_count: number;
  linked_incidents_count: number;
  top_shared_indicators: CampaignIndicatorCount[];
  affected_departments: string[];
  highest_priority_campaign: CampaignHighlight | null;
  campaigns: CampaignHighlight[];
  campaign_trend: CampaignTrendPoint[];
  truncated: boolean;
  truncated_reasons: string[];
  total_matching_incidents: number;
  candidate_cap: number;
  limitations: string;
}

export interface WorkflowFunnelStep {
  step: string;
  count: number;
  note: string;
}

export interface InvestigationAnalyticsResponse {
  filters: AnalyticsFiltersMeta;
  investigations_created_period: number;
  investigations_total: number;
  active_investigations: number;
  outdated_investigations: number;
  by_priority: Record<string, number>;
  recommendations_by_status: Record<string, number>;
  pending_recommendations: number;
  approved_recommendations: number;
  rejected_recommendations: number;
  revision_requested_recommendations: number;
  median_review_time_hours: number | null;
  review_sample_size: number;
  workflow_funnel: WorkflowFunnelStep[];
  advisory_disclaimer: string;
}

export interface ExecutiveSummaryBlock {
  text: string;
  summary_source: "deterministic_template" | "gemini_sanitized_aggregates";
  highlights: string[];
  attention_areas: string[];
  limitations: string[];
  gemini_eligibility_reason: string;
}

export interface SecurityActivityItem {
  id: string;
  source: "incident_event" | "audit_log";
  category: string;
  label: string;
  summary: string;
  reference: string | null;
  entity_type: string;
  entity_id: string;
  target_href: string | null;
  created_at: string;
}

export interface AnalyticsBundleResponse {
  filters: AnalyticsFiltersMeta;
  overview: OverviewMetricsResponse;
  trends: TrendAnalysisResponse;
  departments: DepartmentRiskResponse;
  distribution: DistributionAnalyticsResponse;
  heatmap: HeatmapResponse;
  response_times: ResponseTimesResponse;
  campaigns: CampaignAnalyticsResponse;
  investigations: InvestigationAnalyticsResponse;
  executive_summary: ExecutiveSummaryBlock;
  recent_activity: SecurityActivityItem[];
  generated_at: string;
  data_mode_label: string;
}

export const DEFAULT_REPORTING_TIMEZONE = "Asia/Kolkata";

export function buildAnalyticsQueryString(query: AnalyticsFilterQuery): string {
  const params = new URLSearchParams();
  if (query.date_range) params.set("date_range", query.date_range);
  if (query.date_range === "custom") {
    if (query.date_from) params.set("date_from", query.date_from);
    if (query.date_to) params.set("date_to", query.date_to);
  }
  if (query.tz && query.tz !== DEFAULT_REPORTING_TIMEZONE) {
    params.set("tz", query.tz);
  } else if (query.tz) {
    params.set("tz", query.tz);
  }
  if (query.granularity) params.set("granularity", query.granularity);
  if (query.department_id && query.department_id !== "all") {
    params.set("department_id", query.department_id);
  }
  if (query.category && query.category !== "all") {
    params.set("category", query.category);
  }
  if (query.severity && query.severity !== "all") {
    params.set("severity", query.severity);
  }
  if (query.status && query.status !== "all") {
    params.set("status", query.status);
  }
  if (query.use_ai_summary) {
    params.set("use_ai_summary", "true");
  }
  return params.toString();
}

export function buildAnalyticsUiQueryString(query: AnalyticsFilterQuery): string {
  const params = new URLSearchParams();
  if (query.date_range && query.date_range !== "30d") {
    params.set("date_range", query.date_range);
  }
  if (query.date_range === "custom") {
    if (query.date_from) params.set("date_from", query.date_from);
    if (query.date_to) params.set("date_to", query.date_to);
  }
  if (query.tz && query.tz !== DEFAULT_REPORTING_TIMEZONE) {
    params.set("tz", query.tz);
  }
  if (query.granularity) params.set("granularity", query.granularity);
  if (query.department_id && query.department_id !== "all") {
    params.set("department_id", query.department_id);
  }
  if (query.category && query.category !== "all") {
    params.set("category", query.category);
  }
  if (query.severity && query.severity !== "all") {
    params.set("severity", query.severity);
  }
  if (query.status && query.status !== "all") {
    params.set("status", query.status);
  }
  return params.toString();
}

export function parseAnalyticsFilterQuery(
  searchParams: Pick<URLSearchParams, "get">,
): AnalyticsFilterQuery {
  const rawRange = searchParams.get("date_range");
  const date_range: DateRangePreset =
    rawRange === "today" ||
    rawRange === "7d" ||
    rawRange === "30d" ||
    rawRange === "90d" ||
    rawRange === "custom"
      ? rawRange
      : "30d";
  const rawGran = searchParams.get("granularity");
  const granularity: TrendGranularity | undefined =
    rawGran === "day" || rawGran === "week" || rawGran === "month"
      ? rawGran
      : undefined;

  return {
    date_range,
    date_from: searchParams.get("date_from") || undefined,
    date_to: searchParams.get("date_to") || undefined,
    tz: searchParams.get("tz") || DEFAULT_REPORTING_TIMEZONE,
    granularity,
    department_id: searchParams.get("department_id") || undefined,
    category: searchParams.get("category") || undefined,
    severity: searchParams.get("severity") || undefined,
    status: searchParams.get("status") || undefined,
  };
}

export function buildIncidentDrilldownHref(
  meta: Pick<
    AnalyticsFiltersMeta,
    "date_from" | "date_to" | "timezone" | "department_id" | "category" | "severity" | "status"
  >,
  overrides: Record<string, string | number | undefined> = {},
): string {
  const params = new URLSearchParams();
  const baseDateFrom =
    overrides.date_from !== undefined
      ? String(overrides.date_from)
      : `${meta.date_from}T00:00:00`;
  const baseDateTo =
    overrides.date_to !== undefined
      ? String(overrides.date_to)
      : `${meta.date_to}T23:59:59`;
  if (baseDateFrom) params.set("date_from", baseDateFrom);
  if (baseDateTo) params.set("date_to", baseDateTo);
  params.set("tz", meta.timezone || DEFAULT_REPORTING_TIMEZONE);

  if (meta.department_id) params.set("department_id", meta.department_id);
  if (meta.category) params.set("type", meta.category);
  if (meta.severity) params.set("severity", meta.severity);
  if (meta.status) params.set("status", meta.status);

  for (const [k, v] of Object.entries(overrides)) {
    if (k === "date_from" || k === "date_to") continue;
    if (v === undefined || v === "") {
      params.delete(k);
    } else {
      params.set(k, String(v));
    }
  }
  return `/app/incidents?${params.toString()}`;
}

export function formatDurationCompact(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || Number.isNaN(hours)) {
    return "N/A";
  }
  if (hours < 1 / 60) return "<1m";
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  const days = Math.floor(hours / 24);
  const remH = Math.round(hours % 24);
  return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
}

export async function getAnalyticsBundle(
  query: AnalyticsFilterQuery = {},
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<AnalyticsBundleResponse> {
  const qs = buildAnalyticsQueryString(query);
  const path = qs
    ? `/api/admin/analytics/bundle?${qs}`
    : "/api/admin/analytics/bundle";
  return cachedSessionRead(
    `analytics:bundle:${qs || "default"}`,
    () => apiFetch<AnalyticsBundleResponse>(path, { signal: options.signal }),
    { ttlMs: 15_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function downloadAnalyticsExport(
  format: "pdf" | "csv",
  query: AnalyticsFilterQuery = {},
): Promise<Blob> {
  const qs = buildAnalyticsQueryString({ ...query, use_ai_summary: undefined });
  const prefix = qs ? `${qs}&format=${format}` : `format=${format}`;
  return apiFetchBlob(`/api/admin/analytics/export?${prefix}`);
}
