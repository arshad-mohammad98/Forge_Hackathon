import { apiFetch, apiFetchBlob } from "../api";
import { invalidateSessionCachePrefix } from "./session-cache";
import type {
  IncidentAttachmentPublic,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  PaginatedResponse,
  ResolutionOutcome,
} from "./types";

export interface IncidentCreateResponse {
  id: string;
  reference: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  type: IncidentType;
  attachment_count: number;
  created_at: string;
}

export interface ReporterIncidentSummary {
  id: string;
  reference: string;
  type: IncidentType;
  description: string;
  suspicious_url: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  department_id: string | null;
  assignee_name: string | null;
  resolution_summary: string | null;
  resolution_outcome: ResolutionOutcome | null;
  resolved_at: string | null;
  closed_at: string | null;
  attachment_count: number;
  created_at: string;
  updated_at: string;
}

export interface ReporterIncidentNote {
  id: string;
  author_name: string;
  body: string;
  visibility: "reporter_visible";
  created_at: string;
}

export interface ReporterIncidentEvent {
  id: string;
  event_type: "status_changed" | "resolved" | "reopened";
  from_value: string | null;
  to_value: string | null;
  created_at: string;
}

export interface ReporterIncidentDetail extends ReporterIncidentSummary {
  priority_notice?: string | null;
  attachments: IncidentAttachmentPublic[];
  notes: ReporterIncidentNote[];
  timeline: ReporterIncidentEvent[];
}

export interface SubmitIncidentInput {
  type: IncidentType;
  description: string;
  suspicious_url?: string | null;
  files?: File[];
}

export interface ListMyIncidentsParams {
  status?: IncidentStatus | "";
  type?: IncidentType | "";
  limit?: number;
  offset?: number;
}

export async function submitIncident(
  input: SubmitIncidentInput,
): Promise<IncidentCreateResponse> {
  const formData = new FormData();
  formData.append("type", input.type);
  formData.append("description", input.description.trim());
  const cleanedUrl = input.suspicious_url?.trim();
  if (cleanedUrl) {
    formData.append("suspicious_url", cleanedUrl);
  }
  for (const file of input.files ?? []) {
    formData.append("files", file);
  }

  const created = await apiFetch<IncidentCreateResponse>("/api/incidents", {
    method: "POST",
    body: formData,
  });
  invalidateSessionCachePrefix("dashboard:");
  invalidateSessionCachePrefix("analytics:");
  invalidateSessionCachePrefix("predictions:");
  return created;
}

export async function listMyIncidents(
  params: ListMyIncidentsParams = {},
): Promise<PaginatedResponse<ReporterIncidentSummary>> {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.type) search.set("type", params.type);
  search.set("limit", String(params.limit ?? 20));
  search.set("offset", String(params.offset ?? 0));

  return apiFetch<PaginatedResponse<ReporterIncidentSummary>>(
    `/api/incidents/mine?${search.toString()}`,
  );
}

export async function getReporterIncidentDetail(
  incidentId: string,
): Promise<ReporterIncidentDetail> {
  return apiFetch<ReporterIncidentDetail>(`/api/incidents/${incidentId}`);
}

export async function addReporterNote(
  incidentId: string,
  body: string,
): Promise<ReporterIncidentNote> {
  return apiFetch<ReporterIncidentNote>(`/api/incidents/${incidentId}/notes`, {
    method: "POST",
    body: JSON.stringify({ body: body.trim() }),
  });
}

export async function fetchAttachmentBlob(
  incidentId: string,
  attachmentId: string,
): Promise<Blob> {
  return apiFetchBlob(
    `/api/incidents/${incidentId}/attachments/${attachmentId}`,
  );
}
