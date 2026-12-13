import { apiFetch } from "../api";
import type { NotificationType, PaginatedResponse } from "./types";

export interface NotificationItem {
  id: string;
  institution_id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface UnreadCountResponse {
  unread_count: number;
}

export interface MarkAllReadResponse {
  updated_count: number;
}

export async function listNotifications(
  params: { unread_only?: boolean; limit?: number; offset?: number } = {},
): Promise<PaginatedResponse<NotificationItem>> {
  const search = new URLSearchParams();
  if (params.unread_only) search.set("unread_only", "true");
  search.set("limit", String(params.limit ?? 20));
  search.set("offset", String(params.offset ?? 0));

  return apiFetch<PaginatedResponse<NotificationItem>>(
    `/api/notifications?${search.toString()}`,
  );
}

export async function getUnreadNotificationCount(): Promise<number> {
  const res = await apiFetch<UnreadCountResponse>(
    "/api/notifications/unread-count",
  );
  return res.unread_count;
}

export async function markNotificationRead(
  notificationId: string,
): Promise<NotificationItem> {
  return apiFetch<NotificationItem>(
    `/api/notifications/${notificationId}/read`,
    { method: "POST" },
  );
}

export async function markAllNotificationsRead(): Promise<MarkAllReadResponse> {
  return apiFetch<MarkAllReadResponse>("/api/notifications/read-all", {
    method: "POST",
  });
}
