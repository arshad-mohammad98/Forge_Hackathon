# CampusGuard Module M8 — Campus Digital Twin & Security Resilience Simulator

> **Module Status:** Phase 11 complete (`36` Next.js frontend routes compiled, `0` new Alembic migrations required — compatible with deployed PostgreSQL & SQLite revision `7b4e9d2c1a05`).  
> **Safety Boundary:** Strictly educational, synthetic organizational resilience simulator visibly labeled **"Campus Digital Twin — Simulated Environment"**. **Zero real network probing, port scanning, exploit modeling, real infrastructure discovery, or production incident generation occurs.**

---

## 1. Original Specification vs. Phase 11 Reconciled Design

Before implementation, existing repository placeholders (`frontend/src/app/app/simulator/page.tsx`) and project notes (`docs/PROJECT_CONTEXT.md`, `README.md`, `docs/JUDGE_DEMO.md`) were audited. No external hackathon PDF specification files were present inside the repository; all requirements reconciliation was performed against tracked markdown documents and placeholders:

| Aspect | Earlier Repository Context | Phase 11 Implemented Architecture |
| --- | --- | --- |
| Route & Module Name | `/app/simulator` — *Digital Twin & Attack Simulator* | Primary route `/app/digital-twin` — **Campus Digital Twin & Security Resilience Simulator**; `/app/simulator` permanently redirects via server component to `/app/digital-twin`. |
| Modeling Scope | Planned "simulated attack path modeling and blast radius" | Strictly framed around **human response decisions, administrative coordination speed, campus continuity trade-offs, and service recovery outcomes** across a fictional campus. Zero technical attack paths, vulnerability exploits, or security tooling simulations. |
| Computation Architecture | Unspecified server vs. client design | Deterministic client-side scenario + state reduction engine (`frontend/src/lib/digital-twin/`) paired with lightweight server-verified RBAC & tenant context (`GET /api/admin/digital-twin/context`) and optional non-PII milestone auditing (`POST /api/admin/digital-twin/audit-event`). Zero new database tables or migrations (`7b4e9d2c1a05` preserved cleanly at INR 0 cost). |
| Analytics & Tenant Protection | Needed multi-tenant boundary clarity | Enforces backend `require_roles(UserRole.ADMIN)` + `get_institution_scope`. Synthetic demo incident/investigation previews populate **exclusively** for isolated Judge Demo workspaces (`institution.is_demo and actor.is_demo`); real institutions receive strict tenant aggregate counts with zero confidential reporter previews leaked, and simulation actions never pollute M6 analytics (`total_incidents`) or M7 monitoring state. |

---

## 2. Fictional Campus Representation (`src/lib/digital-twin/scenarios.ts`)

The interactive 960×580 isometric SVG canvas (`src/components/app/digital-twin/campus-map-svg.tsx`) illustrates **9 synthetic university facilities** using `globals.css` CSS tokens exclusively (plus zoom, pan, reset, fullscreen, keyboard `Tab`/`Enter`/`Space`, and an **Accessible list view** toggle):

1. **Administration Building (`ADM`)** — Central Quad leadership advisory desk and registrar operations (~240 fictional staff).
2. **Campus Wi-Fi Services (`WFI`)** — West Perimeter synthetic captive wireless onboarding desk (~340 fictional sessions).
3. **IT Services Centre (`ITS`)** — Operations Core helpdesk dispatch and sign-in support team (~85 fictional staff).
4. **Academic Block (`ACA`)** — North Learning lecture halls and faculty portal feeds (~620 fictional users).
5. **Central Library (`LIB`)** — Commons West shared study kiosks and digital catalog (~280 fictional users).
6. **Research Building (`RES`)** — East Innovation grant collaboration portal (~195 fictional staff).
7. **Computer Laboratory (`LAB`)** — South Tech Wing practical coding workstations (~310 fictional lab seats).
8. **Examination Centre (`EXM`)** — South Assessment digital exam check-in and proctoring desks (~450 fictional candidates).
9. **Student Hostel (`HST`)** — Residential Quarter evening support channels and notice screens (~520 fictional residents).

Every node renders an unmistakable multi-state pill combining shape/icon and text (**Healthy**, **Attention Required**, **Disrupted**, **Recovering**, **Restored**).

