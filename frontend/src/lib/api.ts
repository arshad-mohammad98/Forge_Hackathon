const DEFAULT_API_URL = "http://localhost:8000";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL
).replace(/\/+$/, "");

export interface HealthStatus {
  status: string;
  service: string;
}

export interface ValidationIssue {
  loc?: Array<string | number>;
  msg: string;
  type?: string;
}

export class ApiError extends Error {
  status: number;
  detail: string;
  fieldErrors: Record<string, string>;
  rawDetail: unknown;

  constructor(
    status: number,
    detail: string,
    fieldErrors: Record<string, string> = {},
    rawDetail?: unknown
  ) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.fieldErrors = fieldErrors;
    this.rawDetail = rawDetail;
  }
}

export interface ApiAuthHandlers {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
  onAuthFailure: () => void;
}

let authHandlers: ApiAuthHandlers | null = null;

export function setApiAuthHandlers(handlers: ApiAuthHandlers | null): void {
  authHandlers = handlers;
}

export interface ApiFetchOptions extends RequestInit {
  /** Skip attaching Bearer token and skip refresh-on-401 handling. */
  skipAuth?: boolean;
  /** Skip calling onAuthFailure redirect when refresh fails. */
  skipAuthRedirect?: boolean;
}

const NO_REFRESH_PREFIXES = [
  "/api/auth/login",
  "/api/auth/refresh",
  "/api/auth/logout",
  "/api/auth/register/",
  "/api/auth/verify-email",
  "/api/auth/resend-verification",
];

function isNoRefreshPath(path: string): boolean {
  let pathname = path.split("?")[0];
  if (path.startsWith("http")) {
    try {
      pathname = new URL(path).pathname;
    } catch {
      pathname = path;
    }
  }
  return NO_REFRESH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function parseErrorPayload(
  payload: unknown,
  fallbackStatusText: string
): { detail: string; fieldErrors: Record<string, string>; rawDetail: unknown } {
  if (!payload || typeof payload !== "object") {
    return {
      detail: fallbackStatusText || "Request failed.",
      fieldErrors: {},
      rawDetail: payload,
    };
  }

  const rawDetail = (payload as { detail?: unknown }).detail;
  if (typeof rawDetail === "string") {
    return { detail: rawDetail, fieldErrors: {}, rawDetail };
  }

  if (Array.isArray(rawDetail)) {
    const fieldErrors: Record<string, string> = {};
    const messages: string[] = [];

    for (const item of rawDetail) {
      if (!item || typeof item !== "object") continue;
      const issue = item as ValidationIssue;
      const msg = typeof issue.msg === "string" ? issue.msg : "Invalid input.";
      const cleanedMsg = msg.replace(/^Value error,\s*/i, "");
      messages.push(cleanedMsg);

      if (Array.isArray(issue.loc) && issue.loc.length > 0) {
        const lastSegment = issue.loc[issue.loc.length - 1];
        if (typeof lastSegment === "string" && lastSegment !== "body") {
          fieldErrors[lastSegment] = cleanedMsg;
        }
      }
    }

    return {
      detail: messages[0] || fallbackStatusText || "Validation failed.",
      fieldErrors,
      rawDetail,
    };
  }

  return {
    detail: fallbackStatusText || "Request failed.",
    fieldErrors: {},
    rawDetail,
  };
}

async function buildApiError(response: Response): Promise<ApiError> {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      const payload = (await response.json()) as unknown;
      const parsed = parseErrorPayload(payload, response.statusText);
      return new ApiError(
        response.status,
        parsed.detail,
        parsed.fieldErrors,
        parsed.rawDetail
      );
    } catch {
      return new ApiError(
        response.status,
        response.statusText || `Request failed with status ${response.status}`
      );
    }
  }

  const text = await response.text().catch(() => "");
  return new ApiError(
    response.status,
    text.trim() ||
      response.statusText ||
      `Request failed with status ${response.status}`
  );
}

/**
 * Internal fetch wrapper sending credentials, attaching the in-memory Bearer token,
 * and retrying once on HTTP 401 via POST /api/auth/refresh before clearing auth.
 */
async function apiFetchRaw(
  path: string,
  options: ApiFetchOptions = {}
): Promise<Response> {
  const {
    skipAuth = false,
    skipAuthRedirect = false,
    headers: initHeaders,
    ...init
  } = options;

  const url = path.startsWith("http")
    ? path
    : `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  const execute = async (tokenOverride?: string | null): Promise<Response> => {
    const headers = new Headers(initHeaders);
    if (
      init.body &&
      !(init.body instanceof FormData) &&
      !headers.has("Content-Type")
    ) {
      headers.set("Content-Type", "application/json");
    }

    const token =
      tokenOverride !== undefined
        ? tokenOverride
        : skipAuth
          ? null
          : authHandlers?.getAccessToken() ?? null;

    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    return fetch(url, {
      ...init,
      headers,
      credentials: "include",
    });
  };

  let response = await execute();

  if (
    response.status === 401 &&
    !skipAuth &&
    !isNoRefreshPath(path) &&
    authHandlers
  ) {
    const refreshedToken = await authHandlers.refreshAccessToken();
    if (refreshedToken) {
      response = await execute(refreshedToken);
    } else {
      if (!skipAuthRedirect) {
        authHandlers.onAuthFailure();
      }
      throw await buildApiError(response);
    }

    if (response.status === 401) {
      if (!skipAuthRedirect) {
        authHandlers.onAuthFailure();
      }
      throw await buildApiError(response);
    }
  }

  if (!response.ok) {
    throw await buildApiError(response);
  }

  return response;
}

/**
 * Authenticated JSON API fetch wrapper.
 */
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const response = await apiFetchRaw(path, options);

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

/**
 * Authenticated binary/text download helper (used for attachment previews and CSV exports).
 */
export async function apiFetchBlob(
  path: string,
  options: ApiFetchOptions = {}
): Promise<Blob> {
  const response = await apiFetchRaw(path, options);
  return response.blob();
}

export async function getBackendHealth(): Promise<HealthStatus> {
  return apiFetch<HealthStatus>("/api/health", {
    cache: "no-store",
    skipAuth: true,
    skipAuthRedirect: true,
  });
}
