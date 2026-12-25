# CampusGuard Module M8 — Campus Digital Twin & Security Resilience Simulator

> **Module Status:** Phase 11B complete (`36` Next.js frontend routes compiled, `0` new Alembic migrations required — compatible with deployed PostgreSQL & SQLite revision `7b4e9d2c1a05`).  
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

## 2. Redesigned Architectural Isometric Campus Workspace (Phase 11B)

`/app/digital-twin` puts the interactive isometric university campus first on load:

- **Desktop & Laptop Above-the-Fold Layout (`1440×900` & `1366×768`):** Single compact header (`Campus Digital Twin`, `Simulated Environment` badge, expandable `Scenario Selector` dropdown replacing always-open scenario cards, `Start Guided Simulation`, `Presentation Mode`, and `Reset`), 4 compact top metric cards (`Campus health`, `Affected users`, `Recovery`, `Continuity`), and a `70% / 30%` split workspace (`CampusMapSvg` + bounded right-side `Building Inspector` / `Decision` tabs) followed by a bottom timeline playback strip and chronological `Event log`.
- **Hand-Crafted Architectural SVG Buildings (`src/components/app/digital-twin/campus-buildings.tsx` & `campus-map-svg.tsx`):** Replaces plain schematic tiles with 9 recognizable multi-storey isometric buildings using `globals.css` `--twin-*` CSS design tokens exclusively — loop perimeter roads, approach gatehouse (`CAMPUS GATE`), west/east parking bays, central fountain courtyard with benches, pedestrian walkways, pine/rounded trees (`<use>`), 5 vehicles, compass rose, optional `Connections` dependency overlay (toggleable, while active disruption propagation paths animate automatically), zoom (`80%–175%`), pan, `Fit`, fullscreen, keyboard `Tab`/`Enter`/`Space`, and an **Accessible `List` view**.
- **Restrained Multi-State Rings:** Buildings retain clean architectural materiality across every state; status appears via crisp colour perimeter rings + readable white pill nameplates with shape/dot indicators (**Healthy**, **Attention Required**, **Disrupted**, **Recovering**, **Restored**).
- **Presentation Mode (`Escape` to exit) & Mobile Bottom Sheet:** Presentation Mode opens a distraction-free full-viewport projector overlay collapsing the sidebar; mobile (`360px`–`430px`) hugs the SVG aspect cleanly (`h-auto`, touch-friendly vertical scroll at `100%` zoom) with a sticky summary bar opening a slide-up **Bottom Sheet** (`Inspect` / `Respond now`).

### 9 Synthetic University Facilities (`src/lib/digital-twin/scenarios.ts`)

1. **Administration Building (`ADM`)** — Central Quad leadership portico & clock cupola (~240 fictional staff).
2. **Campus Wi-Fi Services (`WFI`)** — West Perimeter communication mast & transmission arcs (~340 fictional sessions).
3. **IT Services Centre (`ITS`)** — Operations Core dispatch hub with rooftop dish (~85 fictional staff).
4. **Academic Block (`ACA`)** — North Learning 3-tier block & entrance stairs (~620 fictional users).
5. **Central Library (`LIB`)** — Commons West double-height glass reading pavilion (~280 fictional users).
6. **Research Building (`RES`)** — East Innovation glass corner wing & observatory dome (~195 fictional staff).
7. **Computer Laboratory (`LAB`)** — South Tech Wing sawtooth skyline & blue sun louvers (~310 fictional lab seats).
8. **Examination Centre (`EXM`)** — South Assessment wide exam hall & portico pediment (~450 fictional candidates).
9. **Student Hostel (`HST`)** — Residential Quarter 4-tier L-wing balconies (~520 fictional residents).

---

## 3. Predefined Scenarios & Multi-Path Human Decisions

Six complete deterministic scenarios live in `src/lib/digital-twin/scenarios.ts`:

- **`phishing_awareness` (`Campus Phishing Wave Awareness`)** — Links M7 `auth_burst`; evaluates early transparent student advisories + express library/IT triage desks vs. end-of-day waits.
- **`portal_unavailability` (`Student Portal Unavailability`)** — Links M7 `traffic_spike`; tests read-only timetable fallback mirrors + uniform deadline grace windows against retry storms.
- **`unusual_auth_activity` (`Unusual Sign-in Activity`)** — Links M7 `after_hours`; compares targeted lab cohort verification against campus-wide lockouts or delayed triage.
- **`exam_disruption` (`Examination System Disruption`)** — Links M7 `traffic_spike`; evaluates pre-authorized offline proctor rosters and midday residential clarity.
- **`comms_interruption` (`Department Communication Interruption`)** — Links M7 `after_hours`; compares alternate portal banners + hostel warden outreach against single-channel email queuing.
- **`normal_baseline` (`Normal Campus Baseline`)** — Steady-state 9-node reference baseline with zero simulated disruption.

Each disruption scenario supports **Play/Pause/Resume**, **Previous/Next**, **1x/2x/4x** playback speeds, proportional simulation-time timeline scrubbing, **auto-pause at decision checkpoints**, neutral equal-prominence **Option 1 / Option 2 / Option 3** cards displaying explicit **Est. prep**, **Cost**, and **Trade-off** without pre-highlighting a preferred answer, **Start Guided Simulation**, and immediate branch divergence.

---

## 4. Deterministic Resilience Math & Comparison Model (Phase 11B Credibility Fixes)

All calculations run deterministically in `frontend/src/lib/digital-twin/engine.ts` (`computeOutcomeComparison` & `evaluateSimulationFrame`) and are disclosed live under **"How this is calculated (transparent deterministic model)"**:

