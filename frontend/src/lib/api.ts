const DEFAULT_API_URL = "http://localhost:8000";

/** Base URL for the FastAPI backend, stripped of any trailing slash. */
export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL
).replace(/\/+$/, "");

export interface HealthStatus {
  status: string;
  service: string;
}

/**
 * Lightweight fetch wrapper for backend API requests.
 */
export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`API request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}

/**
 * Check backend liveness via GET /api/health.
 */
export async function getBackendHealth(): Promise<HealthStatus> {
  return apiFetch<HealthStatus>("/api/health", { cache: "no-store" });
}
