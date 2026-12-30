import { apiFetch } from "@/lib/api";
import { cachedSessionRead } from "./session-cache";

export interface ForecastPoint {
  date: string;
  label: string;
  is_forecast: boolean;
  observed_count: number | null;
  predicted_count: number | null;
  lower_bound: number | null;
  upper_bound: number | null;
}

export interface CandidateModelEvaluation {
  model_key: string;
  model_label: string;
  mae: number;
  rmse: number;
  beats_baseline: boolean;
  selected: boolean;
  formula_summary: string;
  limitations: string;
}

export interface ForecastBacktestSummary {
  evaluation_method: string;
  holdout_origin_count: number;
  total_evaluated_points: number;
  naive_baseline_mae: number;
  naive_baseline_rmse: number;
  selected_model_key: string;
  selected_model_label: string;
  selected_model_mae: number;
  selected_model_rmse: number;
  mae_improvement_pct: number | null;
  selection_rationale: string;
  uncertainty_disclaimer: string;
  candidates: CandidateModelEvaluation[];
}

export interface DataSufficiencyCheck {
  status: "sufficient" | "insufficient";
  days_observed: number;
  days_required: number;
  incidents_observed: number;
  incidents_required: number;
  active_days_observed: number;
  active_days_required: number;
  explanation: string;
}

export interface CategoryForecastSlice {
  category: string;
  label: string;
  recent_count: number;
  previous_count: number;
  share_pct: number;
  change_delta: number;
  trend_direction: "increasing" | "steady" | "decreasing";
}

export interface DepartmentAttentionSummary {
  department_id: string;
  department_name: string;
  attention_score: number;
  attention_level: string;
  recent_reports: number;
  previous_reports: number;
  delta_label: string;
  unresolved_open: number;
  high_critical_open: number;
  population_basis: "population_adjusted" | "report_based";
  active_members_count: number | null;
  privacy_note: string;
  reporting_sufficiency: "sufficient" | "limited" | "none";
  contributing_factors: string[];
  limitations: string;
}

export interface AwarenessPriorityItem {
  module_slug: string;
  module_title: string;
  priority: "high" | "medium" | "routine";
  rationale: string;
  data_basis: string;
}

export interface PredictionOverviewResponse {
  generated_at: string;
  timezone: string;
  horizon_days: number;
  history_days: number;
  is_synthetic_demo_data: boolean;
  data_source_label: string;
  methodology_disclaimer: string;
  non_attack_prediction_notice: string;
  sufficiency: DataSufficiencyCheck;
  thirty_day_supported: boolean;
  thirty_day_note: string;
  today_partial_observed?: number;
  today_local_date?: string | null;
  next_7d_estimate: number | null;
  next_30d_estimate: number | null;
  recent_7d_observed: number;
  previous_7d_observed: number;
  plain_language_summary: string;
  series: ForecastPoint[];
  backtest: ForecastBacktestSummary | null;
  category_distribution: CategoryForecastSlice[];
  emerging_trends: string[];
  department_indicators: DepartmentAttentionSummary[];
  department_interpretation_note: string;
  awareness_priorities: AwarenessPriorityItem[];
}

export interface FacultyDepartmentPredictionsResponse {
  generated_at: string;
  institution_name: string;
  department_indicator: DepartmentAttentionSummary | null;
  privacy_note: string;
  awareness_priorities: AwarenessPriorityItem[];
  disclaimer: string;
}

export async function getAdminPredictionsOverview(
  params?: {
    horizonDays?: 7 | 30;
    historyDays?: 30 | 60 | 90 | 180;
  },
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<PredictionOverviewResponse> {
  const qs = new URLSearchParams();
  if (params?.horizonDays) qs.set("horizon_days", String(params.horizonDays));
  if (params?.historyDays) qs.set("history_days", String(params.historyDays));
  const query = qs.toString();
  return cachedSessionRead(
    `predictions:admin:${query || "default"}`,
    () =>
      apiFetch<PredictionOverviewResponse>(
        `/api/predictions/overview${query ? `?${query}` : ""}`,
        { signal: options.signal },
      ),
    { ttlMs: 15_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function getFacultyDepartmentPredictions(
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<FacultyDepartmentPredictionsResponse> {
  return cachedSessionRead(
    "predictions:faculty",
    () =>
      apiFetch<FacultyDepartmentPredictionsResponse>(
        "/api/faculty/department-predictions",
        { signal: options.signal },
      ),
    { ttlMs: 15_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}
