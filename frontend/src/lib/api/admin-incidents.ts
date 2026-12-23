import type { AuthUser, UserRole } from "../auth";
import { apiFetch } from "../api";
import type {
  AnalysisCategory,
  AnalysisSignal,
  IncidentAttachmentPublic,
  IncidentEventType,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  NoteVisibility,
  PaginatedResponse,
  ResolutionOutcome,
  ThreatClassification,
} from "./types";

export interface AdminIncidentNote {
  id: string;
  incident_id: string;
  author_id: string;
  author_name: string;
  author_email: string;
  body: string;
  visibility: NoteVisibility;
  created_at: string;
}

export interface AdminIncidentEvent {
  id: string;
  incident_id: string;
  actor_id: string | null;
  actor_name: string | null;
  event_type: IncidentEventType;
  from_value: string | null;
  to_value: string | null;
  created_at: string;
}

export interface AdminIncidentListItem {
  id: string;
  institution_id: string;
  reference: string;
  reporter_id: string;
  reporter_name: string;
  reporter_email: string;
  department_id: string | null;
  department_name: string | null;
  type: IncidentType;
  description: string;
  suspicious_url: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  assignee_id: string | null;
  assignee_name: string | null;
  resolution_summary: string | null;
  resolution_outcome: ResolutionOutcome | null;
  resolved_at: string | null;
  closed_at: string | null;
  attachment_count: number;
  ai_risk_score?: number | null;
  ai_classification?: ThreatClassification | string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminIncidentAIAnalysis {
  category?: AnalysisCategory | string | null;
  score: number | null;
  threat_score?: number | null;
  classification: ThreatClassification | string | null;
  signals: AnalysisSignal[];
  summary: string | null;
  model_version: string | null;
  threat_model_version?: string | null;
  disclaimer: string;
}

export interface AdminIncidentDetail {
  id: string;
  institution_id: string;
  reference: string;
  reporter_id: string;
  reporter_name: string;
  reporter_email: string;
  reporter_role: UserRole;
  department_id: string | null;
  department_name: string | null;
  type: IncidentType;
  description: string;
  suspicious_url: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  assignee_id: string | null;
  assignee_name: string | null;
  resolution_summary: string | null;
  resolution_outcome: ResolutionOutcome | null;
  resolved_at: string | null;
  closed_at: string | null;
  category?: AnalysisCategory | string | null;
  ai_risk_score: number | null;
  threat_score?: number | null;
  ai_classification: ThreatClassification | string | null;
  ai_signals?: AnalysisSignal[];
  ai_summary: string | null;
  ai_model_version?: string | null;
  ai_disclaimer?: string;
  ai_analysis?: AdminIncidentAIAnalysis;
  attachments: IncidentAttachmentPublic[];
  notes: AdminIncidentNote[];
  events: AdminIncidentEvent[];
  created_at: string;
  updated_at: string;
}

export interface ListAdminIncidentsParams {
  status?: IncidentStatus | "";
  severity?: IncidentSeverity | "";
  type?: IncidentType | "";
  assignee_id?: string;
  department_id?: string;
  date_from?: string;
  date_to?: string;
  category?: string;
  weekday?: number;
  hour?: number;
  tz?: string;
  search?: string;
  sort?: "newest" | "severity";
  limit?: number;
  offset?: number;
}

export interface DepartmentOption {
  id: string;
  institution_id: string;
  name: string;
}

export async function listAdminIncidents(
  params: ListAdminIncidentsParams = {},
): Promise<PaginatedResponse<AdminIncidentListItem>> {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.severity) search.set("severity", params.severity);
  if (params.type) search.set("type", params.type);
  if (params.assignee_id) search.set("assignee_id", params.assignee_id);
  if (params.department_id) search.set("department_id", params.department_id);
  if (params.date_from) search.set("date_from", params.date_from);
  if (params.date_to) search.set("date_to", params.date_to);
  if (params.category) search.set("category", params.category);
  if (params.weekday !== undefined) search.set("weekday", String(params.weekday));
  if (params.hour !== undefined) search.set("hour", String(params.hour));
  if (params.tz) search.set("tz", params.tz);
  if (params.search?.trim()) search.set("search", params.search.trim());
  search.set("sort", params.sort ?? "newest");
  search.set("limit", String(params.limit ?? 20));
  search.set("offset", String(params.offset ?? 0));

  return apiFetch<PaginatedResponse<AdminIncidentListItem>>(
    `/api/admin/incidents?${search.toString()}`,
  );
}

export async function getAdminIncidentDetail(
  incidentId: string,
): Promise<AdminIncidentDetail> {
  return apiFetch<AdminIncidentDetail>(`/api/admin/incidents/${incidentId}`);
}

export async function assignAdminIncident(
  incidentId: string,
  assigneeId: string | null,
): Promise<AdminIncidentDetail> {
  return apiFetch<AdminIncidentDetail>(
    `/api/admin/incidents/${incidentId}/assign`,
    {
      method: "PATCH",
      body: JSON.stringify({ assignee_id: assigneeId || null }),
    },
  );
}

export async function overrideIncidentSeverity(
  incidentId: string,
  severity: IncidentSeverity,
  reason: string,
): Promise<AdminIncidentDetail> {
  return apiFetch<AdminIncidentDetail>(
    `/api/admin/incidents/${incidentId}/severity`,
    {
      method: "PATCH",
      body: JSON.stringify({ severity, reason: reason.trim() }),
    },
  );
}

export async function transitionIncidentStatus(
  incidentId: string,
  payload: {
    status: IncidentStatus;
    resolution_summary?: string | null;
    resolution_outcome?: ResolutionOutcome | null;
  },
): Promise<AdminIncidentDetail> {
  return apiFetch<AdminIncidentDetail>(
    `/api/admin/incidents/${incidentId}/status`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function addAdminIncidentNote(
  incidentId: string,
  body: string,
  visibility: NoteVisibility,
): Promise<AdminIncidentNote> {
  return apiFetch<AdminIncidentNote>(
    `/api/admin/incidents/${incidentId}/notes`,
    {
      method: "POST",
      body: JSON.stringify({ body: body.trim(), visibility }),
    },
  );
}

export async function reanalyzeAdminIncident(
  incidentId: string,
): Promise<AdminIncidentDetail> {
  return apiFetch<AdminIncidentDetail>(
    `/api/admin/incidents/${incidentId}/reanalyze`,
    { method: "POST" },
  );
}

export async function listActiveInstitutionAdmins(): Promise<AuthUser[]> {
  const res = await apiFetch<PaginatedResponse<AuthUser>>(
    "/api/admin/users?role=admin&status=active&limit=100&offset=0",
  );
  return res.items;
}

export async function listInstitutionDepartments(
  institutionId: string,
): Promise<DepartmentOption[]> {
  return apiFetch<DepartmentOption[]>(
    `/api/institutions/${institutionId}/departments`,
    { skipAuth: true, skipAuthRedirect: true },
  );
}
