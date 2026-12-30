/**
 * Cold-start recovery & readiness simulation suite for CampusGuard frontend.
 * Transpiles real TypeScript source modules via local `typescript` compiler so
 * tests execute against actual `src/lib/api.ts`, `readiness-core.ts`, and `readiness.ts`.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, "..");

function loadTsModule(relPath, customMocks = {}) {
  const absPath = path.join(FRONTEND_ROOT, relPath);
  const source = fs.readFileSync(absPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const localRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(customMocks, specifier)) {
      return customMocks[specifier];
    }
    if (specifier.startsWith(".")) {
      const resolvedBase = path.resolve(path.dirname(absPath), specifier);
      const candidates = [
        `${resolvedBase}.ts`,
        `${resolvedBase}.tsx`,
        path.join(resolvedBase, "index.ts"),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          const relFromRoot = path.relative(FRONTEND_ROOT, candidate);
          return loadTsModule(relFromRoot, customMocks);
        }
      }
    }
    return require(specifier);
  };

  const fn = new Function("exports", "require", "module", "__filename", "__dirname", outputText);
  fn(mod.exports, localRequire, mod, absPath, path.dirname(absPath));
  return mod.exports;
}

class FakeClock {
  constructor(startMs = 1_700_000_000_000) {
    this.nowMs = startMs;
    this.nextId = 1;
    this.timers = new Map();
    this.events = new Map();
  }

  now = () => this.nowMs;

  setTimeoutFn = (cb, ms = 0) => {
    const id = this.nextId++;
    this.timers.set(id, {
      cb,
      runAt: this.nowMs + Math.max(0, ms),
      interval: null,
    });
    return id;
  };

  clearTimeoutFn = (id) => {
    this.timers.delete(id);
  };

  setIntervalFn = (cb, ms = 1000) => {
    const id = this.nextId++;
    const step = Math.max(1, ms);
    this.timers.set(id, {
      cb,
      runAt: this.nowMs + step,
      interval: step,
    });
    return id;
  };

  clearIntervalFn = (id) => {
    this.timers.delete(id);
  };

  addEventListenerFn = (type, listener) => {
    if (!this.events.has(type)) this.events.set(type, new Set());
    this.events.get(type).add(listener);
  };

  removeEventListenerFn = (type, listener) => {
    this.events.get(type)?.delete(listener);
  };

  dispatchEvent(type) {
    const set = this.events.get(type);
    if (!set) return;
    for (const listener of Array.from(set)) {
      listener();
    }
  }

  async flushMicrotasks() {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  }

  async advanceBy(ms) {
    const target = this.nowMs + ms;
    while (true) {
      let nextEntry = null;
      for (const [id, entry] of this.timers.entries()) {
        if (entry.runAt <= target && (!nextEntry || entry.runAt < nextEntry[1].runAt)) {
          nextEntry = [id, entry];
        }
      }
      if (!nextEntry) {
        this.nowMs = target;
        await this.flushMicrotasks();
        return;
      }
      const [id, entry] = nextEntry;
      this.nowMs = Math.max(this.nowMs, entry.runAt);
      if (entry.interval !== null) {
        entry.runAt = this.nowMs + entry.interval;
      } else {
        this.timers.delete(id);
      }
      entry.cb();
      await this.flushMicrotasks();
    }
  }

  async runUntil(predicate, maxAdvanceMs = 200_000, stepMs = 250) {
    let advanced = 0;
    await this.flushMicrotasks();
    while (!predicate() && advanced < maxAdvanceMs) {
      await this.advanceBy(stepMs);
      advanced += stepMs;
    }
  }

  activeTimerCount() {
    return this.timers.size;
  }
}

const readinessCore = loadTsModule("src/lib/api/readiness-core.ts");
const apiMod = loadTsModule("src/lib/api.ts");

function makeHttpError(status, detail = "Bad Gateway") {
  return new apiMod.ApiError(status, detail, {}, undefined, status >= 500 || status === 408);
}

for (const startupDelayMs of [5_000, 15_000, 30_000, 45_000, 60_000, 90_000]) {
  test(`simulates ${startupDelayMs / 1000}s Render cold startup and auto-clears on ready`, async () => {
    const clock = new FakeClock();
    const startAt = clock.now();
    let probeCalls = 0;
    const observedStatuses = [];

    const coordinator = readinessCore.createReadinessCoordinator({
      now: clock.now,
      random: () => 0.5, // zero jitter offset -> deterministic schedule
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
      addEventListenerFn: clock.addEventListenerFn,
      removeEventListenerFn: clock.removeEventListenerFn,
      isTransientError: apiMod.isTransientError,
      extractHttpStatus: (err) => (err instanceof apiMod.ApiError ? err.status : null),
      probe: async () => {
        probeCalls += 1;
        const elapsed = clock.now() - startAt;
        if (elapsed < startupDelayMs) {
          throw makeHttpError(502);
        }
        return { status: "ready" };
      },
    });

    const release = coordinator.retainConsumer();
    coordinator.subscribe(() => {
      observedStatuses.push(coordinator.getSnapshot().status);
    });

    let settled = null;
    const runPromise = coordinator.ensureReady({ force: true }).then((ok) => {
      settled = ok;
      return ok;
    });

    await clock.runUntil(() => settled !== null, startupDelayMs + 25_000, 250);
    assert.equal(await runPromise, true);

    const finalSnap = coordinator.getSnapshot();
    assert.equal(finalSnap.status, "ready");
    assert.ok(finalSnap.elapsedMs >= startupDelayMs);
    assert.ok(finalSnap.elapsedMs <= startupDelayMs + 16_000);
    assert.ok(observedStatuses.includes("connecting"));
    assert.equal(observedStatuses[observedStatuses.length - 1], "ready");

    // Advance 60 seconds after becoming ready -> ZERO keep-alive probes should fire.
    const callsAtReady = probeCalls;
    await clock.advanceBy(60_000);
    assert.equal(probeCalls, callsAtReady, "must not emit background keep-alive pings");
    release();
    await clock.advanceBy(1000);
    assert.equal(clock.activeTimerCount(), 0);
  });
}

test("deduplicates concurrent components and recovers after repeated 502 responses", async () => {
  const clock = new FakeClock();
  let probeCalls = 0;

  const coordinator = readinessCore.createReadinessCoordinator({
    now: clock.now,
    random: () => 0.25,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
    addEventListenerFn: clock.addEventListenerFn,
    removeEventListenerFn: clock.removeEventListenerFn,
    isTransientError: apiMod.isTransientError,
    extractHttpStatus: (err) => (err instanceof apiMod.ApiError ? err.status : null),
    probe: async () => {
      probeCalls += 1;
      if (probeCalls <= 4) {
        throw makeHttpError(502);
      }
      return { status: "ready" };
    },
  });

  const release = coordinator.retainConsumer();

  // Simulate Landing + Login + Register + Evaluation + Demo calling simultaneously
  const results = [];
  const p1 = coordinator.initiateInitialCheck().then((r) => results.push(r));
  const p2 = coordinator.initiateInitialCheck().then((r) => results.push(r));
  const p3 = coordinator.ensureReady().then((r) => results.push(r));
  const p4 = coordinator.ensureReady().then((r) => results.push(r));
  const p5 = coordinator.ensureReady().then((r) => results.push(r));

  await clock.runUntil(() => results.length === 5, 30_000, 100);
  await Promise.all([p1, p2, p3, p4, p5]);

  assert.deepEqual(results, [true, true, true, true, true]);
  assert.equal(probeCalls, 5, "only 5 total sequential probes (no parallel duplicate storms)");
  assert.equal(coordinator.getSnapshot().status, "ready");
  release();
});

test("stops at 120-second ceiling for permanent outage and supports manual retry", async () => {
  const clock = new FakeClock();
  let serverUp = false;
  let probeCalls = 0;

  const coordinator = readinessCore.createReadinessCoordinator({
    now: clock.now,
    random: () => 0.5,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
    addEventListenerFn: clock.addEventListenerFn,
    removeEventListenerFn: clock.removeEventListenerFn,
    isTransientError: apiMod.isTransientError,
    extractHttpStatus: (err) => (err instanceof apiMod.ApiError ? err.status : null),
    probe: async () => {
      probeCalls += 1;
      if (!serverUp) {
        throw makeHttpError(503);
      }
      return { status: "ready" };
    },
  });

  const release = coordinator.retainConsumer();
  let firstOutcome = null;
  coordinator.ensureReady({ force: true }).then((ok) => {
    firstOutcome = ok;
  });

  await clock.runUntil(() => firstOutcome !== null, 130_000, 250);
  assert.equal(firstOutcome, false);

  const timedOutSnap = coordinator.getSnapshot();
  assert.equal(timedOutSnap.status, "unavailable");
  assert.ok(timedOutSnap.elapsedMs <= 120_500);
  assert.ok(timedOutSnap.elapsedSeconds >= 100);

  // Confirm no background polling continues after timeout
  const probesAfterTimeout = probeCalls;
  await clock.advanceBy(30_000);
  assert.equal(probeCalls, probesAfterTimeout);

  // Manual retry once backend recovers
  serverUp = true;
  let retryOutcome = null;
  coordinator.retry().then((ok) => {
    retryOutcome = ok;
  });
  await clock.runUntil(() => retryOutcome !== null, 5_000, 50);
  assert.equal(retryOutcome, true);
  assert.equal(coordinator.getSnapshot().status, "ready");
  release();
});

test("distinguishes invalid credentials (401/403) and caller AbortError from backend unavailability", () => {
  const err401 = new apiMod.ApiError(401, "Invalid email or password", {}, undefined, false);
  const err403 = new apiMod.ApiError(403, "Account pending approval", {}, undefined, false);
  const err502 = new apiMod.ApiError(502, "Bad Gateway", {}, undefined, true);
  const err504 = new apiMod.ApiError(504, "Gateway Timeout", {}, undefined, true);
  const callerAbort = new DOMException("The user aborted a request.", "AbortError");
  const timeoutErr = new DOMException("Signal timed out.", "TimeoutError");
  const netErr = new TypeError("Failed to fetch");

  assert.equal(apiMod.isTransientError(err401), false);
  assert.equal(apiMod.isTransientError(err403), false);
  assert.equal(apiMod.isTransientError(callerAbort), false);
  assert.equal(apiMod.isTransientError(err502), true);
  assert.equal(apiMod.isTransientError(err504), true);
  assert.equal(apiMod.isTransientError(timeoutErr), true);
  assert.equal(apiMod.isTransientError(netErr), true);
});

test("accelerates recovery on mobile network online event and stops retries when user leaves", async () => {
  const clock = new FakeClock();
  let networkRestored = false;
  let probeCalls = 0;

  const coordinator = readinessCore.createReadinessCoordinator({
    now: clock.now,
    random: () => 0.5,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
    addEventListenerFn: clock.addEventListenerFn,
    removeEventListenerFn: clock.removeEventListenerFn,
    isTransientError: () => true,
    probe: async () => {
      probeCalls += 1;
      if (!networkRestored) {
        throw new TypeError("Failed to fetch");
      }
      return { status: "ready" };
    },
  });

  const release = coordinator.retainConsumer();
  let done = null;
  coordinator.ensureReady({ force: true }).then((ok) => {
    done = ok;
  });

  // Advance through first ~5 attempts (~16s) so backoff is now multi-second
  await clock.advanceBy(18_000);
  assert.equal(coordinator.getSnapshot().status, "connecting");
  const callsBeforeReconnect = probeCalls;

  // Mobile connectivity drops and immediately returns -> dispatch `online`
  networkRestored = true;
  clock.dispatchEvent("online");
  await clock.advanceBy(50);

  assert.equal(done, true);
  assert.equal(coordinator.getSnapshot().status, "ready");
  assert.equal(probeCalls, callsBeforeReconnect + 1);
  release();

  // Verify stopping retries when user leaves page (unmount / pagehide)
  networkRestored = false;
  const release2 = coordinator.retainConsumer();
  let cancelledResult = null;
  coordinator.ensureReady({ force: true }).then((ok) => {
    cancelledResult = ok;
  });
  await clock.advanceBy(100);
  const probesBeforeLeave = probeCalls;

  release2();
  await clock.advanceBy(500); // > consumerGraceMs (350ms)
  assert.equal(cancelledResult, false);
  await clock.advanceBy(30_000);
  assert.equal(probeCalls, probesBeforeLeave, "retries must stop after user leaves");
});

test("fetchWithColdStartRecovery retries idempotent GET once and never swallows mutation safety", async () => {
  const clock = new FakeClock();
  let attempts = 0;
  let backendHealthy = false;

  const readinessModule = loadTsModule("src/lib/api/readiness.ts", {
    "../api": {
      ApiError: apiMod.ApiError,
      isTransientError: apiMod.isTransientError,
      getBackendReadiness: async () => {
        if (!backendHealthy) {
          throw makeHttpError(502);
        }
        return { status: "ready" };
      },
    },
    "./readiness-core": {
      ...readinessCore,
      createReadinessCoordinator: (cfg) =>
        readinessCore.createReadinessCoordinator({
          ...cfg,
          now: clock.now,
          random: () => 0.5,
          setTimeoutFn: clock.setTimeoutFn,
          clearTimeoutFn: clock.clearTimeoutFn,
          setIntervalFn: clock.setIntervalFn,
          clearIntervalFn: clock.clearIntervalFn,
          addEventListenerFn: clock.addEventListenerFn,
          removeEventListenerFn: clock.removeEventListenerFn,
        }),
    },
  });

  setTimeout(() => {
    backendHealthy = true;
    void clock.advanceBy(5_000);
  }, 10);

  let outcome = null;
  const p = readinessModule
    .fetchWithColdStartRecovery(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw makeHttpError(502);
      }
      return { institutions: ["AU", "SU"] };
    })
    .then((res) => {
      outcome = res;
    });

  await clock.runUntil(() => outcome !== null, 20_000, 100);
  await p;
  assert.deepEqual(outcome, { institutions: ["AU", "SU"] });
  assert.equal(attempts, 2);
});

test("single demo start waits on readiness without duplicate POST mutations when waking", async () => {
  const clock = new FakeClock();
  const startAt = clock.now();
  let demoStartPosts = 0;

  const coordinator = readinessCore.createReadinessCoordinator({
    now: clock.now,
    random: () => 0.5,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
    addEventListenerFn: clock.addEventListenerFn,
    removeEventListenerFn: clock.removeEventListenerFn,
    isTransientError: apiMod.isTransientError,
    extractHttpStatus: (err) => (err instanceof apiMod.ApiError ? err.status : null),
    probe: async () => {
      if (clock.now() - startAt < 45_000) {
        throw makeHttpError(502);
      }
      return { status: "ready" };
    },
  });

  const release = coordinator.retainConsumer();
  let clickLocked = false;
  let workspaceResult = null;
  async function simulateSingleClickDemoStart() {
    if (clickLocked) return;
    clickLocked = true;
    const ok = await coordinator.ensureReady();
    if (!ok) return;
    demoStartPosts += 1;
    workspaceResult = { workspace_id: "ws-isolated-1", posts: demoStartPosts };
  }

  const launchPromise = simulateSingleClickDemoStart();
  // Repeated second click while preparing must remain ignored cleanly
  await simulateSingleClickDemoStart();
  await clock.runUntil(() => workspaceResult !== null, 60_000, 250);
  await launchPromise;

  assert.equal(demoStartPosts, 1, "only one workspace POST fires after readiness");
  assert.equal(workspaceResult.workspace_id, "ws-isolated-1");
  release();
});

test("enters offline state cleanly and auto-recovers when browser connectivity returns", async () => {
  const clock = new FakeClock();
  let online = false;
  let probes = 0;

  const coordinator = readinessCore.createReadinessCoordinator({
    now: clock.now,
    random: () => 0.5,
    isOnlineFn: () => online,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
    addEventListenerFn: clock.addEventListenerFn,
    removeEventListenerFn: clock.removeEventListenerFn,
    isTransientError: apiMod.isTransientError,
    extractHttpStatus: (err) => (err instanceof apiMod.ApiError ? err.status : null),
    probe: async () => {
      probes += 1;
      return { status: "ready" };
    },
  });

  const release = coordinator.retainConsumer();
  const initialOk = await coordinator.initiateInitialCheck();
  assert.equal(initialOk, false);
  assert.equal(coordinator.getSnapshot().status, "offline");
  assert.equal(probes, 0, "offline start must not waste probes while offline");

  // Reconnect browser -> automatic retry fires and transitions to ready
  online = true;
  clock.dispatchEvent("online");
  await clock.advanceBy(50);
  assert.equal(coordinator.getSnapshot().status, "ready");
  assert.equal(probes, 1);

  // Even after markReady(), dropping offline while mounted must still transition to offline cleanly
  coordinator.markReady();
  online = false;
  clock.dispatchEvent("offline");
  assert.equal(coordinator.getSnapshot().status, "offline");
  online = true;
  clock.dispatchEvent("online");
  await clock.advanceBy(50);
  assert.equal(coordinator.getSnapshot().status, "ready");
  release();
});

test("handles HTTP 429, 500, 502 and 503 without indefinite loading", async () => {
  const clock = new FakeClock();
  let phaseStatus = 429;
  const statuses = [500, 502, 503, 200];
  let idx = 0;

  const coordinator = readinessCore.createReadinessCoordinator({
    now: clock.now,
    random: () => 0.5,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
    addEventListenerFn: clock.addEventListenerFn,
    removeEventListenerFn: clock.removeEventListenerFn,
    isTransientError: apiMod.isTransientError,
    extractHttpStatus: (err) => (err instanceof apiMod.ApiError ? err.status : null),
    probe: async () => {
      if (phaseStatus === 429) {
        throw makeHttpError(429);
      }
      const next = statuses[Math.min(idx, statuses.length - 1)];
      idx += 1;
      if (next >= 500) {
        throw makeHttpError(next);
      }
      return { status: "ready" };
    },
  });

  const release = coordinator.retainConsumer();
  const limitedOk = await coordinator.initiateInitialCheck();
  assert.equal(limitedOk, false);
  assert.equal(coordinator.getSnapshot().status, "unavailable");
  assert.equal(coordinator.getSnapshot().lastErrorStatus, 429);

  // Switch to transient 500 -> 502 -> 503 -> 200 sequence and retry manually
  phaseStatus = 500;
  let retryOutcome = null;
  const retryPromise = coordinator.retry().then((ok) => {
    retryOutcome = ok;
  });
  await clock.runUntil(() => retryOutcome !== null, 30_000, 100);
  await retryPromise;
  assert.equal(retryOutcome, true);
  assert.equal(coordinator.getSnapshot().status, "ready");
  release();
});

test("isolates independent registration endpoints across cold-start failure states", async () => {
  const clock = new FakeClock();
  let readyOk = true;

  const readinessModule = loadTsModule("src/lib/api/readiness.ts", {
    "../api": {
      ApiError: apiMod.ApiError,
      isTransientError: apiMod.isTransientError,
      getBackendReadiness: async () => {
        if (!readyOk) throw makeHttpError(503);
        return { status: "ready" };
      },
    },
    "./readiness-core": {
      ...readinessCore,
      createReadinessCoordinator: (cfg) =>
        readinessCore.createReadinessCoordinator({
          ...cfg,
          now: clock.now,
          random: () => 0.5,
          setTimeoutFn: clock.setTimeoutFn,
          clearTimeoutFn: clock.clearTimeoutFn,
          setIntervalFn: clock.setIntervalFn,
          clearIntervalFn: clock.clearIntervalFn,
          addEventListenerFn: clock.addEventListenerFn,
          removeEventListenerFn: clock.removeEventListenerFn,
        }),
    },
  });

  const [instSettled, evalSettled] = await Promise.allSettled([
    readinessModule.fetchWithColdStartRecovery(async () => [
      { id: "1", name: "Sample University", code: "SU" },
    ]),
    readinessModule.fetchWithColdStartRecovery(async () => {
      readyOk = true;
      throw makeHttpError(500);
    }),
  ]);

  assert.equal(instSettled.status, "fulfilled");
  assert.equal(instSettled.value.length, 1);
  assert.equal(evalSettled.status, "rejected");
  assert.equal(evalSettled.reason.status, 500);
});

test("LogoutController deduplicates clicks, aborts active signals immediately, and handles errors honestly", async () => {
  const { LogoutController } = loadTsModule("src/lib/logout-controller.ts");
  const ctrl = new LogoutController();

  const signal = ctrl.getSessionSignal();
  assert.equal(signal.aborted, false);

  let releaseRevoke = null;
  let revokeCalls = 0;
  let cancelledReadiness = 0;
  let clearedState = 0;
  let redirectedHome = 0;
  const snapshots = [];

  const first = ctrl.execute({
    requestRevoke: () => {
      revokeCalls += 1;
      return new Promise((resolve, reject) => {
        releaseRevoke = { resolve, reject };
      });
    },
    onCancelReadiness: () => {
      cancelledReadiness += 1;
    },
    onClearClientState: () => {
      clearedState += 1;
    },
    onRedirectHome: () => {
      redirectedHome += 1;
    },
    onStateChange: (snap) => {
      snapshots.push(snap);
    },
  });

  // Immediately aborted pending session requests, cancelled readiness, and masked UI
  assert.equal(signal.aborted, true);
  assert.equal(cancelledReadiness, 1);
  assert.equal(snapshots[0].status, "signing_out");
  assert.equal(revokeCalls, 1);

  // Rapid second click shares the single in-flight request
  const second = ctrl.execute({
    requestRevoke: async () => {
      revokeCalls += 1;
    },
    onCancelReadiness: () => {
      cancelledReadiness += 1;
    },
    onClearClientState: () => {
      clearedState += 1;
    },
    onRedirectHome: () => {
      redirectedHome += 1;
    },
  });

  // Simulate server failure on first attempt: must NOT clear or redirect home falsely
  releaseRevoke.reject(new Error("Upstream gateway 502"));
  const [res1, res2] = await Promise.all([first, second]);
  assert.equal(res1.outcome, "error");
  assert.equal(res2.outcome, "error");
  assert.equal(revokeCalls, 1);
  assert.equal(clearedState, 0);
  assert.equal(redirectedHome, 0);
  assert.equal(ctrl.getSnapshot().status, "error");

  // Retry succeeds cleanly and clears state before redirecting home
  const retryRes = await ctrl.execute({
    requestRevoke: async () => {
      revokeCalls += 1;
    },
    onClearClientState: () => {
      clearedState += 1;
    },
    onRedirectHome: () => {
      redirectedHome += 1;
    },
    onStateChange: (snap) => snapshots.push(snap),
  });
  assert.equal(retryRes.outcome, "redirected");
  assert.equal(revokeCalls, 2);
  assert.equal(clearedState, 1);
  assert.equal(redirectedHome, 1);

  // forceLocalClear resets error and forces home navigation when user confirms
  const ctrl2 = new LogoutController();
  let forcedClear = 0;
  let forcedHome = 0;
  await ctrl2.execute({
    requestRevoke: async () => {
      throw new Error("Offline");
    },
    onClearClientState: () => {
      forcedClear += 1;
    },
    onRedirectHome: () => {
      forcedHome += 1;
    },
  });
  assert.equal(forcedClear, 0);
  ctrl2.forceLocalClear({
    onClearClientState: () => {
      forcedClear += 1;
    },
    onRedirectHome: () => {
      forcedHome += 1;
    },
  });
  assert.equal(forcedClear, 1);
  assert.equal(forcedHome, 1);
  assert.equal(ctrl2.getSnapshot().status, "idle");
});

test("trackVerificationDelivery handles immediate and queued email delivery states accurately", async () => {
  let polledStatusQueue = ["queued", "sent"];
  let throwOnStatus = false;

  const evalMod = loadTsModule("src/lib/api/evaluation.ts", {
    "../api": {
      apiFetch: async () => {
        if (throwOnStatus) {
          throw makeHttpError(404);
        }
        const status = polledStatusQueue.shift() ?? "sent";
        return { status };
      },
    },
  });

  const immediateStages = [];
  const sentStage = await evalMod.trackVerificationDelivery(
    { email_delivery_status: "sent", email_delivery_tracking_id: null },
    (s) => immediateStages.push(s),
  );
  assert.equal(sentStage, "sent");
  assert.deepEqual(immediateStages, ["sent"]);

  const failedImmediate = await evalMod.trackVerificationDelivery(
    { email_delivery_status: "failed", email_delivery_tracking_id: null },
    () => {},
  );
  assert.equal(failedImmediate, "failed");

  const queuedStages = [];
  const queuedToSent = await evalMod.trackVerificationDelivery(
    { email_delivery_status: "queued", email_delivery_tracking_id: "trk-1" },
    (s) => queuedStages.push(s),
  );
  assert.equal(queuedToSent, "sent");
  assert.deepEqual(queuedStages, ["preparing", "sent"]);

  polledStatusQueue = ["failed"];
  const queuedToFailed = await evalMod.trackVerificationDelivery(
    { email_delivery_status: "queued", email_delivery_tracking_id: "trk-2" },
    () => {},
  );
  assert.equal(queuedToFailed, "failed");

  throwOnStatus = true;
  const expiredTracker = await evalMod.trackVerificationDelivery(
    { email_delivery_status: "queued", email_delivery_tracking_id: "trk-gone" },
    () => {},
  );
  assert.equal(expiredTracker, "pending_unknown");
});

test("parseRetryAfterMs and formatApiError surface Retry-After waits without triggering cold start", () => {
  const errMsgMod = loadTsModule("src/lib/api/error-messages.ts", {
    "../api": apiMod,
  });

  assert.equal(apiMod.parseRetryAfterMs("7"), 7_000);
  assert.equal(apiMod.parseRetryAfterMs("999"), 60_000);
  assert.equal(apiMod.parseRetryAfterMs(null), null);

  const err429 = new apiMod.ApiError(
    429,
    "Rate limit exceeded",
    {},
    undefined,
    false,
    { retryAfterMs: 12_000 },
  );
  assert.equal(apiMod.isTransientError(err429), false);
  assert.match(errMsgMod.formatApiError(err429), /wait 12s/i);
});

test("fetchWithColdStartRecovery keeps global UI calm when /api/ready is already healthy", async () => {
  const clock = new FakeClock();
  let operationCalls = 0;
  let readyChecks = 0;
  const seenStatuses = [];

  const readinessModule = loadTsModule("src/lib/api/readiness.ts", {
    "../api": {
      ApiError: apiMod.ApiError,
      isTransientError: apiMod.isTransientError,
      getBackendReadiness: async () => {
        readyChecks += 1;
        return { status: "ready" };
      },
    },
    "./readiness-core": {
      ...readinessCore,
      createReadinessCoordinator: (cfg) =>
        readinessCore.createReadinessCoordinator({
          ...cfg,
          now: clock.now,
          random: () => 0.5,
          setTimeoutFn: clock.setTimeoutFn,
          clearTimeoutFn: clock.clearTimeoutFn,
          setIntervalFn: clock.setIntervalFn,
          clearIntervalFn: clock.clearIntervalFn,
          addEventListenerFn: clock.addEventListenerFn,
          removeEventListenerFn: clock.removeEventListenerFn,
        }),
    },
  });

  const unsub = readinessModule.subscribeReadiness(() => {
    seenStatuses.push(readinessModule.getReadinessSnapshot().status);
  });

  const res = await readinessModule.fetchWithColdStartRecovery(async () => {
    operationCalls += 1;
    if (operationCalls === 1) {
      throw makeHttpError(504, "Request timeout");
    }
    return { ok: true };
  });

  unsub();
  assert.deepEqual(res, { ok: true });
  assert.equal(operationCalls, 2);
  assert.equal(readyChecks, 1);
  assert.equal(
    seenStatuses.includes("connecting"),
    false,
    "single slow endpoint must not flip healthy app back into global waking banner",
  );
});

test("session-cache deduplicates concurrent reads, respects aborts per caller, and clears across roles", async () => {
  const cacheMod = loadTsModule("src/lib/api/session-cache.ts");
  cacheMod.setSessionReadCacheScope("user-a:student:inst-1:1");

  let fetches = 0;
  let releaseFetch = null;
  const ctrlA = new AbortController();
  const ctrlB = new AbortController();

  const pA = cacheMod.cachedSessionRead(
    "dashboard:summary",
    () =>
      new Promise((resolve) => {
        fetches += 1;
        releaseFetch = resolve;
      }),
    { signal: ctrlA.signal, ttlMs: 10_000 },
  );
  const pB = cacheMod.cachedSessionRead(
    "dashboard:summary",
    () => {
      fetches += 1;
      return Promise.resolve({ total: 99 });
    },
    { signal: ctrlB.signal, ttlMs: 10_000 },
  );

  assert.equal(fetches, 1, "concurrent callers must share one in-flight request");
  ctrlA.abort();
  await assert.rejects(pA, { name: "AbortError" });

  releaseFetch({ total: 42 });
  assert.deepEqual(await pB, { total: 42 });

  // Cached hit avoids refetch within same scope
  const hit = await cacheMod.cachedSessionRead(
    "dashboard:summary",
    () => {
      fetches += 1;
      return Promise.resolve({ total: 100 });
    },
    { ttlMs: 10_000 },
  );
  assert.deepEqual(hit, { total: 42 });
  assert.equal(fetches, 1);

  // Scope switch cleanly isolates subsequent roles/users
  cacheMod.setSessionReadCacheScope("user-b:admin:inst-2:2");
  const afterSwitch = await cacheMod.cachedSessionRead(
    "dashboard:summary",
    () => {
      fetches += 1;
      return Promise.resolve({ total: 7 });
    },
    { ttlMs: 10_000 },
  );
  assert.deepEqual(afterSwitch, { total: 7 });
  assert.equal(fetches, 2);

  // Prefix invalidation evicts matching entries immediately on mutation
  cacheMod.invalidateSessionCachePrefix("dashboard:");
  const afterInvalidation = await cacheMod.cachedSessionRead(
    "dashboard:summary",
    () => {
      fetches += 1;
      return Promise.resolve({ total: 8 });
    },
    { ttlMs: 10_000 },
  );
  assert.deepEqual(afterInvalidation, { total: 8 });
  assert.equal(fetches, 3);
});
