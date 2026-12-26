# CampusGuard — Phase 13 Final Platform Audit Report

**Audit Date:** 26 December 2026
**Repository:** `Forge_Hackathon` (Feature Freeze Verification — Base HEAD prior to audit refinements: `cad137c`)
**Target Milestone:** Submission deadline 29 December 2026 | Total additional budget: **INR 0**

---

## 1. Executive Summary

A full end-to-end audit was performed across all 36 Next.js frontend routes, 22 FastAPI API router modules, PostgreSQL/SQLite persistence layer (Alembic revision `9c2d4e8a1b07`), educational curriculum content, simulation math, DPDP privacy safeguards, responsive mobile/desktop viewports (`320px` through `1440px`), and live production availability (`https://forge-hackathon-nine.vercel.app`).

The audit uncovered and resolved:
1. A probabilistic UUID redaction defect inside `write_audit_log()` (`backend/app/services/common.py`) that redacted ~0.4% of generated UUIDv4 primary keys inside `AuditLog.entity_id` when trailing hex blocks matched decimal phone/group digit patterns.
2. A tablet horizontal overflow (`877px` at `768×1024`) caused by `PageHeader` (`sm:flex-row` + `shrink-0`) and a `320px` inner card push (`341px`) on `predictions-dashboard.tsx`.
3. Dual mobile/desktop DOM button ambiguity in the Demo Toolbar, multi-line mobile toolbar bloat (refactored into a compact single-row `md:hidden` header strip), ungrouped Admin sidebar navigation, missing Faculty step support in `DemoGuidedTour`, misleading URL ownership wording in `phish_q1`, low contrast on Recharts forecast uncertainty bands, truncated scenario/metric labels in Digital Twin, and ~20 `(s)` / `entry entries` pluralization flaws.

---

## 2. Functional, Placeholder & Navigation Audit (`M1`–`M10`)

- **Compiled Route Audit (`36` App Router entries):** Zero `ComingSoon` components or stub views remain anywhere in the user journey.
  - Legacy placeholders (`/app/leak-scanner`, `/app/network`, `/app/simulator`) are server-side `redirect()` wrappers to `/app/security-monitoring?section=...` and `/app/digital-twin`.
  - `frontend/src/lib/mock-data.ts` was verified to hold strictly three static registration dropdown constant arrays (`FACULTY_DESIGNATIONS`, `STUDENT_YEARS`, `STUDENT_SEMESTERS`), with zero synthetic operational data mixed into production panels.
- **Role-Based Navigation & Admin Sidebar Organization (`frontend/src/components/app/app-shell.tsx`):**
  - Reorganized Administrator and Demo Administrator sidebar navigation into 5 calm sentence-case groups matching CampusGuard design tokens (no uppercase tracked labels):
    1. `Overview` (`Security dashboard`, `Analytics`, `Reports`)
    2. `Detection and response` (`Incidents`, `Threat graph`, `AI analyst`, `Approvals`)
    3. `Intelligence and simulation` (`Security monitoring`, `Digital twin`, `Predictions`, `Security signals`)
    4. `Education` (`Awareness`)
    5. `Administration` (real institution `Users & invites`, `Audit logs`, `Alerts`, `Profile`)
- **Backend API & RBAC Check:** Inspected all 22 router modules (`admin_audit`, `admin_dashboard`, `admin_incidents`, `admin_investigations`, `admin_security`, `analytics`, `auth`, `awareness`, `demo`, `dev_test`, `digital_twin`, `health`, `incidents`, `institutions`, `notifications`, `predictions`, `privacy`, `scan`, `security_monitoring`, `threat_graph`, `users_admin`). All tenant-scoped and admin-only routes enforce server-side `require_roles(...)` and `get_institution_scope`; `/api/_test/*` remains strictly unmounted unless `ENV=development` and `ENABLE_TEST_ROUTES=true`.

---

## 3. Critical Reliability Fix Identified & Resolved

- **Root Cause (`backend/app/services/common.py`):** During full pytest execution, `test_all_six_detectors_isolation_forest_dedup_alerts_review_and_scoping` failed intermittently on `AuditLog.entity_id == target_id` (`assert None is not None`), while passing deterministically in isolation. Inspection showed `write_audit_log()` passed `entity_id` through `redact_log_message()`, whose regex `_INTL_OR_FORMATTED_PHONE_RE` (`(?<!\d)...|[6-9]\d{9}(?!\d)`) matched 10-digit decimal substrings inside random UUIDv4 segment 5 (e.g., `fa8123456789` -> `fa[PHONE_REDACTED]`), silently corrupting audit foreign-reference lookups.
- **Fix & Regression Verification:** Added `_UUID_RE` fullmatch bypass alongside the existing `unregistered:` check in `write_audit_log()`, aligning `AuditLog.entity_id` with `_SAFE_PASSTHROUGH_KEYS`. Added deterministic regression test `test_write_audit_log_preserves_uuid_entity_ids` in `backend/tests/test_login_anomalies.py` covering both phone-digit and grouped-digit UUID edge cases plus non-UUID redaction assertions, verified in full `pytest -v -W default` (`158 passed, 1 warning`, only upstream `StarletteDeprecationWarning`).

