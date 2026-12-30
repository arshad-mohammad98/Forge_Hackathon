import { apiFetch } from "../api";
import { cachedSessionRead } from "./session-cache";

export interface DashboardSummaryResponse {
  total_incidents: number;
  open_incidents: number;
  high_critical_open: number;
  resolved_last_7_days: number;
  avg_resolution_hours: number | null;
  by_status: Record<string, number>;
  by_severity: Record<string, number>;
  by_type: Record<string, number>;
  active_investigations?: number;
  high_priority_investigations?: number;
  pending_recommendations?: number;
}

export interface TimeseriesPoint {
  date: string;
  count: number;
}

export interface DashboardTimeseriesResponse {
  days: number;
  points: TimeseriesPoint[];
}

export interface DepartmentRiskItem {
  department_id: string;
  department_name: string;
  incident_count: number;
  open_count: number;
  risk_score: number;
}

export interface RecentActivityItem {
  id: string;
  source: "incident_event" | "audit_log";
  action: string;
  summary: string;
  actor_name: string | null;
  entity_type: string;
  entity_id: string;
  created_at: string;
}

export interface FacultyDepartmentSummaryResponse {
  department_id: string | null;
  department_name: string | null;
  total_incidents: number;
  open_incidents: number;
  resolved_incidents: number;
  by_status: Record<string, number>;
  by_severity: Record<string, number>;
}

export async function getAdminDashboardSummary(
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<DashboardSummaryResponse> {
  return cachedSessionRead(
    "dashboard:summary",
    () =>
      apiFetch<DashboardSummaryResponse>("/api/admin/dashboard/summary", {
        signal: options.signal,
      }),
    { ttlMs: 10_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function getAdminDashboardTimeseries(
  days = 30,
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<DashboardTimeseriesResponse> {
  return cachedSessionRead(
    `dashboard:timeseries:${days}`,
    () =>
      apiFetch<DashboardTimeseriesResponse>(
        `/api/admin/dashboard/timeseries?days=${days}`,
        { signal: options.signal },
      ),
    { ttlMs: 10_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function getAdminDepartmentRisk(
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<DepartmentRiskItem[]> {
  return cachedSessionRead(
    "dashboard:by-department",
    () =>
      apiFetch<DepartmentRiskItem[]>("/api/admin/dashboard/by-department", {
        signal: options.signal,
      }),
    { ttlMs: 10_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function getAdminRecentActivity(
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<RecentActivityItem[]> {
  return cachedSessionRead(
    "dashboard:recent-activity",
    () =>
      apiFetch<RecentActivityItem[]>(
        "/api/admin/dashboard/recent-activity",
        { signal: options.signal },
      ),
    { ttlMs: 10_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function getFacultyDepartmentSummary(
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<FacultyDepartmentSummaryResponse> {
  return cachedSessionRead(
    "dashboard:faculty-summary",
    () =>
      apiFetch<FacultyDepartmentSummaryResponse>(
        "/api/faculty/department-summary",
        { signal: options.signal },
      ),
    { ttlMs: 10_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}