---

## 3. Predefined Scenarios & Multi-Path Human Decisions

Six complete deterministic scenarios live in `src/lib/digital-twin/scenarios.ts`:

- **`phishing_awareness` (`Campus Phishing Wave Awareness`)** — Links M7 `auth_burst`; evaluates early transparent student advisories + express library/IT triage desks vs. end-of-day waits.
- **`portal_unavailability` (`Student Portal Unavailability`)** — Links M7 `traffic_spike`; tests read-only timetable fallback mirrors + uniform deadline grace windows against retry storms.
- **`unusual_auth_activity` (`Unusual Sign-in Activity`)** — Links M7 `after_hours`; compares targeted lab cohort verification against campus-wide lockouts or delayed triage.
- **`exam_disruption` (`Examination System Disruption`)** — Links M7 `traffic_spike`; evaluates pre-authorized offline proctor rosters and midday residential clarity.
- **`comms_interruption` (`Department Communication Interruption`)** — Links M7 `after_hours`; compares alternate portal banners + hostel warden outreach against single-channel email queuing.
- **`normal_baseline` (`Normal Campus Baseline`)** — Steady-state 9-node reference baseline with zero simulated disruption.

Each disruption scenario supports **Play/Pause/Resume**, **Previous/Next**, **1x/2x/4x** playback speeds, timeline scrubbing, **auto-pause at decision checkpoints**, transparent **Cost & Trade-off** cards, **Start Guided Simulation (~2 min)**, and immediate branch divergence.

---

## 4. Deterministic Resilience Math & Comparison Model

All calculations run deterministically in `frontend/src/lib/digital-twin/engine.ts` (`computeOutcomeComparison` & `evaluateSimulationFrame`) and are disclosed live under **"How this is calculated"**:

- **Weighted Campus Health (%):** `round(sum(HEALTH_STATE_SCORE[state] × facility.baseWeight) / sum(baseWeight))` using `Healthy=100`, `Restored=96`, `Recovering=76`, `Attention Required=62`, `Disrupted=28`.
- **Service Availability (%):** `clamp(round(100 - step.availabilityPenaltyPct + branch.availabilityRecoveryBoostPct), 15, 100)`.
- **Affected Fictional Users (count):** `clamp(round(step.affectedUsersCount * multiplier), 0, 3045)` (snapshot-scoped, preventing cumulative double-counting across steps).
- **Disruption Duration (min):** `max(0, round(step.disruptionMinutesAtStep * meanDurationFactor))`, where `meanDurationFactor` is the arithmetic mean of active selected decision duration factors `[0.35..1.10]`.
- **Response Delay (min):** Mean `coordinationTimeMinutes` of resolved prior checkpoints (default `18` min before decisions during active disruption; `0` min on `normal_baseline`).
- **Recovery Progress (%) & Remaining Minutes:** `progress = clamp(round((step / maxStep) * 72 + recoveryBoost), 0, 100)`; `estimatedRecoveryMinutes = max(0, round((100 - recoveryProgressPct) * 0.45))`.
- **Continuity Score (0–100):** `clamp(round(0.52 × Campus Health + 0.30 × Service Availability + 0.65 × Mean Decision Continuity Bonus), 0, 100)` (`100` on `normal_baseline`).
- **Illustrative Assumption Disclosure:** Every duration multiplier, user impact coefficient, and weighting constant is an explicit illustrative educational assumption intended solely for organizational tabletop comparison rather than empirical SLA prediction.

### Exhaustive Scenario Outcomes (Step `T+final`)

