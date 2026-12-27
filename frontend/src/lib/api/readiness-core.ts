export type BackendWakeStatus =
  | "idle"
  | "connecting"
  | "ready"
  | "unavailable"
  | "offline";

export interface BackendWakeState {
  status: BackendWakeStatus;
  attempt: number;
  maxWindowMs: number;
  elapsedMs: number;
  elapsedSeconds: number;
  startedAt: number | null;
  lastErrorStatus: number | null;
}

export interface ReadinessProbeResult {
  status: string;
}

export type ReadinessProbeFn = (signal: AbortSignal) => Promise<ReadinessProbeResult>;

export interface ReadinessCoordinatorDeps {
  probe: ReadinessProbeFn;
  isTransientError?: (err: unknown) => boolean;
  extractHttpStatus?: (err: unknown) => number | null;
  isOnlineFn?: () => boolean;
  maxWindowMs?: number;
  backoffScheduleMs?: readonly number[];
  jitterFraction?: number;
  consumerGraceMs?: number;
  now?: () => number;
  random?: () => number;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  addEventListenerFn?: (type: string, listener: () => void) => void;
  removeEventListenerFn?: (type: string, listener: () => void) => void;
}

export const DEFAULT_MAX_RECOVERY_WINDOW_MS = 120_000;

export const DEFAULT_BACKOFF_SCHEDULE_MS: readonly number[] = [
  1500,
  2500,
  4000,
  6000,
  8000,
  10_000,
  12_000,
  15_000,
];

export const INITIAL_WAKE_STATE: BackendWakeState = Object.freeze({
  status: "idle",
  attempt: 0,
  maxWindowMs: DEFAULT_MAX_RECOVERY_WINDOW_MS,
  elapsedMs: 0,
  elapsedSeconds: 0,
  startedAt: null,
  lastErrorStatus: null,
});

function defaultIsTransient(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  if ("name" in err && (err as { name?: string }).name === "AbortError") {
    return false;
  }
  return true;
}

function defaultExtractHttpStatus(err: unknown): number | null {
  if (
    err &&
    typeof err === "object" &&
    "status" in err &&
    typeof (err as { status?: unknown }).status === "number"
  ) {
    return (err as { status: number }).status;
  }
  return null;
}

export function computeJitteredBackoffDelay(
  attemptIndexZeroBased: number,
  schedule: readonly number[],
  jitterFraction: number,
  randomValue: number,
): number {
  const safeIndex = Math.min(Math.max(0, attemptIndexZeroBased), schedule.length - 1);
  const baseMs = schedule[safeIndex] ?? 15_000;
  const boundedJitter = Math.max(0, Math.min(0.5, jitterFraction));
  const clampedRand = Math.max(0, Math.min(1, randomValue));
  const factor = 1 - boundedJitter + clampedRand * (boundedJitter * 2);
  return Math.max(250, Math.round(baseMs * factor));
}

export interface EnsureReadyOptions {
  /** Force a fresh recovery cycle even if previously marked ready or unavailable. */
  force?: boolean;
  /** Caller-scoped cancellation signal (stops caller wait without stopping other active consumers). */
  signal?: AbortSignal;
}

export interface ReadinessCoordinator {
  getSnapshot: () => BackendWakeState;
  getServerSnapshot: () => BackendWakeState;
  subscribe: (listener: () => void) => () => void;
  retainConsumer: () => () => void;
  initiateInitialCheck: () => Promise<boolean>;
  ensureReady: (options?: EnsureReadyOptions) => Promise<boolean>;
  retry: () => Promise<boolean>;
  markReady: () => void;
  cancelActiveRecovery: () => void;
  notifyNetworkOnline: () => void;
  notifyNetworkOffline: () => void;
  resetForTests: () => void;
}

/**
 * Create a single-flight, bounded 120-second readiness coordinator that deduplicates
 * concurrent callers across components, respects user departure, accelerates on network
 * reconnect, and never emits periodic keep-alive pings after readiness is established.
 */