---

## 4. UI Copy, Educational Accuracy, Predictions & Digital Twin Refinements

### 4.1 Educational Accuracy Review (`backend/app/services/awareness_catalog.py`)
Audited all 8 modules and 48 questions (`multiple_choice`, `scenario`, `true_false`) across `.example.test` examples:
- **`phish_q1` Rewrite:** Replaced ambiguous wording with `https://campus-login.security-check.example.test/portal/auth`, clearly teaching the distinction between **subdomain** (`campus-login`), **controlling domain** before the first `/` (`security-check.example.test`), server **path** (`/portal/auth`), and verified institutional ownership rather than implying a hostname string alone establishes who owns it. Verified via new assertions in `backend/tests/test_m9_awareness.py` and live E2E quiz feedback (`75_quiz_results.png`).
- **Sharpened Clarifications:** Improved precision in `phish_q4` (customizable sender display names vs verified domain checks), `mfa_q4` (distinguishing app-based TOTP six-digit codes from phishing-resistant FIDO2/security keys), and `upi_q1` (PIN-only-to-authorize-payment rules).

### 4.2 Predictive Intelligence Chart & Transparency (`predictions-dashboard.tsx`)
- Boosted uncertainty residual band readability (`stroke="var(--sky-300)"`, `fill="var(--sky-300)"`, `fillOpacity={0.36}`) and mobile axis legibility (`minTickGap={24}`, `width={30}`).
- Added a permanent **"How to read this N-day statistical estimate"** block directly beneath the chart clarifying report-volume estimation vs attack prediction, why `seasonal_naive_7d` echoes 7-day spikes, and synthetic demo vs real institutional observation sources (`70_forecast_chart.png`).
- Tightened KPI grids (`min-[360px]:grid-cols-2 xl:grid-cols-4`) and wrapped department badge headers (`min-w-0` + `flex-wrap`) so ultra-narrow `320px` cards maintain zero internal or document overflow.

### 4.3 Campus Digital Twin Visual & Credibility Polish (`digital-twin-workbench.tsx`, `campus-map-svg.tsx`)
- **Uncluttered Scenario Selector:** Removed `max-w-48 truncate` from the scenario picker button (`80_digital_twin_desktop.png`) and removed truncation on `"Synthetic tabletop · ..."` subtitle text.
- **Disambiguated Labels:** Separated guided progression (`"Guided tour step X of 4 · ..."`) from timeline step counter (`"Simulation event X of Y · ..."`).
- **Visible Choice Availability Above Fold:** Updated the right-hand contextual tab button and top guided status strip to show explicit paused choice counts (`Decision (3 choices)` + amber dot) above scroll whenever a decision checkpoint awaits review.
- **Recovery Progress Clarification:** Renamed `Recovery` to `Recovery progress`, replaced cryptic `Xm / ~Ym` with `Elapsed Xm · est. ~Ym total`, and added inline caption + tooltip (`Step share + readiness` — timeline progression weighted `72%` plus human response readiness boost up to `35%`).
- **Mobile Facility Legibility:** Enlarged mobile SVG pill nameplates in `campus-map-svg.tsx` (`196×34`, `14.5px` label font, `5.5px` dot) so all 9 facilities remain legible at `390×844` (`81_digital_twin_mobile.png`).

### 4.4 Pluralization, Student Copy, Landing & Guided Tour
- Added shared `pluralCount` / `pluralWord` helpers in `backend/app/services/common.py` and `frontend/src/lib/format.ts`, replacing `entry entries` (`audit-logs/page.tsx`) and `(s)` constructs across `awareness_service.py`, `prediction_service.py`, `analytics_service.py`, `threat_graph_service.py`, `ai_analyst_service.py`, `predictions-dashboard.tsx`, `awareness-hub.tsx`, `admin-awareness-analytics.tsx`, `admin-dashboard.tsx`, `analytics/reports/page.tsx`, `report/page.tsx`, `security-monitoring/page.tsx`, `ai-analyst/page.tsx`, `threat-graph/page.tsx`, `investigation-panel.tsx`, `threat-graph-list-view.tsx`, `users/page.tsx`, and `department-attention-panel.tsx`.
- Wrapped student-facing ML engine version identifiers and internal check metadata on `/app/scan` inside a collapsed `<details>Technical check details</details>` block so students receive calm plain-language guidance first.
- Updated landing hero microcopy (`landing-hero.tsx`) to `"No signup required. Explore an isolated campus with fictional demonstration data."` and added full **Student / Faculty / Administrator** switching support in `DemoGuidedTour` (`demo-guided-tour.tsx`), inserting Step 3 **Inspect Faculty department insights** (`/app/predictions` -> `"Switch to Faculty"`).