| Scenario | Best (All Proactive) | Mixed / Balanced Range | Delayed Baseline |
| --- | --- | --- | --- |
| `phishing_awareness` | `96%` health · `91/100` · `34 min` · `113` peak | `71–96%` health · `70–88/100` · `34–65 min` | `70%` health · `66/100` · `65 min` · `235` peak |
| `portal_unavailability` | `96%` health · `92/100` · `29 min` · `227` peak | `78–93%` health · `73–87/100` · `29–52 min` | `76%` health · `69/100` · `52 min` · `540` peak |
| `unusual_auth_activity` | `98%` health · `93/100` · `29 min` · `74` peak | `84–98%` health · `76–87/100` · `29–52 min` | `89%` health · `76/100` · `52 min` · `165` peak |
| `exam_disruption` | `97%` health · `94/100` · `23 min` · `280` peak | `81–97%` health · `76–90/100` · `23–52 min` | `81%` health · `72/100` · `52 min` · `450` peak |
| `comms_interruption` | `97%` health · `92/100` · `29 min` · `210` peak | `92–97%` health · `82–90/100` · `29–52 min` | `82%` health · `73/100` · `52 min` · `360` peak |
| `normal_baseline` | `100%` health · `100/100` · `0 min` · `0` peak | `—` | `—` |

---

## 5. Backend RBAC, Tenant Isolation & Integrations

- **Endpoints (`backend/app/api/digital_twin.py`):**
  - `GET /api/admin/digital-twin/context?m7_scenario=...` — Protected by `require_roles(UserRole.ADMIN)` + `get_institution_scope` (`401` anonymous, `403` for student/faculty/eval student/`super_admin`). Returns scenario registry, safe M7 scenario recommendation mapping (`normal` -> `normal_baseline`, `after_hours` -> `unusual_auth_activity`, `auth_burst` -> `phishing_awareness`, `traffic_spike` -> `portal_unavailability`), and isolated demo cross-links ONLY when `institution.is_demo and actor.is_demo`.
  - `POST /api/admin/digital-twin/audit-event` — Strict Pydantic `extra="forbid"` schema validation, `60 req/hr` per-admin-workspace rate limiting, PII-redacted `digital_twin.*` entries recorded to `audit_logs` (`entity_type="digital_twin_simulation"`).
- **Portal Integrations:**
  - Sidebar navigation (`Digital twin`) for both real institution admins and Judge Demo admins (`app-shell.tsx`).
  - Admin Security Dashboard quick launch card (`Open digital twin (M8)`).
  - Step 8 in the **10-step Guided Tour** (`demo-guided-tour.tsx`) and Admin card highlight on `/demo`.
  - Contextual `Digital twin (M8)` handoff button from M7 `/app/security-monitoring?m7_scenario=...` plus direct links from M8 back to `/app/security-monitoring`, `/app/threat-graph`, and `/app/ai-analyst`.
  - Lazy-loaded via `next/dynamic` on `/app/digital-twin/page.tsx` and `OutcomeComparisonPanel` so non-M8 routes pay zero bundle penalty.

---

## 6. Verification, Performance & Screenshots

- **Measured Footprint & Runtime:** Lazy M8 chunks add **154.45 KiB raw (`39.74 KiB` gzipped)** off non-M8 routes (`131.56 KiB` workbench + `22.89 KiB` Recharts comparator); backend RSS measured `177.89 MiB`, `/api/admin/digital-twin/context` mean response `31.87 ms`, `/app/digital-twin` `domComplete` `108 ms`, and 20 consecutive resets produced `+0.34 MiB` heap delta, `-13` JS listeners (`0` leaks), `0` M8 playback/reset API requests, and `0` post-unmount M8 background calls.

Visual screenshots captured across two independent Chromium contexts and responsive viewports live in `docs/screenshots/`:

- `51_digital_twin_overview.png` — Desktop `1440×900` overview, synthetic disclaimer, 6-scenario bar, live KPIs.
- `52_digital_twin_scenario.png` — Mid-scenario campus propagation map & Administration Building inspector.
- `53_digital_twin_building_detail.png` — Selected `Student Hostel` building state & recommended next coordination step.
- `54_digital_twin_decision.png` — Auto-paused Decision 1 prompt displaying proactive, balanced, and delayed trade-offs.
- `55_digital_twin_comparison.png` — Recharts timeline & side-by-side comparison + disclosed formula notes.
- `56_digital_twin_mobile.png` — `390×844` mobile layout with zero horizontal overflow.
- `57_digital_twin_tablet.png` — `768×1024` tablet layout with inspector below map.
- `58_digital_twin_integrations.png` — Connected M2/M4/M5/M7 demo cross-links.
- `59_digital_twin_guided_demo.png` — Guided simulation active on `Examination System Disruption`.
