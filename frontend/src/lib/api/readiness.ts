import { ApiError, getBackendReadiness, isTransientError } from "../api";
import {
  createReadinessCoordinator,
  INITIAL_WAKE_STATE,
  type BackendWakeState,
  type EnsureReadyOptions,
} from "./readiness-core";

export { INITIAL_WAKE_STATE };
export type { BackendWakeState, BackendWakeStatus, EnsureReadyOptions } from "./readiness-core";

/**
 * Shared singleton readiness coordinator across the entire CampusGuard frontend.
 * Prevents duplicate parallel `/api/ready` polls across mounted views, provides a
 * bounded 120-second jittered recovery window, and stops cleanly on ready or leave.
 */
export const readinessCoordinator = createReadinessCoordinator({
  probe: (signal) => getBackendReadiness(signal),
  isTransientError,
  extractHttpStatus: (err) => (err instanceof ApiError ? err.status : null),
});

export function getReadinessSnapshot(): BackendWakeState {
  return readinessCoordinator.getSnapshot();
}

export function getServerReadinessSnapshot(): BackendWakeState {
  return readinessCoordinator.getServerSnapshot();
}

export function subscribeReadiness(listener: () => void): () => void {
  return readinessCoordinator.subscribe(listener);
}

export function retainReadinessConsumer(): () => void {
  return readinessCoordinator.retainConsumer();
}

export function initiateInitialReadinessCheck(): Promise<boolean> {
  return readinessCoordinator.initiateInitialCheck();
}

export function ensureBackendReady(options?: EnsureReadyOptions): Promise<boolean> {
  return readinessCoordinator.ensureReady(options);
}

export function retryBackendConnection(): Promise<boolean> {
  return readinessCoordinator.retry();
}

export function markBackendReady(): void {
  readinessCoordinator.markReady();
}

export function cancelBackendReadiness(): void {
  readinessCoordinator.cancelActiveRecovery();
}

/**
 * Wait for GET /api/ready using the shared 120-second coordinator.
 * Deduplicates concurrent callers automatically and forwards optional progress updates.
 */
export async function waitForBackendReady(
  options: {
    force?: boolean;
    onProgress?: (state: BackendWakeState) => void;
    signal?: AbortSignal;
  } = {},
): Promise<boolean> {
  const unsubscribe = options.onProgress
    ? readinessCoordinator.subscribe(() => {
        options.onProgress?.(readinessCoordinator.getSnapshot());
      })
    : null;

  if (options.onProgress && readinessCoordinator.getSnapshot().status !== "idle") {
    options.onProgress(readinessCoordinator.getSnapshot());
  }

  try {
    return await readinessCoordinator.ensureReady({
      force: options.force ?? true,
      signal: options.signal,
    });
  } finally {
    unsubscribe?.();
  }
}

/**
 * Execute an idempotent READ (GET) operation once; if the backend appears to be starting
 * or returning transient 502/503/504/network responses, wait once on the shared readiness
 * coordinator (up to 120 seconds) and retry the read operation ONCE.
 *
 * NEVER use for POST/PUT/PATCH/DELETE mutations so state-changing submissions cannot replay.
 */
export async function fetchWithColdStartRecovery<T>(
  readOperation: () => Promise<T>,
  options: {
    onProgress?: (state: BackendWakeState) => void;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  try {
    const result = await readOperation();
    readinessCoordinator.markReady();
    return result;
  } catch (err) {
    if (!isTransientError(err) || options.signal?.aborted) {
      throw err;
    }

    // Probe /api/ready once before switching global readiness state into waking mode,
    // preventing a single slow endpoint or transient gateway blip from flashing cold-start banners.
    try {
      await getBackendReadiness(options.signal);
      readinessCoordinator.markReady();
      return await readOperation();
    } catch (probeErr) {
      if (options.signal?.aborted || !isTransientError(probeErr)) {
        throw err;
      }
    }

    const ready = await waitForBackendReady({
      force: true,
      onProgress: options.onProgress,
      signal: options.signal,
    });
    if (!ready) {
      throw err;
    }

    return await readOperation();
  }
}
