/**
 * Regression checks for CampusGuard UI accessibility attributes, pluralization,
 * filtered vs. true empty states, and registration mode microcopy invariants.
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
  const fn = new Function("exports", "require", "module", outputText);
  fn(mod.exports, require, mod);
  return mod.exports;
}

function readFrontendFile(relPath) {
  return fs.readFileSync(path.join(FRONTEND_ROOT, relPath), "utf8");
}

test("pluralWord and pluralCount handle singular, zero, multi-count, and custom plurals", () => {
  const { pluralWord, pluralCount } = loadTsModule("src/lib/format.ts");

  assert.equal(pluralWord(0, "report"), "reports");
  assert.equal(pluralWord(1, "report"), "report");
  assert.equal(pluralWord(5, "report"), "reports");
  assert.equal(pluralWord(1, "entry", "entries"), "entry");
  assert.equal(pluralWord(2, "entry", "entries"), "entries");

  assert.equal(pluralCount(0, "incident"), "0 incidents");
  assert.equal(pluralCount(1, "decided recommendation"), "1 decided recommendation");
  assert.equal(pluralCount(4, "decided recommendation"), "4 decided recommendations");
  assert.equal(pluralCount(1, "entry", "entries"), "1 entry");
  assert.equal(pluralCount(10, "entry", "entries"), "10 entries");
});

test("UI components preserve accessible landmarks, ARIA menu controls, and focus indicators", () => {
  const appShell = readFrontendFile("src/components/app/app-shell.tsx");
  assert.match(appShell, /id="portal-mobile-drawer"/);
  assert.match(appShell, /aria-controls="portal-mobile-drawer"/);
  assert.match(appShell, /id="portal-notifications-popover"/);
  assert.match(appShell, /aria-controls="portal-notifications-popover"/);
  assert.match(appShell, /id="portal-user-menu"/);
  assert.match(appShell, /aria-controls="portal-user-menu"/);
  assert.match(appShell, /role="menuitem"/);

  const demoToolbar = readFrontendFile("src/components/app/demo-toolbar.tsx");
  assert.match(demoToolbar, /aria-controls="demo-mobile-tools"/);
  assert.match(demoToolbar, /id="demo-mobile-tools"/);

  const approvals = readFrontendFile("src/app/app/approvals/page.tsx");
  assert.match(approvals, /role="tablist"/);
  assert.match(approvals, /role="tab"/);
  assert.match(approvals, /aria-selected=\{active\}/);

  const analyst = readFrontendFile("src/app/app/ai-analyst/page.tsx");
  assert.match(analyst, /aria-current=\{active \? "true" : undefined\}/);

  const heatmap = readFrontendFile("src/components/app/analytics/activity-heatmap.tsx");
  assert.match(heatmap, /aria-pressed=\{mobileDay === wd\}/);
});

test("analytics and reporting views avoid awkward (s) literals and distinguish empty states cleanly", () => {
  const heatmap = readFrontendFile("src/components/app/analytics/activity-heatmap.tsx");
  const charts = readFrontendFile("src/components/app/analytics/charts-sections.tsx");
  assert.equal(heatmap.includes("report(s)"), false);
  assert.equal(charts.includes("recommendation(s)"), false);

  const reports = readFrontendFile("src/app/app/reports/page.tsx");
  assert.match(reports, /You have not submitted any security reports yet\./);
  assert.match(reports, /No incident reports match the selected filters\./);

  const incidents = readFrontendFile("src/app/app/incidents/page.tsx");
  assert.match(incidents, /No incidents have been reported for your institution yet\./);
  assert.match(incidents, /No incidents match the selected filters\./);
});

test("registration clarifies Student evaluation scope and preserves non-blocking demo controls", () => {
  const regPage = readFrontendFile("src/app/register/page.tsx");
  const evalForm = readFrontendFile("src/components/register/evaluation-form.tsx");

  assert.match(regPage, /OPTION A — Institutional Account/);
  assert.match(regPage, /OPTION B — Personal Email Evaluation/);
  assert.match(regPage, /Want to explore Faculty or Administrator features\?/);
  assert.match(evalForm, /Verified Student evaluation access/);
  assert.match(evalForm, /Persistent|<span[^>]*>Student<\/span> evaluation/);
});

test("Phase 14D keeps demo roles interactive for authenticated accounts, isolates privacy failures, and avoids stuck loaders", () => {
  const demoPage = readFrontendFile("src/app/demo/page.tsx");
  assert.equal(
    demoPage.includes("Boolean(realSignedInUser)"),
    false,
    "demo role cards must remain usable instead of staying disabled when realSignedInUser is active",
  );
  assert.match(demoPage, /switchToDemoFromAuthenticated/);

  const privacyPanel = readFrontendFile("src/components/app/privacy-rights-panel.tsx");
  assert.match(privacyPanel, /Promise\.allSettled/);
  assert.match(privacyPanel, /retryGrievancesOnly/);

  const awarenessHub = readFrontendFile("src/components/app/awareness/awareness-hub.tsx");
  assert.match(awarenessHub, /effectiveDetailLoading/);
  assert.match(awarenessHub, /new AbortController/);

  const authTsx = readFrontendFile("src/lib/auth.tsx");
  assert.match(authTsx, /runWithRefreshLock/);
  assert.match(authTsx, /retriedMe/);
  assert.match(authTsx, /setSessionReadCacheScope/);
});
