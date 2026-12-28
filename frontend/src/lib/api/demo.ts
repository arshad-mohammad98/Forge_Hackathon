import { apiFetch } from "../api";
import type { AuthUser, LoginResponse, UserRole } from "../auth";
import type { DepartmentOption } from "./admin-incidents";

export interface DemoConfigResponse {
  enabled: boolean;
  ttl_minutes: number;
  allow_attachments: boolean;
  allow_external_llm: boolean;
}

export interface DemoWorkspaceSessionInfo {
  workspace_id: string;
  institution_id: string;
  institution_name: string;
  current_role: UserRole;
  expires_at: string;
  ttl_remaining_seconds: number;
  active_user_email: string;
  available_roles: UserRole[];
}

export interface DemoStartResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
  workspace: DemoWorkspaceSessionInfo;
}

export interface DemoExitResponse {
  message: string;
}

export async function getDemoConfig(signal?: AbortSignal): Promise<DemoConfigResponse> {
  return apiFetch<DemoConfigResponse>("/api/demo/config", {
    skipAuth: true,
    skipAuthRedirect: true,
    signal,
  });
}

export async function startDemoSession(
  role: "student" | "faculty" | "admin",
  idempotencyKey?: string,
): Promise<DemoStartResponse> {
  const payload: { role: string; idempotency_key?: string } = { role };
  if (idempotencyKey) {
    payload.idempotency_key = idempotencyKey;
  }
  const res = await apiFetch<DemoStartResponse>("/api/demo/start", {
    method: "POST",
    skipAuth: true,
    skipAuthRedirect: true,
    body: JSON.stringify(payload),
    headers: idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : undefined,
  });
  return res;
}

export async function switchDemoRole(
  role: "student" | "faculty" | "admin",
): Promise<DemoStartResponse> {
  return apiFetch<DemoStartResponse>("/api/demo/switch-role", {
    method: "POST",
    body: JSON.stringify({ role }),
  });
}

export async function getDemoSessionInfo(): Promise<DemoWorkspaceSessionInfo> {
  return apiFetch<DemoWorkspaceSessionInfo>("/api/demo/session");
}

export async function getDemoDepartments(): Promise<DepartmentOption[]> {
  return apiFetch<DepartmentOption[]>("/api/demo/departments");
}

export async function resetDemoWorkspace(): Promise<DemoStartResponse> {
  return apiFetch<DemoStartResponse>("/api/demo/reset", {
    method: "POST",
    body: JSON.stringify({ confirm: true }),
  });
}

export async function exitDemoWorkspace(): Promise<DemoExitResponse> {
  return apiFetch<DemoExitResponse>("/api/demo/exit", {
    method: "POST",
    timeoutMs: 8_000,
    skipAuthRedirect: true,
  });
}

export function asLoginResponse(res: DemoStartResponse): LoginResponse {
  return {
    access_token: res.access_token,
    token_type: res.token_type,
    user: res.user,
  };
}
