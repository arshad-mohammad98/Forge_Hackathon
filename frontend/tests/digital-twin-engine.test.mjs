/**
 * Deterministic unit tests for Module M8 Campus Digital Twin simulation engine.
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

function loadTsModule(relPath) {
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
    if (specifier.startsWith(".")) {
      const resolvedBase = path.resolve(path.dirname(absPath), specifier);
      const candidates = [`${resolvedBase}.ts`, `${resolvedBase}.tsx`];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          return loadTsModule(path.relative(FRONTEND_ROOT, candidate));
        }
      }
    }
    return require(specifier);
  };

  const fn = new Function("require", "module", "exports", outputText);
  fn(localRequire, mod, mod.exports);
  return mod.exports;
}

const scenariosMod = loadTsModule("src/lib/digital-twin/scenarios.ts");
const engineMod = loadTsModule("src/lib/digital-twin/engine.ts");

test("Campus inventory has 9 fictional nodes and >= 5 disruption scenarios", () => {
  assert.equal(scenariosMod.CAMPUS_FACILITIES.length, 9);
  assert.ok(scenariosMod.SCENARIO_SELECTION_ORDER.length >= 6);
  const disruptionCount = scenariosMod.SCENARIO_SELECTION_ORDER.filter(
    (k) => k !== "normal_baseline",
  ).length;
  assert.ok(disruptionCount >= 5);
});

test("evaluateSimulationFrame is deterministic and stays cleanly bounded on out-of-range steps", () => {
  const a1 = engineMod.evaluateSimulationFrame("phishing_awareness", 3, {
    phishing_ckpt_1: "phish_1_early_advisory",
  });
  const a2 = engineMod.evaluateSimulationFrame("phishing_awareness", 3, {
    phishing_ckpt_1: "phish_1_early_advisory",
  });
  assert.deepEqual(a1.metrics, a2.metrics);
  assert.equal(a1.activeDecisionTag, "proactive");

  const neg = engineMod.evaluateSimulationFrame("portal_unavailability", -10, {});
  assert.equal(neg.currentStepIndex, 0);
  assert.equal(neg.metrics.campusHealthPct, 100);

  const big = engineMod.evaluateSimulationFrame("portal_unavailability", 999, {});
  assert.equal(big.currentStepIndex, 6);
  assert.ok(big.metrics.campusHealthPct >= 0 && big.metrics.campusHealthPct <= 100);
  assert.ok(big.metrics.continuityScore >= 0 && big.metrics.continuityScore <= 100);
});

test("Auto-pause checkpoints fire reliably and proactive choices beat delayed baseline", () => {
  const step0 = engineMod.evaluateSimulationFrame("phishing_awareness", 0, {});
  assert.equal(step0.metrics.isNeutralBaseline, true);
  assert.equal(step0.metrics.campusHealthPct, 100);
  assert.equal(step0.metrics.serviceAvailabilityPct, 100);
  assert.equal(step0.metrics.continuityScore, 100);
  assert.equal(step0.metrics.decisionBonusPoints, step0.metrics.decisionBonusMax);
  assert.equal(step0.metrics.disruptionDurationMinutes, 0);

  const frameAtCkpt = engineMod.evaluateSimulationFrame("exam_disruption", 2, {});
  assert.ok(frameAtCkpt.pendingCheckpoint !== null);
  assert.equal(frameAtCkpt.pendingCheckpoint.id, "exam_ckpt_1");
  assert.ok(
    frameAtCkpt.metrics.disruptionDurationMinutes <=
      frameAtCkpt.metrics.elapsedSimulationMinutes,
  );

  const resolvedFrame = engineMod.evaluateSimulationFrame("exam_disruption", 2, {
    exam_ckpt_1: "exam_1_offline_packs",
  });
  assert.equal(resolvedFrame.pendingCheckpoint, null);

  const proactiveComp = engineMod.computeOutcomeComparison("exam_disruption", {
    exam_ckpt_1: "exam_1_offline_packs",
    exam_ckpt_2: "exam_2_midday_bulletin",
  });
  const delayedMap = engineMod.buildBaselineChoiceMap(
    engineMod.getScenarioDefinition("exam_disruption"),
  );
  const delayedComp = engineMod.computeOutcomeComparison("exam_disruption", delayedMap);

  assert.ok(proactiveComp.recoveryMinutesSaved > 0);
  assert.ok(proactiveComp.affectedUsersReduced > 0);
  assert.ok(proactiveComp.continuityGainPoints > 0);
  assert.ok(proactiveComp.healthGainPercentagePoints > 0);
  assert.ok(proactiveComp.series.every((pt, idx, arr) => idx === 0 || pt.elapsedMinutes > arr[idx - 1].elapsedMinutes));
  assert.equal(delayedComp.recoveryMinutesSaved, 0);
  assert.equal(delayedComp.continuityGainPoints, 0);
  assert.equal(delayedComp.healthGainPercentagePoints, 0);
});

test("pruneFutureDecisions removes abandoned future decisions on rewind without mutating past ones", () => {
  const initialChoices = {
    phishing_ckpt_1: "phish_1_delay",
    phishing_ckpt_2: "phish_2_queue_only",
  };
  // Rewinding onto step 3 (between ckpt_1 at 2 and ckpt_2 at 4) keeps ckpt_1 and clears ckpt_2
  const midRewind = engineMod.pruneFutureDecisions("phishing_awareness", initialChoices, 3);
  assert.deepEqual(midRewind, { phishing_ckpt_1: "phish_1_delay" });

  // Rewinding back onto step 2 (ckpt_1 itself) or step 1 clears both so judge can decide again
  const earlyRewind = engineMod.pruneFutureDecisions("phishing_awareness", initialChoices, 2);
  assert.deepEqual(earlyRewind, {});
  assert.equal(Object.keys(initialChoices).length, 2);
});

test("Exhaustive decision combinations stay bounded and best path dominates baseline across all scenarios", () => {
  const totalUsers = scenariosMod.CAMPUS_FACILITIES.reduce(
    (acc, node) => acc + node.fictionalUsersCount,
    0,
  );

  for (const key of scenariosMod.SCENARIO_SELECTION_ORDER) {
    const scenario = scenariosMod.DIGITAL_TWIN_SCENARIOS[key];
    if (scenario.checkpoints.length === 0) continue;

    const combinations = [];
    const enumerate = (idx, acc) => {
      if (idx === scenario.checkpoints.length) {
        combinations.push({ ...acc });
        return;
      }
      const ckpt = scenario.checkpoints[idx];
      for (const opt of ckpt.options) {
        enumerate(idx + 1, { ...acc, [ckpt.id]: opt.id });
      }
    };
    enumerate(0, {});

    const baselineChoices = engineMod.buildBaselineChoiceMap(scenario);
    const recommendedChoices = engineMod.buildRecommendedChoiceMap(scenario);
    const baseEnd = engineMod.evaluateSimulationFrame(key, scenario.steps.length - 1, baselineChoices);
    const bestEnd = engineMod.evaluateSimulationFrame(key, scenario.steps.length - 1, recommendedChoices);

    assert.ok(bestEnd.metrics.campusHealthPct > baseEnd.metrics.campusHealthPct, `${key} best health > base`);
    assert.ok(bestEnd.metrics.continuityScore > baseEnd.metrics.continuityScore, `${key} best continuity > base`);
    assert.ok(
      bestEnd.metrics.disruptionDurationMinutes < baseEnd.metrics.disruptionDurationMinutes,
      `${key} best duration < base`,
    );

    for (const combo of combinations) {
      for (let stepIdx = 0; stepIdx < scenario.steps.length; stepIdx += 1) {
        const frame = engineMod.evaluateSimulationFrame(key, stepIdx, combo);
        assert.ok(frame.metrics.campusHealthPct >= 0 && frame.metrics.campusHealthPct <= 100);
        assert.ok(frame.metrics.serviceAvailabilityPct >= 0 && frame.metrics.serviceAvailabilityPct <= 100);
        assert.ok(frame.metrics.recoveryProgressPct >= 0 && frame.metrics.recoveryProgressPct <= 100);
        assert.ok(frame.metrics.continuityScore >= 0 && frame.metrics.continuityScore <= 100);
        assert.ok(frame.metrics.affectedFictionalUsers >= 0 && frame.metrics.affectedFictionalUsers <= totalUsers);
        assert.ok(frame.metrics.disruptionDurationMinutes >= 0);
        assert.ok(
          frame.metrics.disruptionDurationMinutes <=
            frame.metrics.elapsedSimulationMinutes,
          `${key} step ${stepIdx}: disruption (${frame.metrics.disruptionDurationMinutes}) > elapsed (${frame.metrics.elapsedSimulationMinutes})`,
        );
      }
      const finalFrame = engineMod.evaluateSimulationFrame(key, scenario.steps.length - 1, combo);
      assert.ok(
        finalFrame.metrics.continuityScore >= baseEnd.metrics.continuityScore,
        `${key} combo continuity (${finalFrame.metrics.continuityScore}) >= delayed (${baseEnd.metrics.continuityScore})`,
      );
    }
  }
});

test("normal_baseline maintains zero disruption and 100 continuity health", () => {
  const frame = engineMod.evaluateSimulationFrame("normal_baseline", 3, {});
  assert.equal(frame.metrics.affectedFictionalUsers, 0);
  assert.equal(frame.metrics.disruptionDurationMinutes, 0);
  assert.equal(frame.metrics.campusHealthPct, 100);
  assert.equal(frame.metrics.serviceAvailabilityPct, 100);
  assert.equal(frame.metrics.continuityScore, 100);
  assert.equal(frame.pendingCheckpoint, null);
});
