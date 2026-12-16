import { getBackendReadiness, isTransientError } from "../api";

export interface BackendWakeState {
  status: "idle" | "waking" | "ready" | "unavailable";
  attempt: number;
  maxAttempts: number;
}

export const INITIAL_WAKE_STATE: BackendWakeState = {
  status: "idle",
  attempt: 0,
  maxAttempts: 5,
};

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Poll GET /api/ready with bounded exponential backoff ONLY when needed after a
 * cold-start failure or explicit user retry. Never sends background keep-alive pings.
 */
export async function waitForBackendReady(options: {
  maxAttempts?: number;
  baseDelayMs?: number;
  onProgress?: (state: BackendWakeState) => void;
  signal?: AbortSignal;
} = {}): Promise<boolean> {
  const maxAttempts = options.maxAttempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 1500;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      return false;
    }

    options.onProgress?.({
      status: "waking",
      attempt,
      maxAttempts,
    });

    try {
      const readiness = await getBackendReadiness(options.signal);
      if (readiness.status === "ready") {
        options.onProgress?.({
          status: "ready",
          attempt,
          maxAttempts,
        });
        return true;
      }
    } catch {
      // Transient cold-start errors during startup are expected; continue bounded backoff.
    }

    if (attempt < maxAttempts) {
      const delayMs = Math.min(
        6000,
        Math.round(baseDelayMs * Math.pow(1.6, attempt - 1))
      );
      const shouldContinue = await sleepWithAbort(delayMs, options.signal);
      if (!shouldContinue) {
        return false;
      }
    }
  }

  options.onProgress?.({
    status: "unavailable",
    attempt: maxAttempts,
    maxAttempts,
  });
  return false;
}

/**
 * Execute an idempotent READ (GET) operation once; if the server appears to be waking
 * from free-tier sleep, wait for GET /api/ready with bounded backoff and retry ONCE.
 * Never use for POST/PUT/PATCH/DELETE submissions.
 */
export async function fetchWithColdStartRecovery<T>(
  readOperation: () => Promise<T>,
  options: {
    onProgress?: (state: BackendWakeState) => void;
    signal?: AbortSignal;
    maxAttempts?: number;
  } = {}
): Promise<T> {
  try {
    return await readOperation();
  } catch (err) {
    if (!isTransientError(err) || options.signal?.aborted) {
      throw err;
    }

    const ready = await waitForBackendReady({
      maxAttempts: options.maxAttempts ?? 5,
      onProgress: options.onProgress,
      signal: options.signal,
    });
    if (!ready) {
      throw err;
    }

    return await readOperation();
  }
}
