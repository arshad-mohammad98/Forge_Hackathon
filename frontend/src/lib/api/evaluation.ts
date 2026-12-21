import { apiFetch } from "../api";
import type { AccountStatus, UserRole } from "../auth";

export interface EvaluationDepartmentItem {
  id: string;
  name: string;
}

export interface EvaluationConfigResponse {
  enabled: boolean;
  institution_name: string | null;
  departments: EvaluationDepartmentItem[];
  allow_attachments: boolean;
  allow_external_llm: boolean;
}

export interface EvaluationRegisterPayload {
  full_name: string;
  email: string;
  department_id: string;
  password: string;
  confirm_password: string;
  accepted_notice: boolean;
  ai_redacted_llm_consent?: boolean;
  optional_analytics_consent?: boolean;
  is_minor?: boolean;
  guardian_consent_confirmed?: boolean;
  guardian_email?: string | null;
}

export interface EvaluationRegisterResponse {
  message: string;
  status: AccountStatus;
  role: UserRole;
}

export interface GenericMessageResponse {
  message: string;
}

export interface ResetPasswordPayload {
  token: string;
  new_password: string;
  confirm_new_password: string;
}

export async function getEvaluationConfig(
  signal?: AbortSignal,
): Promise<EvaluationConfigResponse> {
  return apiFetch<EvaluationConfigResponse>("/api/auth/evaluation/config", {
    skipAuth: true,
    skipAuthRedirect: true,
    signal,
  });
}

export async function registerEvaluationAccount(
  payload: EvaluationRegisterPayload,
): Promise<EvaluationRegisterResponse> {
  return apiFetch<EvaluationRegisterResponse>("/api/auth/register/evaluation", {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuth: true,
    skipAuthRedirect: true,
  });
}

export async function requestPasswordReset(
  email: string,
): Promise<GenericMessageResponse> {
  return apiFetch<GenericMessageResponse>("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
    skipAuth: true,
    skipAuthRedirect: true,
  });
}

export async function resetPasswordWithToken(
  payload: ResetPasswordPayload,
): Promise<GenericMessageResponse> {
  return apiFetch<GenericMessageResponse>("/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuth: true,
    skipAuthRedirect: true,
  });
}
