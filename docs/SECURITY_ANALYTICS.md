# CampusGuard Module M6 — Advanced Security Analytics Architecture

> **Module Status:** Complete (Administrator-only institution analytics engine, global filter system, heuristic department Security Attention Score, `Asia/Kolkata` reporting heatmap, event-based resolution latencies, M4/M5 telemetry integration, deterministic executive summaries, and PDF/CSV reporting).
> **Schema Compatibility:** **Migration-free** implementation running directly on existing `f8c3d2a19e45` production tables (`27` application tables + `alembic_version`). Zero schema changes or Redis dependencies.

---

## 1. Access Control & Multi-Institution Isolation

- Every `/api/admin/analytics/*` endpoint requires an authenticated active `admin` verified via `require_roles(UserRole.ADMIN)` and `get_institution_scope` (`backend/app/api/analytics.py`).
- Requests from `student`, `faculty`, `evaluation` student accounts, `super_admin` (`403 Forbidden`), or unauthenticated callers (`401 Unauthorized`) are rejected at the API boundary.
- `faculty` retains access exclusively to `GET /api/faculty/department-summary` (aggregate-only counts for their own department).
- Client-provided institution identifiers are ignored completely; cross-institution `department_id` filters return `404 Not Found` (`resolve_analytics_window`).

---

## 2. Synchronized Global Filter Contract & Timezone Handling

Every analytics endpoint and export accepts synchronized parameters validated on the backend (`AnalyticsFilterParams`):

| Parameter | Default | Validation / Behavior |
| --- | --- | --- |
| `date_range` | `30d` | `today \| 7d \| 30d \| 90d \| custom` |
| `date_from` / `date_to` | Derived | Required ISO `YYYY-MM-DD` dates when `custom`; `date_from <= date_to` and `span_days <= 366` (else `422`) |
| `tz` | `Asia/Kolkata` | Validated via `zoneinfo.ZoneInfo` (`REPORTING_TIMEZONE` in `config.py`; invalid IANA names return `422`) |
| `granularity` | Auto | `day` (`<=35d`), `week` (`36–120d`), or `month` (`>120d`); user-overridable |
| `department_id` | All | Verified against authenticated `institution_id` (`404` across tenants) |
| `category` | All | `phishing \| suspicious_login \| malware \| data_exposure \| other` |
| `severity` | All | `low \| medium \| high \| critical` |
| `status` | All | `new \| under_review \| investigating \| resolved \| closed` |

- **Half-Open Calendar Boundaries:** Current `[start_date 00:00, (end_date + 1d) 00:00)` and equal-length prior period `[prev_start 00:00, start_date 00:00)` are computed in the reporting timezone before UTC conversion so late-night `Asia/Kolkata` (`+05:30`) incidents map to the right local day and hour.

---

## 3. Metric Definitions & Zero-Denominator Guardrails

### Period Metrics vs. Stock Metrics
- **Period metrics** (`incidents_reported`, `high_critical_reported`, `resolved_in_period`, `investigations_created`, `affected_departments`) count matching records within `[start_utc, end_utc)` and compare against the equal previous window.
- **Stock metrics** (`open_incidents`, `pending_approvals`, `active_investigations`, `potential_campaigns`) represent current unresolved backlog or active governance queues regardless of submission date (`comparison_status = "stock_snapshot"`).
- **Zero Previous Baseline:** When `previous_value == 0`, `pct_change` stays `None` and the UI shows **"No previous data"** rather than misleading infinite/zero percentages.

### Trend Analysis & Distributions
- **Non-Cumulative Time Series:** Daily/weekly/monthly buckets fill missing dates with `0`, display `reported`, `resolved` (by `resolved_at`), `high_priority`, and shifted `previous_reported` series, and let admins click any bucket into pre-filtered `/app/incidents`.
- **Incident Distributions:** Uses SQL `GROUP BY` over `type`, `severity`, `status`, and `category` with counts, percentages, and clickable filter links. Because incident intake forms do not collect delivery channel metadata (email vs. SMS vs. chat) to uphold data minimization, `source_distribution_available` is explicitly `false` with a clear disclosure instead of fabricated source charts.

### Reporting Activity Heatmap (Submission Time)
- Maps actual `Incident.created_at` timestamps converted into `tz` onto a `7 x 24` matrix (`Monday..Sunday`, `00:00..23:00`).
- Includes peak period callout, keyboard-focusable cell buttons, compact day-tab mobile grid (`390px`), accessible HTML `<table>` toggle, and click-through to `/app/incidents?weekday=...&hour=...&tz=...`.
- Explicitly labeled as **submission time** rather than verified attack occurrence time.

