import { apiFetch } from "../api";
import type {
  AnalysisCategory,
  AnalysisSignal,
  PaginatedResponse,
  ScanInputType,
  ThreatClassification,
} from "./types";

export interface ScanRequestPayload {
  content?: string | null;
  url?: string | null;
}

export interface ScanResultResponse {
  id: string;
  input_type: ScanInputType;
  input_preview: string;
  input_sha256: string;
  category?: AnalysisCategory;
  risk_score: number;
  threat_score?: number;
  classification: ThreatClassification;
  signals: AnalysisSignal[];
  recommendations: string[];
  explanation: string;
  model_version: string;
  threat_model_version?: string;
  disclaimer: string;
  truncated: boolean;
  warnings: string[];
  created_at: string;
}

export interface ScanHistoryItem {
  id: string;
  input_type: ScanInputType;
  input_preview: string;
  input_sha256: string;
  category?: AnalysisCategory | string | null;
  risk_score: number;
  threat_score?: number | null;
  classification: ThreatClassification | string;
  signals: AnalysisSignal[];
  explanation: string;
  model_version: string;
  created_at: string;
}

export interface ModelMetricBlock {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  confusion_matrix: number[][];
  labels_order: string[];
  row_counts?: {
    total?: number;
    train?: number;
    test?: number;
    phishing?: number;
    legitimate?: number;
  };
  top_feature_importances?: Array<{ feature: string; importance: number }>;
  data_source?: string;
  dataset_name?: string;
  feature_set?: string;
  feature_names?: string[];
  removed_features?: string[];
  removal_reason?: string;
}

export interface ModelMetricsPayload {
  trained_at?: string;
  random_seed?: number;
  data_source?: string;
  dataset_names?: Record<string, string>;
  warnings?: string[];
  urls?: ModelMetricBlock;
  messages?: ModelMetricBlock;
}

export interface ModelInfoResponse {
  model_version: string;
  threat_model_version?: string;
  data_source: string;
  models_loaded?: Record<string, boolean>;
  degraded_mode?: boolean;
  degraded_reason?: string | null;
  dataset_names: Record<string, string>;
  trained_at: string | null;
  feature_set: string | null;
  feature_names: string[];
  removed_features: string[];
  removal_reason: string | null;
  metrics: ModelMetricsPayload;
}

export async function runThreatScan(
  payload: ScanRequestPayload,
): Promise<ScanResultResponse> {
  const cleanedContent = payload.content?.trim() || null;
  const cleanedUrl = payload.url?.trim() || null;

  return apiFetch<ScanResultResponse>("/api/scan", {
    method: "POST",
    body: JSON.stringify({
      content: cleanedContent,
      url: cleanedUrl,
    }),
  });
}

export async function listScanHistory(
  params: { limit?: number; offset?: number } = {},
): Promise<PaginatedResponse<ScanHistoryItem>> {
  const search = new URLSearchParams();
  search.set("limit", String(params.limit ?? 10));
  search.set("offset", String(params.offset ?? 0));
  return apiFetch<PaginatedResponse<ScanHistoryItem>>(
    `/api/scan/history?${search.toString()}`,
  );
}

export async function getScanModelInfo(): Promise<ModelInfoResponse> {
  return apiFetch<ModelInfoResponse>("/api/scan/model-info");
}
