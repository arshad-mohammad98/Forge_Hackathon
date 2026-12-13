import { apiFetch } from "../api";

export interface AnnouncementCreatePayload {
  title: string;
  body: string;
}

export interface AnnouncementCreatedResponse {
  message: string;
  recipient_count: number;
}

export async function broadcastAnnouncement(
  payload: AnnouncementCreatePayload,
): Promise<AnnouncementCreatedResponse> {
  return apiFetch<AnnouncementCreatedResponse>("/api/admin/announcements", {
    method: "POST",
    body: JSON.stringify({
      title: payload.title.trim(),
      body: payload.body.trim(),
    }),
  });
}