### Response & Resolution Analytics
- Computed from recorded `Incident`, `IncidentEvent`, and non-reporter `IncidentNote` timestamps:
  - **Median time to first review:** Earliest non-system admin assignment, status advance, note, or non-initial severity change (`>= 5s` post-submit) minus `created_at`.
  - **Median time to investigation:** Earliest transition to `investigating` minus `created_at`.
  - **Median time to resolution:** `resolved_at - created_at` for completed resolutions only (`resolved_at >= created_at`; negative anomalies skipped safely and counted in `skipped_invalid_timestamps`).
  - **Unresolved backlog & aging:** Open cases (`new`, `under_review`, `investigating`) bucketed into `< 24 hours`, `1 to 3 days`, `4 to 7 days`, and `> 7 days`, alongside `reopened_count` from `IncidentEventType.REOPENED`.
- Missing sample sets (`n = 0`) display cleanly as `N/A`.

---

## 4. Heuristic Department Security Attention Score (`0–100`)

The department score (`_build_department_analytics`) is a **heuristic triage prioritization aid** — never a probability of cyberattack, and it never scores or ranks individual students:

| Factor | Max Points | Formula |
| --- | ---: | --- |
| Open high & critical backlog | `32` | `min(32, open_critical * 10 + open_high * 6)` |
| Unresolved aging backlog | `24` | `min(24, round(open_gt_7d * 6 + open_4_to_7d * 4 + open_le_3d * 1.5))` |
| Campaign & indicator spread | `20` | `min(20, unique_campaigns * 8 + min(12, distinct_shared_indicators * 4))` (deduplicated; no pairwise double counting) |
| Active M5 investigation priority | `12` | Max priority across linked active/outdated M5 briefs (`critical=12`, `high=8`, `medium=4`) |
| Population-normalized / report-based pressure | `12` | If active student+faculty count `>= 5`: `min(12, round(min(reports_per_100, 24) * 0.5) + growth_bonus)`. Otherwise `min(12, period_reports * 3)` |

- **Healthy Reporting Guardrail:** When a department has `0` open high/critical incidents, `>= 80%` resolution rate, and `0` active campaigns, the score is capped at `<= 35` so diligent reporting departments are not penalized unfairly.
- **Small-Group Privacy Suppression:** If a department has `< 5` active student/faculty members (`PRIVACY_SMALL_GROUP_THRESHOLD = 5`), `active_member_count` is suppressed (`None`) and `population_basis` switches to `"report_based"`.
- **Labels:** `0–24` *Low attention*, `25–49` *Moderate attention*, `50–74` *High attention*, `75–100` *Priority review*. Every factor renders inside the UI **"Why this score?"** explanation drawer.

---

## 5. M4 Campaign & M5 Governance Integration

- **Threat Graph (`_build_campaign_analytics`):** Calls `threat_graph_service.build_threat_graph(...)` directly, honoring `MAX_CANDIDATE_INCIDENTS = 250`, surfacing `truncated` banners when exceeded, and rendering shared indicators strictly as non-clickable text (`SafeUrlDisplay`).
- **AI Analyst & Approvals (`_build_investigation_analytics`):** SQL `GROUP BY` over `investigations`, `response_recommendations`, and `approval_decisions` tracking outdated briefs, median human review latency (`decided_at - submitted_at`), and the 5-step advisory funnel (explicitly clarifying approval authorizes manual follow-up and never auto-executes blocks).
- **Executive Summary (`_build_executive_summary`):** Deterministic evidence template by default; optional Gemini summary (`use_ai_summary=true`) is blocked for demo, evaluation, minor, or unconsented admins and transmits aggregate integer counters only.

---

## 6. Performance Caching & Limitations

- Consolidated single-request endpoint (`GET /api/admin/analytics/bundle`) + per-institution 30-second bounded cache (`ANALYTICS_CACHE_MAX_ENTRIES = 64`), invalidated atomically on incident creation/updates/reanalysis, investigation generation/regeneration, recommendation submit/decision, demo switch/reset/exit, report export, user approval/suspension/verification, and privacy erasure or full processing withdrawal.
- On an isolated `1,000`-incident dataset, consolidated narrow SQL projections reduced cold bundle queries from `33` to `13` (`580.39 ms` untraced cold latency; `33.81 MiB` traced heap peak; `231.12 MiB` process RSS), warm cache served in `10.92 ms` (`0` SQL queries), executive PDF export completed in `40.97 ms` (`10` SQL queries, `5,415` bytes), and sanitized CSV export completed in `52.90 ms` (`4` SQL queries, `128,947` bytes).
- **Known Limitations:** Bounded graph windows max at `250` candidate incidents / `90` days; in-memory 30s cache is worker-local (`--workers 1` on Render Free).
