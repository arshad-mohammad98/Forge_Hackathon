import { apiFetch, apiFetchBlob } from "../api";

export type PrivacyRequestCategory =
  | "access"
  | "correction"
  | "erasure"
  | "consent_withdrawal"
  | "minor_protection"
  | "grievance"
  | "other";

export type GrievanceStatus = "open" | "in_review" | "resolved";

export interface ProcessingPurposeItem {
  key: string;
  title: string;
  description: string;
  legal_basis: string;
  optional: boolean;
}

export interface RetentionScheduleItem {
  record_type: string;
  retention_days: number;
  purpose: string;
}

export interface GrievanceOfficerInfo {
  name: string;
  email: string | null;
  privacy_contact_email: string | null;
  grievance_portal_path: string;
  email_contact_configured: boolean;
  contact_note: string;
  response_sla_hours: number;
}

export interface PrivacyPolicyResponse {
  policy_version: string;
  legal_compliance_notice: string;
  purposes: ProcessingPurposeItem[];
  retention_schedule: RetentionScheduleItem[];
  minor_protections: string;
  ai_redaction_summary: string;
  grievance_officer: GrievanceOfficerInfo;
}

export interface UserConsentState {
  core_processing_consented: boolean;
  consented_at: string | null;
  ai_redacted_llm_consent: boolean;
  ai_redacted_llm_consented_at: string | null;
  optional_analytics_consent: boolean;
  optional_analytics_consented_at: string | null;
  consent_withdrawn_at: string | null;
  is_minor: boolean;
  guardian_consent_confirmed: boolean;
  guardian_verification_status: "not_applicable" | "self_attested_unverified";
}

export interface ConsentLedgerItem {
  id: string;
  purpose: string;
  granted: boolean;
  policy_version: string;
  source: string;
  created_at: string;
}

export interface PrivacyOverviewResponse {
  policy_version: string;
  legal_compliance_notice: string;
  consents: UserConsentState;
  recent_records: ConsentLedgerItem[];
  retention_schedule: RetentionScheduleItem[];
  grievance_officer: GrievanceOfficerInfo;
}

export interface ConsentActionResponse {
  message: string;
  consents: UserConsentState;
  revoked_session: boolean;
}

export interface ErasureResponse {
  message: string;
  erasure_mode: "hard_deleted" | "tombstone_anonymized";
  purged_records: Record<string, number>;
}

export interface PrivacyGrievanceItem {
  id: string;
  reference: string;
  institution_id: string | null;
  category: PrivacyRequestCategory;
  details: string;
  status: GrievanceStatus;
  resolution_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminPrivacyGrievanceItem extends PrivacyGrievanceItem {
  contact_name: string;
  contact_email: string;
}

export interface PaginatedAdminGrievancesResponse {
  items: AdminPrivacyGrievanceItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface GrievanceSubmitResponse {
  id: string;
  reference: string;
  status: GrievanceStatus;
  response_sla_hours: number;
  message: string;
}

export async function getPrivacyPolicyMetadata(
  signal?: AbortSignal,
): Promise<PrivacyPolicyResponse> {
  return apiFetch<PrivacyPolicyResponse>("/api/privacy/policy", {
    skipAuth: true,
    skipAuthRedirect: true,
    signal,
  });
}

export async function getMyPrivacyOverview(): Promise<PrivacyOverviewResponse> {
  return apiFetch<PrivacyOverviewResponse>("/api/privacy/me");
}

export async function updateMyConsents(payload: {
  ai_redacted_llm_consent?: boolean;
  optional_analytics_consent?: boolean;
  source?: string;
}): Promise<ConsentActionResponse> {
  return apiFetch<ConsentActionResponse>("/api/privacy/consents", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function withdrawMyConsent(payload: {
  scope: "optional" | "all";
  current_password?: string;
}): Promise<ConsentActionResponse> {
  return apiFetch<ConsentActionResponse>("/api/privacy/withdraw-consent", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function exportMyPersonalData(): Promise<Blob> {
  return apiFetchBlob("/api/privacy/export");
}

export async function eraseMyAccountAndData(payload: {
  confirm_phrase: "DELETE MY DATA";
  current_password: string;
}): Promise<ErasureResponse> {
  return apiFetch<ErasureResponse>("/api/privacy/erasure", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function submitPrivacyGrievance(
  payload: {
    contact_name: string;
    contact_email: string;
    category: PrivacyRequestCategory;
    details: string;
    institution_id?: string | null;
  },
  authenticated: boolean,
): Promise<GrievanceSubmitResponse> {
  return apiFetch<GrievanceSubmitResponse>("/api/privacy/grievances", {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuth: !authenticated,
    skipAuthRedirect: true,
  });
}

export async function listMyGrievances(): Promise<PrivacyGrievanceItem[]> {
  return apiFetch<PrivacyGrievanceItem[]>("/api/privacy/grievances/mine");
}

export async function listAdminGrievances(params?: {
  status?: GrievanceStatus;
  limit?: number;
  offset?: number;
}): Promise<PaginatedAdminGrievancesResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<PaginatedAdminGrievancesResponse>(
    `/api/admin/privacy/grievances${suffix}`,
  );
}

export async function reviewAdminGrievance(
  grievanceId: string,
  payload: {
    status: "in_review" | "resolved";
    resolution_note: string;
  },
): Promise<AdminPrivacyGrievanceItem> {
  return apiFetch<AdminPrivacyGrievanceItem>(
    `/api/admin/privacy/grievances/${grievanceId}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}
