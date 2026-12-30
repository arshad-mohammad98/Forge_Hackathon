/**
 * Memory-only, session-scoped GET deduplication and short-TTL response cache.
 *
 * Security & privacy invariants:
 * - Never writes anything to localStorage, sessionStorage, or cookies.
 * - All keys are scoped to an explicit `sessionScope` (userId:role:demoEpoch:institutionId).
 * - Cleared immediately on logout, account erasure, consent withdrawal, role switch,
 *   demo workspace reset/exit, or auth failure.
 */

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const DEFAULT_TTL_MS = 10_000;
const MAX_CACHE_ENTRIES = 64;

let currentScope = "anon";
const valueCache = new Map<string, CacheEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

function scopedKey(key: string): string {
  return `${currentScope}::${key}`;
}

export function setSessionReadCacheScope(scope: string): void {
  const normalized = scope.trim() || "anon";
  if (normalized === currentScope) {
    return;
  }
  currentScope = normalized;
  valueCache.clear();
  inflightRequests.clear();
}

export function clearSessionReadCache(): void {
  valueCache.clear();
  inflightRequests.clear();
}

export function invalidateSessionCachePrefix(prefix: string): void {
  const fullPrefix = `${currentScope}::${prefix}`;
  for (const k of Array.from(valueCache.keys())) {
    if (k.startsWith(fullPrefix)) {
      valueCache.delete(k);
    }
  }
  for (const k of Array.from(inflightRequests.keys())) {
    if (k.startsWith(fullPrefix)) {
      inflightRequests.delete(k);
    }
  }
}

function pruneIfNeeded(now: number): void {
  if (valueCache.size < MAX_CACHE_ENTRIES) {
    return;
  }
  for (const [k, entry] of valueCache.entries()) {
    if (entry.expiresAt <= now) {
      valueCache.delete(k);
    }
  }
  if (valueCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = valueCache.keys().next().value;
    if (oldest !== undefined) {
      valueCache.delete(oldest);
    }
  }
}

/**
 * Coalesce concurrent identical reads and optionally reuse a fresh short-TTL response.
 * Caller `signal` only cancels the caller's wait without aborting sibling subscribers.
 */
export async function cachedSessionRead<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: { ttlMs?: number; bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<T> {
  if (options.signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }

  const fullKey = scopedKey(key);
  const now = Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;

  if (!options.bypassCache && ttlMs > 0) {
    const hit = valueCache.get(fullKey);
    if (hit && hit.expiresAt > now) {
      return hit.value as T;
    }
    if (hit) {
      valueCache.delete(fullKey);
    }
  }

  let sharedPromise = inflightRequests.get(fullKey) as Promise<T> | undefined;
  if (!sharedPromise) {
    const scopeAtStart = currentScope;
    sharedPromise = fetcher()
      .then((res) => {
        if (currentScope === scopeAtStart && ttlMs > 0) {
          const ts = Date.now();
          pruneIfNeeded(ts);
          valueCache.set(fullKey, {
            expiresAt: ts + ttlMs,
            value: res,
          });
        }
        return res;
      })
      .finally(() => {
        inflightRequests.delete(fullKey);
      });
    inflightRequests.set(fullKey, sharedPromise);
  }

  const callerSignal = options.signal;
  if (!callerSignal) {
    return sharedPromise;
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    if (callerSignal.aborted) {
      onAbort();
      return;
    }
    callerSignal.addEventListener("abort", onAbort, { once: true });
    sharedPromise.then(
      (res) => {
        callerSignal.removeEventListener("abort", onAbort);
        resolve(res);
      },
      (err) => {
        callerSignal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}
