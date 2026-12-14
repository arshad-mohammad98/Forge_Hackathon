export type IncidentType =
  | "phishing"
  | "suspicious_login"
  | "malware"
  | "data_exposure"
  | "other";

export type IncidentSeverity = "low" | "medium" | "high" | "critical";

export type IncidentStatus =
  | "new"
  | "under_review"
  | "investigating"
  | "resolved"
  | "closed";

export type ResolutionOutcome =
  | "confirmed_threat"
  | "false_alarm"
  | "resolved_with_action"
  | "duplicate"
  | "other";

export type NoteVisibility = "internal" | "reporter_visible";

export type IncidentEventType =
  | "created"
  | "status_changed"
  | "assigned"
  | "severity_changed"
  | "note_added"
  | "resolved"
  | "reopened"
  | "ai_reanalyzed";

export type AnalysisCategory = "scam_phishing" | "threat_harassment" | "none";

export type ThreatClassification =
  | "safe"
  | "suspicious"
  | "phishing"
  | "concerning"
  | "threatening";

export type ScanInputType = "url" | "message" | "combined";

export type AnomalyStatus = "open" | "reviewed" | "dismissed";

export interface AnalysisSignal {
  code: string;
  label: string;
  weight: number;
  evidence: string;
  source?: "message" | "url" | "threat" | null;
}

export const ANALYSIS_CATEGORY_LABELS: Record<AnalysisCategory, string> = {
  scam_phishing: "Scam or phishing",
  threat_harassment: "Threatening content",
  none: "No issue found",
};

export const THREAT_CLASSIFICATION_LABELS: Record<ThreatClassification, string> = {
  safe: "Safe",
  suspicious: "Suspicious",
  phishing: "Likely phishing",
  concerning: "Concerning",
  threatening: "Threatening",
};

export type NotificationType =
  | "incident_submitted"
  | "incident_status"
  | "incident_assigned"
  | "incident_note"
  | "critical_alert"
  | "announcement"
  | "account";

export const INCIDENT_STATUS_ORDER: readonly IncidentStatus[] = [
  "new",
  "under_review",
  "investigating",
  "resolved",
  "closed",
];

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  new: "New",
  under_review: "Under Review",
  investigating: "Investigating",
  resolved: "Resolved",
  closed: "Closed",
};

export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  phishing: "Phishing",
  suspicious_login: "Suspicious Login",
  malware: "Malware",
  data_exposure: "Data Exposure",
  other: "Other",
};

export const RESOLUTION_OUTCOME_LABELS: Record<ResolutionOutcome, string> = {
  confirmed_threat: "Confirmed Threat",
  false_alarm: "False Alarm",
  resolved_with_action: "Resolved With Action",
  duplicate: "Duplicate Report",
  other: "Other",
};

export const ALLOWED_INCIDENT_TRANSITIONS: Record<
  IncidentStatus,
  readonly IncidentStatus[]
> = {
  new: ["under_review"],
  under_review: ["investigating"],
  investigating: ["under_review", "resolved"],
  resolved: ["investigating", "closed"],
  closed: [],
};

export interface IncidentAttachmentPublic {
  id: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}