export function createReadinessCoordinator(
  deps: ReadinessCoordinatorDeps,
): ReadinessCoordinator {
  const maxWindowMs = deps.maxWindowMs ?? DEFAULT_MAX_RECOVERY_WINDOW_MS;
  const backoffSchedule =
    deps.backoffScheduleMs && deps.backoffScheduleMs.length > 0
      ? deps.backoffScheduleMs
      : DEFAULT_BACKOFF_SCHEDULE_MS;
  const jitterFraction = deps.jitterFraction ?? 0.2;
  const consumerGraceMs = deps.consumerGraceMs ?? 350;

  const isTransientFn = deps.isTransientError ?? defaultIsTransient;
  const extractStatusFn = deps.extractHttpStatus ?? defaultExtractHttpStatus;
  const isOnlineFn =
    deps.isOnlineFn ??
    (() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  const nowFn = deps.now ?? (() => Date.now());
  const randomFn = deps.random ?? (() => Math.random());

  const setTimeoutImpl =
    deps.setTimeoutFn ?? ((cb: () => void, ms?: number) => globalThis.setTimeout(cb, ms));
  const clearTimeoutImpl =
    deps.clearTimeoutFn ?? ((id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id));
  const setIntervalImpl =
    deps.setIntervalFn ?? ((cb: () => void, ms?: number) => globalThis.setInterval(cb, ms));
  const clearIntervalImpl =
    deps.clearIntervalFn ?? ((id: ReturnType<typeof setInterval>) => globalThis.clearInterval(id));

  const addEventListenerImpl =
    deps.addEventListenerFn ??
    ((type: string, listener: () => void) => {
      if (typeof window !== "undefined") {
        window.addEventListener(type, listener);
      }
    });
  const removeEventListenerImpl =
    deps.removeEventListenerFn ??
    ((type: string, listener: () => void) => {
      if (typeof window !== "undefined") {
        window.removeEventListener(type, listener);
      }
    });

  const initialSnapshot: BackendWakeState = {
    ...INITIAL_WAKE_STATE,
    maxWindowMs,
  };

  let snapshot: BackendWakeState = initialSnapshot;
  const listeners = new Set<() => void>();
  let activeConsumers = 0;
  let activeSignalWaiters = 0;
  let consumersAttachedDuringRun = false;
  let initialCheckTriggered = false;
  let consumerGraceTimer: ReturnType<typeof setTimeout> | null = null;

  let activePromise: Promise<boolean> | null = null;
  let activeRunAbortController: AbortController | null = null;
  let tickerId: ReturnType<typeof setInterval> | null = null;
  let wakeSleepEarly: (() => void) | null = null;
  let listenersAttached = false;

  const emitSnapshot = (next: BackendWakeState) => {
    snapshot = Object.freeze(next);
    for (const listener of listeners) {
      listener();
    }
  };

  const stopTicker = () => {
    if (tickerId !== null) {
      clearIntervalImpl(tickerId);
      tickerId = null;
    }
  };

  const clearGraceTimer = () => {
    if (consumerGraceTimer !== null) {
      clearTimeoutImpl(consumerGraceTimer);
      consumerGraceTimer = null;
    }
  };

  const handleOnlineEvent = () => {
    if (wakeSleepEarly) {
      wakeSleepEarly();
      return;
    }
    if (snapshot.status === "offline" && activeConsumers > 0) {
      void ensureReady({ force: true });
    }
  };

  const handleOfflineEvent = () => {
    if (activeConsumers === 0 && !activeRunAbortController) {
      return;
    }
    stopTicker();
    if (activeRunAbortController) {
      activeRunAbortController.abort();
      activeRunAbortController = null;
    }
    wakeSleepEarly = null;
    activePromise = null;
    emitSnapshot({
      status: "offline",
      attempt: snapshot.attempt,
      maxWindowMs,
      elapsedMs: snapshot.elapsedMs,
      elapsedSeconds: snapshot.elapsedSeconds,
      startedAt: snapshot.startedAt,
      lastErrorStatus: null,
    });
  };

  const handlePageHide = () => {
    cancelActiveRecovery();
  };

  const detachGlobalEvents = () => {
    if (!listenersAttached) return;
    listenersAttached = false;
    removeEventListenerImpl("online", handleOnlineEvent);
    removeEventListenerImpl("offline", handleOfflineEvent);
    removeEventListenerImpl("pagehide", handlePageHide);
  };

  const attachGlobalEvents = () => {
    if (listenersAttached) return;
    listenersAttached = true;
    addEventListenerImpl("online", handleOnlineEvent);
    addEventListenerImpl("offline", handleOfflineEvent);
    addEventListenerImpl("pagehide", handlePageHide);
  };

  function sleepWithInterrupt(ms: number, runSignal: AbortSignal): Promise<boolean> {
    if (runSignal.aborted) {
      return Promise.resolve(false);
    }
    if (ms <= 0) {
      return Promise.resolve(true);
    }

    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (timer !== null) {
          clearTimeoutImpl(timer);
          timer = null;
        }
        if (wakeSleepEarly === triggerEarly) {
          wakeSleepEarly = null;
        }
        runSignal.removeEventListener("abort", onAbort);
      };

      const finish = (shouldContinue: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(shouldContinue);
      };

      const onAbort = () => finish(false);
      const triggerEarly = () => finish(true);

      wakeSleepEarly = triggerEarly;
      runSignal.addEventListener("abort", onAbort, { once: true });
      timer = setTimeoutImpl(() => finish(true), ms);
    });
  }

  function cancelActiveRecovery() {
    clearGraceTimer();
    stopTicker();
    detachGlobalEvents();
    if (activeRunAbortController) {
      activeRunAbortController.abort();
      activeRunAbortController = null;
    }
    wakeSleepEarly = null;
    activePromise = null;
    consumersAttachedDuringRun = false;
    if (snapshot.status === "connecting" || snapshot.status === "offline") {
      emitSnapshot(initialSnapshot);
    }
  }

  function maybeScheduleAbortIfUnobserved() {
    if (!activeRunAbortController) {
      return;
    }
    if (activeSignalWaiters > 0) {
      return;
    }
    if (!consumersAttachedDuringRun || activeConsumers > 0) {
      return;
    }
    clearGraceTimer();
    consumerGraceTimer = setTimeoutImpl(() => {
      consumerGraceTimer = null;
      if (activeSignalWaiters === 0 && activeConsumers === 0 && consumersAttachedDuringRun) {
        cancelActiveRecovery();
      }
    }, consumerGraceMs);
  }

  async function runRecoveryLoop(runController: AbortController): Promise<boolean> {
    const startedAt = nowFn();
    const deadline = startedAt + maxWindowMs;
    const runSignal = runController.signal;
    consumersAttachedDuringRun = activeConsumers > 0;

    attachGlobalEvents();

    if (!isOnlineFn()) {
      emitSnapshot({
        status: "offline",
        attempt: 0,
        maxWindowMs,
        elapsedMs: 0,
        elapsedSeconds: 0,
        startedAt: null,
        lastErrorStatus: null,
      });
      if (activeRunAbortController === runController) {
        activeRunAbortController = null;
      }
      activePromise = null;
      return false;
    }

    const updateElapsed = (overrides?: Partial<BackendWakeState>) => {
      const elapsedMs = Math.max(0, nowFn() - startedAt);
      emitSnapshot({
        ...snapshot,
        elapsedMs,
        elapsedSeconds: Math.floor(elapsedMs / 1000),
        ...overrides,
      });
    };

    emitSnapshot({
      status: "connecting",
      attempt: 1,
      maxWindowMs,
      elapsedMs: 0,
      elapsedSeconds: 0,
      startedAt,
      lastErrorStatus: null,
    });

    tickerId = setIntervalImpl(() => {
      if (runSignal.aborted || snapshot.status !== "connecting") {
        stopTicker();
        return;
      }
      updateElapsed();
    }, 1000);

    try {
      let attempt = 0;

      while (!runSignal.aborted) {
        attempt += 1;
        updateElapsed({
          status: "connecting",
          attempt,
        });

        let lastErr: unknown = null;
        try {
          const result = await deps.probe(runSignal);
          if (runSignal.aborted) {
            return false;
          }
          if (result && result.status === "ready") {
            const elapsedMs = Math.max(0, nowFn() - startedAt);
            emitSnapshot({
              status: "ready",
              attempt,
              maxWindowMs,
              elapsedMs,
              elapsedSeconds: Math.floor(elapsedMs / 1000),
              startedAt,
              lastErrorStatus: null,
            });
            return true;
          }
        } catch (err) {
          if (runSignal.aborted) {
            return false;
          }
          lastErr = err;
        }

        const httpStatus = extractStatusFn(lastErr);
        const transient = lastErr === null || isTransientFn(lastErr);
        const elapsedMs = Math.max(0, nowFn() - startedAt);
        const remainingMs = deadline - nowFn();

        if (!isOnlineFn()) {
          emitSnapshot({
            status: "offline",
            attempt,
            maxWindowMs,
            elapsedMs,
            elapsedSeconds: Math.floor(elapsedMs / 1000),
            startedAt,
            lastErrorStatus: null,
          });
          return false;
        }

        if (!transient && httpStatus !== null && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408) {
          // Unexpected non-transient client/auth error on /api/ready
          emitSnapshot({
            status: "unavailable",
            attempt,
            maxWindowMs,
            elapsedMs,
            elapsedSeconds: Math.floor(elapsedMs / 1000),
            startedAt,
            lastErrorStatus: httpStatus,
          });
          return false;
        }

        updateElapsed({
          lastErrorStatus: httpStatus ?? snapshot.lastErrorStatus,
        });

        if (remainingMs <= 300) {
          break;
        }

        const rawDelay = computeJitteredBackoffDelay(
          attempt - 1,
          backoffSchedule,
          jitterFraction,
          randomFn(),
        );
        // Reserve a slim margin before deadline so the final probe executes inside 120s.
        const boundedDelay = Math.min(rawDelay, Math.max(0, remainingMs - 250));
        if (boundedDelay <= 50) {
          break;
        }

        const shouldContinue = await sleepWithInterrupt(boundedDelay, runSignal);
        if (!shouldContinue || runSignal.aborted) {
          return false;
        }
      }

      if (runSignal.aborted) {
        return false;
      }

      const finalElapsedMs = Math.max(0, nowFn() - startedAt);
      emitSnapshot({
        status: "unavailable",
        attempt: snapshot.attempt,
        maxWindowMs,
        elapsedMs: finalElapsedMs,
        elapsedSeconds: Math.floor(finalElapsedMs / 1000),
        startedAt,
        lastErrorStatus: snapshot.lastErrorStatus,
      });
      return false;
    } finally {
      stopTicker();
      if (activeConsumers === 0) {
        detachGlobalEvents();
      }
      if (activeRunAbortController === runController) {
        activeRunAbortController = null;
      }
    }
  }

  function awaitWithCallerSignal(
    sharedPromise: Promise<boolean>,
    callerSignal?: AbortSignal,
  ): Promise<boolean> {
    if (!callerSignal) {
      return sharedPromise;
    }

    if (callerSignal.aborted) {
      return Promise.resolve(false);
    }

    activeSignalWaiters += 1;
    clearGraceTimer();

    return new Promise<boolean>((resolve) => {
      let settled = false;

      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        callerSignal.removeEventListener("abort", onCallerAbort);
        activeSignalWaiters = Math.max(0, activeSignalWaiters - 1);
        maybeScheduleAbortIfUnobserved();
        resolve(value);
      };

      const onCallerAbort = () => finish(false);
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });

      sharedPromise.then(
        (result) => finish(result),
        () => finish(false),
      );
    });
  }

  function ensureReady(options: EnsureReadyOptions = {}): Promise<boolean> {
    if (options.signal?.aborted) {
      return Promise.resolve(false);
    }

    clearGraceTimer();

    if (activePromise) {
      return awaitWithCallerSignal(activePromise, options.signal);
    }

    if (snapshot.status === "ready" && !options.force) {
      return Promise.resolve(true);
    }

    const controller = new AbortController();
    activeRunAbortController = controller;
    let loopSettled = false;
    const sharedPromise = runRecoveryLoop(controller).finally(() => {
      loopSettled = true;
      if (activePromise === sharedPromise) {
        activePromise = null;
      }
    });
    if (!loopSettled) {
      activePromise = sharedPromise;
    }
    return awaitWithCallerSignal(sharedPromise, options.signal);
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initialSnapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    retainConsumer: () => {
      activeConsumers += 1;
      attachGlobalEvents();
      if (activeRunAbortController) {
        consumersAttachedDuringRun = true;
      }
      clearGraceTimer();
      return () => {
        activeConsumers = Math.max(0, activeConsumers - 1);
        if (activeConsumers === 0 && !activeRunAbortController) {
          detachGlobalEvents();
        }
        maybeScheduleAbortIfUnobserved();
      };
    },
    initiateInitialCheck: () => {
      if (initialCheckTriggered && snapshot.status !== "idle") {
        if (activePromise) {
          return activePromise;
        }
        return Promise.resolve(snapshot.status === "ready");
      }
      initialCheckTriggered = true;
      return ensureReady({ force: false });
    },
    ensureReady,
    retry: () => ensureReady({ force: true }),
    markReady: () => {
      if (snapshot.status === "ready") return;
      clearGraceTimer();
      stopTicker();
      if (activeConsumers === 0) {
        detachGlobalEvents();
      }
      if (activeRunAbortController) {
        activeRunAbortController.abort();
        activeRunAbortController = null;
      }
      activePromise = null;
      initialCheckTriggered = true;
      emitSnapshot({
        status: "ready",
        attempt: Math.max(1, snapshot.attempt),
        maxWindowMs,
        elapsedMs: snapshot.elapsedMs,
        elapsedSeconds: snapshot.elapsedSeconds,
        startedAt: snapshot.startedAt,
        lastErrorStatus: null,
      });
    },
    cancelActiveRecovery,
    notifyNetworkOnline: () => {
      handleOnlineEvent();
    },
    notifyNetworkOffline: () => {
      handleOfflineEvent();
    },
    resetForTests: () => {
      cancelActiveRecovery();
      activeConsumers = 0;
      activeSignalWaiters = 0;
      consumersAttachedDuringRun = false;
      initialCheckTriggered = false;
      emitSnapshot(initialSnapshot);
    },
  };
}
