const DEFAULT_API_URL = "";
const DEFAULT_REQUEST_TIMEOUT_MS = 18_000;
const MAX_RETRY_AFTER_MS = 60_000;

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL
).replace(/\/+$/, "");

export interface HealthStatus {
  status: string;
  service: string;
}

export interface ReadinessStatus {
  status: string;
  service: string;
  database: string;
  ml_models: string;
  database_backend?: string;
  active_institutions?: number;
  email_backend?: string;
  storage_backend?: string;
  gemini_configured?: boolean;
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
  isTransient: boolean;
  retryAfterMs: number | null;
  isTimeout: boolean;

  constructor(
    status: number,
    detail: string,
    fieldErrors: Record<string, string> = {},
    rawDetail?: unknown,
    isTransient = false,
    options: { retryAfterMs?: number | null; isTimeout?: boolean } = {},
  ) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.fieldErrors = fieldErrors;
    this.rawDetail = rawDetail;
    this.isTransient = isTransient;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.isTimeout = options.isTimeout ?? status === 408;
  }
}

export function extractHttpStatus(error: unknown): number | null {
  if (error instanceof ApiError) {
    return error.status;
  }
  if (error && typeof error === "object" && "status" in error) {
    const val = (error as { status?: unknown }).status;
    return typeof val === "number" ? val : null;
  }
  return null;
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(asSeconds * 1000));
  }
  const asDateMs = Date.parse(trimmed);
  if (Number.isFinite(asDateMs)) {
    const delta = asDateMs - Date.now();
    return delta > 0 ? Math.min(MAX_RETRY_AFTER_MS, delta) : 0;
  }
  return null;
}

export function isTransientStatus(status: number): boolean {
  return status === 408 || status === 502 || status === 503 || status === 504;
}

export function isTransientError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.isTransient || isTransientStatus(error.status);
  }
  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return false;
    }
    if (error.name === "TimeoutError") {
      return true;
    }
    const lower = error.message.toLowerCase();
    return (
      lower.includes("failed to fetch") ||
      lower.includes("networkerror") ||
      lower.includes("load failed") ||
      lower.includes("network request failed") ||
      lower.includes("timed out") ||
      lower.includes("econnrefused") ||
      lower.includes("econnreset") ||
      lower.includes("network changed")
    );
  }
  return false;
}

export function getExplicitServerDetail(error: unknown): string | null {
  if (!(error instanceof ApiError)) {
    return null;
  }
  if (
    error.rawDetail &&
    typeof error.rawDetail === "object" &&
    "detail" in error.rawDetail &&
    typeof (error.rawDetail as { detail?: unknown }).detail === "string"
  ) {
    return (error.rawDetail as { detail: string }).detail;
  }
  return null;
}

export interface ApiAuthHandlers {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
  onAuthFailure: () => void;
  getSessionSignal?: () => AbortSignal;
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
  /** Optional request timeout in milliseconds before aborting. */
  timeoutMs?: number;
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

const CALM_TRANSIENT_MESSAGE =
  "The security service is starting up or temporarily unavailable. Please try again in a moment.";

const CALM_TIMEOUT_MESSAGE =
  "The request took too long to respond. Please try again.";

async function buildApiError(response: Response): Promise<ApiError> {
  const transient = isTransientStatus(response.status);
  const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
  const contentType = response.headers.get("content-type") || "";

  if (response.status >= 500) {
    // Never expose raw server/gateway HTML or tracebacks to end users.
    const rawBody = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : null;
    return new ApiError(
      response.status,
      CALM_TRANSIENT_MESSAGE,
      {},
      rawBody,
      transient || response.status >= 500,
      { retryAfterMs },
    );
  }

  if (contentType.includes("application/json")) {
    try {
      const payload = (await response.json()) as unknown;
      const parsed = parseErrorPayload(payload, response.statusText);
      return new ApiError(
        response.status,
        parsed.detail,
        parsed.fieldErrors,
        parsed.rawDetail,
        transient,
        { retryAfterMs },
      );
    } catch {
      return new ApiError(
        response.status,
        transient
          ? CALM_TRANSIENT_MESSAGE
          : response.statusText || `Request failed with status ${response.status}`,
        {},
        undefined,
        transient,
        { retryAfterMs },
      );
    }
  }

  const text = await response.text().catch(() => "");
  const trimmed = text.trim();
  const looksLikeHtml =
    trimmed.startsWith("<") || trimmed.toLowerCase().includes("<!doctype");

  return new ApiError(
    response.status,
    looksLikeHtml || transient
      ? CALM_TRANSIENT_MESSAGE
      : trimmed ||
          response.statusText ||
          `Request failed with status ${response.status}`,
    {},
    undefined,
    transient,
    { retryAfterMs },
  );
}

/**
 * Internal fetch wrapper sending credentials, attaching the in-memory Bearer token,
 * and retrying once on HTTP 401 via POST /api/auth/refresh before clearing auth.
 *
 * NOTE: Never auto-retries state-changing mutations on 5xx/network errors so duplicate
 * submissions cannot occur.
 */
async function apiFetchRaw(
  path: string,
  options: ApiFetchOptions = {}
): Promise<Response> {
  const {
    skipAuth = false,
    skipAuthRedirect = false,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    headers: initHeaders,
    signal: callerSignal,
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

    const sessionSignal =
      !skipAuth && !path.startsWith("/api/demo/exit")
        ? authHandlers?.getSessionSignal?.()
        : undefined;

    const controller = new AbortController();
    const onCallerAbort = () => controller.abort();
    const onSessionAbort = () => controller.abort();
    if (callerSignal) {
      if (callerSignal.aborted) {
        controller.abort();
      } else {
        callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }
    if (sessionSignal) {
      if (sessionSignal.aborted) {
        controller.abort();
      } else {
        sessionSignal.addEventListener("abort", onSessionAbort, { once: true });
      }
    }

    let didTimeout = false;
    const timeoutId =
      timeoutMs > 0
        ? setTimeout(() => {
            didTimeout = true;
            controller.abort();
          }, timeoutMs)
        : undefined;

    try {
      return await fetch(url, {
        ...init,
        headers,
        credentials: "include",
        signal: controller.signal,
      });
    } catch (err) {
      if (didTimeout && !callerSignal?.aborted && !sessionSignal?.aborted) {
        throw new ApiError(504, CALM_TIMEOUT_MESSAGE, {}, undefined, true, {
          isTimeout: true,
        });
      }
      throw err;
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      callerSignal?.removeEventListener("abort", onCallerAbort);
      sessionSignal?.removeEventListener("abort", onSessionAbort);
    }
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
    timeoutMs: 12_000,
  });
}

export async function getBackendReadiness(
  signal?: AbortSignal
): Promise<ReadinessStatus> {
  return apiFetch<ReadinessStatus>("/api/ready", {
    cache: "no-store",
    skipAuth: true,
    skipAuthRedirect: true,
    timeoutMs: 10_000,
    signal,
  });
}
