import { apiFetch, apiFetchBlob } from "../api";
import type { PaginatedResponse } from "./types";

export interface AuditLogItem {
  id: string;
  institution_id: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}

export interface AuditLogQueryParams {
  action?: string;
  actor?: string;
  entity_type?: string;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

function buildAuditQueryString(params: AuditLogQueryParams): string {
  const search = new URLSearchParams();
  if (params.action?.trim()) search.set("action", params.action.trim());
  if (params.actor?.trim()) search.set("actor", params.actor.trim());
  if (params.entity_type?.trim())
    search.set("entity_type", params.entity_type.trim());
  if (params.date_from) search.set("date_from", params.date_from);
  if (params.date_to) search.set("date_to", params.date_to);
  if (params.limit !== undefined) search.set("limit", String(params.limit));
  if (params.offset !== undefined) search.set("offset", String(params.offset));
  return search.toString();
}

export async function listAuditLogs(
  params: AuditLogQueryParams = {},
): Promise<PaginatedResponse<AuditLogItem>> {
  const qs = buildAuditQueryString({
    ...params,
    limit: params.limit ?? 20,
    offset: params.offset ?? 0,
  });
  return apiFetch<PaginatedResponse<AuditLogItem>>(
    `/api/admin/audit-logs?${qs}`,
  );
}

export async function exportAuditLogsCsv(
  params: Omit<AuditLogQueryParams, "limit" | "offset"> = {},
): Promise<Blob> {
  const qs = buildAuditQueryString(params);
  const path = qs
    ? `/api/admin/audit-logs/export?${qs}`
    : "/api/admin/audit-logs/export";
  return apiFetchBlob(path);
}
