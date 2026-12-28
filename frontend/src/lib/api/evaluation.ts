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

export type EmailDeliveryStatus = "sent" | "queued" | "failed";

export interface EvaluationRegisterResponse {
  message: string;
  status: AccountStatus;
  role: UserRole;
  email_delivery_status?: EmailDeliveryStatus;
  email_delivery_tracking_id?: string | null;
}

export interface VerificationDeliveryStatusResponse {
  status: EmailDeliveryStatus;
}

export type VerificationDeliveryStage =
  | "preparing"
  | "sent"
  | "failed"
  | "pending_unknown";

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

export async function getVerificationDeliveryStatus(
  trackingId: string,
  signal?: AbortSignal,
): Promise<VerificationDeliveryStatusResponse> {
  return apiFetch<VerificationDeliveryStatusResponse>(
    `/api/auth/verification-status/${encodeURIComponent(trackingId)}`,
    {
      skipAuth: true,
      skipAuthRedirect: true,
      timeoutMs: 6_000,
      signal,
    },
  );
}

/**
 * Resolve honest verification email dispatch progress without claiming delivery falsely.
 */
export async function trackVerificationDelivery(
  response: {
    email_delivery_status?: EmailDeliveryStatus;
    email_delivery_tracking_id?: string | null;
  },
  onStage: (stage: VerificationDeliveryStage) => void,
  signal?: AbortSignal,
): Promise<VerificationDeliveryStage> {
  if (response.email_delivery_status === "failed") {
    onStage("failed");
    return "failed";
  }
  if (
    response.email_delivery_status !== "queued" ||
    !response.email_delivery_tracking_id
  ) {
    onStage("sent");
    return "sent";
  }

  onStage("preparing");
  const delaysMs = [250, 500, 900, 1400, 1500];
  for (const delay of delaysMs) {
    if (signal?.aborted) {
      return "pending_unknown";
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, delay);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
    if (signal?.aborted) {
      return "pending_unknown";
    }
    try {
      const statusRes = await getVerificationDeliveryStatus(
        response.email_delivery_tracking_id,
        signal,
      );
      if (statusRes.status === "sent") {
        onStage("sent");
        return "sent";
      }
      if (statusRes.status === "failed") {
        onStage("failed");
        return "failed";
      }
    } catch {
      onStage("pending_unknown");
      return "pending_unknown";
    }
  }

  onStage("pending_unknown");
  return "pending_unknown";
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
