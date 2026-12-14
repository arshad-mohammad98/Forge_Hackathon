import { apiFetch } from "../api";
import type { AnomalyStatus, PaginatedResponse } from "./types";

export interface AnomalySignalItem {
  code: string;
  label: string;
  severity_weight: number;
  evidence: string;
}

export interface LoginAnomalyItem {
  id: string;
  institution_id: string;
  user_id: string | null;
  user_name: string | null;
  email_attempted: string;
  anomaly_score: number;
  signals: AnomalySignalItem[];
  status: AnomalyStatus;
  detected_at: string;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface ListLoginAnomaliesParams {
  status?: AnomalyStatus | "";
  min_score?: number | null;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

export interface LoginAnomalyReviewPayload {
  status: "reviewed" | "dismissed";
  note?: string | null;
}

export interface LoginAnomalyScanResponse {
  scanned_attempts: number;
  anomalies_created: number;
  critical_alerts_sent: number;
  used_isolation_forest: boolean;
  message: string;
}

export interface SignalCountItem {
  code: string;
  count: number;
}

export interface LoginAnomalySummaryResponse {
  days: number;
  total: number;
  high_risk_count: number;
  by_status: Record<string, number>;
  by_signal: SignalCountItem[];
}

export async function listLoginAnomalies(
  params: ListLoginAnomaliesParams = {},
): Promise<PaginatedResponse<LoginAnomalyItem>> {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (
    params.min_score !== undefined &&
    params.min_score !== null &&
    !Number.isNaN(params.min_score)
  ) {
    search.set("min_score", String(params.min_score));
  }
  if (params.date_from) search.set("date_from", params.date_from);
  if (params.date_to) search.set("date_to", params.date_to);
  search.set("limit", String(params.limit ?? 20));
  search.set("offset", String(params.offset ?? 0));

  return apiFetch<PaginatedResponse<LoginAnomalyItem>>(
    `/api/admin/security/login-anomalies?${search.toString()}`,
  );
}

export async function getLoginAnomalySummary(
  days = 30,
): Promise<LoginAnomalySummaryResponse> {
  return apiFetch<LoginAnomalySummaryResponse>(
    `/api/admin/security/login-anomalies/summary?days=${days}`,
  );
}

export async function runLoginAnomalyScan(
  lookbackDays = 30,
): Promise<LoginAnomalyScanResponse> {
  return apiFetch<LoginAnomalyScanResponse>(
    `/api/admin/security/login-anomalies/scan?lookback_days=${lookbackDays}`,
    { method: "POST" },
  );
}

export async function reviewLoginAnomaly(
  anomalyId: string,
  payload: LoginAnomalyReviewPayload,
): Promise<LoginAnomalyItem> {
  return apiFetch<LoginAnomalyItem>(
    `/api/admin/security/login-anomalies/${anomalyId}/review`,
    {
      method: "POST",
      body: JSON.stringify({
        status: payload.status,
        note: payload.note?.trim() || null,
      }),
    },
  );
}