---

## 5. Responsive Verification & Quality Gates

All checks below ran **after** the final source code edit:
- **Backend Pytest Suite (`pytest -v -W default`):** **`158 passed, 0 failed`** (`1` third-party `StarletteDeprecationWarning`; `0` project warnings).
- **Frontend Validation (`eslint`, `tsc --noEmit`, `node --test`, `next build`):** `eslint` `0` errors/warnings; `tsc --noEmit` `0` errors; `node --test tests/*.mjs` **`18/18` passed** (`6` Digital Twin engine + `12` cold-start readiness recovery); `next build` compiled cleanly across **36 routes**.
- **Two-Context Headless Chromium CDP E2E & 7-Viewport Sweep (`verify_m9_e2e.mjs`):**
  - Verified landing copy, Administrator + Faculty (`"Switch to Faculty"` on Guided Tour Step 3 -> `/app/predictions`) + Student role flows, `"How to read this"` callout, rewritten `phish_q1` URL structure explanation, Digital Twin checkpoint choice counts & legible mobile nameplates, isolated Context B baseline & Student `/app/predictions` RBAC guard, `Restart Demo`, and `Exit Demo`.
  - **Zero horizontal overflow and `offenders: []` across all 38 viewport checks** covering **`320×568`**, **`360×800`**, **`390×844`**, **`430×932`**, **`768×1024`**, **`1366×768`**, and **`1440×900`** on `/`, `/app`, `/app/digital-twin`, `/app/awareness`, `/app/predictions`, plus `320px`/`390px` `/app/report`.
  - **`0` browser console/runtime exceptions** and **`0` HTTP 5xx failures**.
- **Live Public Read-Only Probe (`https://forge-hackathon-nine.vercel.app`, single pass prior to local doc writes):**
  - Public pages `/`, `/demo`, `/login`, `/register`, `/privacy`, `/grievance` returned HTTP `200` (`691–1880 ms`).
  - First cold API probes timed out client-side at `35s` while Render Free woke up, then `/api/demo/config` (`738.1 ms`), `/api/auth/evaluation/config` (`2805.0 ms`), `/api/health` (`{"status":"ok"}`, `43,250 ms` wake probe), and `/api/ready` (`{"status":"ready","database":"ok","ml_models":"loaded"}`, `7,319.5 ms`) all returned HTTP `200` cleanly within the frontend `120s` cold-start recovery budget. *(Note: Local Phase 13 edits remain uncommitted and undeployed by design under submission guardrails.)*

---

## 6. Known Platform Limitations & Residual Risks

1. **No Formal Legal / Statutory Certification:** DPDP technical readiness controls do not represent legal counsel certification or regulatory audit approval.
2. **Prototype Guardian Consent & Mailbox Configuration:** Under-18 signup uses an explicit checkbox self-attestation rather than parental identity/KYC verification; `PRIVACY_CONTACT_EMAIL` and `GRIEVANCE_OFFICER_EMAIL` remain optional empty defaults until set in deployment secrets (UI falls back to the database-backed `/grievance` portal).
3. **Retention Enforcement Scheduling:** Retention deletion logic (`retention_service.py`, `scripts/apply_retention.py`, `POST /api/admin/privacy/retention/apply`) must be triggered externally (daily `02:00 UTC` cron/GitHub Action), as Render Free hosts `--workers 1` without a background scheduler loop to avoid waking sleeping containers.
4. **Rule/ML Detection Limits & Worker-Local State:** Threat harassment detection is `rules-only`, offline URL evaluation recorded `64/65` (due to PhiUSIIL root-URL vs campus deep-path bias), predictive analytics and M7/M8 modules on non-demo tenants remain bound to institutional history and explicitly synthetic simulations respectively, and in-memory rate limits / 30s–45s caches assume single-worker deployment (`--workers 1`).
5. **Visual Micro-Note (`81_digital_twin_mobile.png`):** On `390×844` mobile, all 9 facility pill nameplates read clearly after enlargement, with the right edge of `Student Hostel` pill touching the status dot of `Computer Laboratory` by a couple of pixels without blocking either building label.