- **Weighted Campus Health (%):** `round(sum(HEALTH_STATE_SCORE[state] × facility.baseWeight) / sum(baseWeight))` using `Healthy=100`, `Restored=96`, `Recovering=76`, `Attention Required=62`, `Disrupted=28`.
- **Service Availability (%):** `clamp(round(100 - step.availabilityPenaltyPct + branch.availabilityRecoveryBoostPct), 15, 100)`.
- **Affected Fictional Users (count):** `clamp(round(step.affectedUsersCount * multiplier), 0, 3045)` (snapshot-scoped, preventing cumulative double-counting across steps).
- **Clock-Bounded Active Disruption Duration (min):** `0` on `normal_baseline` or step `0`; otherwise `clamp(round(currentStep.elapsedMinutes * durationMultiplier), 0, currentStep.elapsedMinutes)` so active disruption minutes can never exceed the current simulation clock `T+N`. `projectedTotalDurationMinutes` scales consistently from final step elapsed minutes (`Math.round(lastStepElapsed * durationMultiplier)`).
- **Response Delay (min):** Mean `coordinationTimeMinutes` across resolved prior checkpoints (`18` min unmitigated placeholder during active disruption prior to choice; `0` min on `normal_baseline`).
- **Continuity Score (0–100):** `clamp(round(0.50 × Campus Health + 0.32 × Service Availability + decisionBonusPoints), 0, 100)`. A neutral steady state (`normal_baseline` or unstarted `T+00` baseline with `0` penalty/impact) holds full `18/18` readiness points (`100/100`); once disruption begins, those `[0..18]` points scale strictly from resolved human choices (`round((meanBonus / 24) * 18)`), eliminating neutral-baseline score jumps.
- **Comparison Deltas & Proportional Time Axis:** Comparison cards report **percentage points (`+pp = selected% - baseline%`)** separately from optional relative uplift (`+rel. %`), and the Recharts trajectory uses a proportional numeric `elapsedMinutes` axis (`type="number"`, `T+0m` .. `T+max`).
- **Illustrative Assumption Disclosure:** Every duration multiplier, user impact coefficient, and weighting constant is an explicit illustrative educational assumption intended solely for organizational tabletop comparison rather than empirical SLA prediction.

### Exhaustive Scenario Outcomes (Step `T+final`)

| Scenario | Best (All Proactive) | Delayed Baseline |
| --- | --- | --- |
| `phishing_awareness` | `96%` health · `93/100` continuity · `34 min` | `70%` health · `66/100` continuity · `65 min` |
| `portal_unavailability` | `96%` health · `94/100` continuity · `32 min` | `76%` health · `69/100` continuity · `58 min` |
| `unusual_auth_activity` | `98%` health · `95/100` continuity · `34 min` | `89%` health · `77/100` continuity · `60 min` |
| `exam_disruption` | `97%` health · `97/100` continuity · `29 min` | `81%` health · `73/100` continuity · `65 min` |
| `comms_interruption` | `97%` health · `95/100` continuity · `34 min` | `82%` health · `73/100` continuity · `60 min` |
| `normal_baseline` | `100%` health · `100/100` continuity · `0 min` · `0` users | `—` |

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

## 6. Verification, Performance & Screenshots (Phase 11B)

- **Measured Footprint & Runtime:** Lazy M8 chunks add **171.95 KiB raw (`42.65 KiB` gzipped)** off non-M8 routes (`149.01 KiB` redesigned architectural workbench + `22.94 KiB` Recharts comparator); backend FastAPI process RSS measured `178.21 MiB`, `/api/admin/digital-twin/context` mean response `19.85 ms`, `/app/digital-twin` `domComplete` `63 ms` (`domInteractive` `28 ms`), `100%` campus map visibility above the fold at `1440×900` (`90%` at `1366×768` even beneath the Demo toolbar), zero horizontal overflow (`1366px`, `430px`, `390px`, `360px`), `+0.70 MiB` JS heap delta and `-2` listener delta across 20 resets (`0` leaks, `0` playback/reset API requests, `13.77 MiB` / `3,361` listeners post-leave cleanup).
- **Test Suites:** `147/147` backend pytest tests passing (`1` third-party `StarletteDeprecationWarning`), `14/14` frontend tests (`readiness` + `digital-twin-engine`) passing, `eslint` clean (`0` warnings/errors), `tsc --noEmit` & `next build` (`36` routes) passing.

Visual screenshots captured across two independent Chromium contexts and responsive viewports live in `docs/screenshots/`:

- `60_redesigned_digital_twin.png` — Desktop `1440×900` above-the-fold architectural campus map with compact header, KPI strip, and Building Inspector.
- `61_detailed_campus_map.png` — `Connections` toggle active highlighting deterministic campus dependency walkways across all 9 facilities.
- `62_building_inspector.png` — Selected `Student Hostel` disrupted state inside the 30% contextual Building Inspector tab.
- `63_active_simulation.png` — Active `Examination System Disruption` propagation with animated incident paths and restrained status rings.
- `64_decision_panel.png` — Auto-paused Decision 1 checkpoint panel displaying balanced, non-prescriptive Option cards with explicit cost & trade-off disclosure.
- `65_presentation_mode.png` — Full-viewport Desktop Presentation Mode (`1440×900`, `Escape` exits) aligning KPIs, isometric map, Decision cards, and timeline playback.
- `66_outcome_comparison.png` — Proportional numeric `T+Nm` Recharts trajectory, `pp` comparison KPI cards, and disclosed deterministic calculation rules.
- `67_mobile_campus.png` — `390×844` mobile layout showing full crisp 9-building campus inside initial viewport without excessive dead space or overflow.
- `68_mobile_presentation.png` — `390×844` mobile Presentation Mode with sticky mobile Respond bar and playback controls.
