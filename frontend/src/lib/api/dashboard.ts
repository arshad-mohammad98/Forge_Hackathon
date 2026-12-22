import { apiFetch } from "../api";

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

export async function getAdminDashboardSummary(): Promise<DashboardSummaryResponse> {
  return apiFetch<DashboardSummaryResponse>("/api/admin/dashboard/summary");
}

export async function getAdminDashboardTimeseries(
  days = 30,
): Promise<DashboardTimeseriesResponse> {
  return apiFetch<DashboardTimeseriesResponse>(
    `/api/admin/dashboard/timeseries?days=${days}`,
  );
}

export async function getAdminDepartmentRisk(): Promise<DepartmentRiskItem[]> {
  return apiFetch<DepartmentRiskItem[]>("/api/admin/dashboard/by-department");
}

export async function getAdminRecentActivity(): Promise<RecentActivityItem[]> {
  return apiFetch<RecentActivityItem[]>(
    "/api/admin/dashboard/recent-activity",
  );
}

export async function getFacultyDepartmentSummary(): Promise<FacultyDepartmentSummaryResponse> {
  return apiFetch<FacultyDepartmentSummaryResponse>(
    "/api/faculty/department-summary",
  );
}
