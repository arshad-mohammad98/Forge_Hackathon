# CampusGuard Module M4 — Interactive Threat Correlation Graph

> **Module Status:** Complete (Administrator-only backend correlation engine, REST endpoints, synthetic demo clusters, and interactive 2D force graph / accessible list UI).  
> **Scope & Safety:** Uses strictly existing institution-owned incident records and offline deterministic rules. Zero external DNS lookups, WHOIS checks, HTTP URL fetches, LLM calls, or database schema migrations.

---

## 1. Architecture Overview

- **Backend Correlation Engine ([`backend/app/services/threat_graph_service.py`](../backend/app/services/threat_graph_service.py)):**
  - Migration-free derivation directly from existing `incidents` and `departments` tables filtered at SQL level by `Incident.institution_id`.
  - Five graph node types: `incident` (blue circle), `potential_campaign` (red octagon), `domain` (amber square), `message_pattern` (violet diamond), `department` (teal hexagon).
  - Five edge types: `shares_url`, `shares_domain`, `similar_message`, `belongs_to_department`, `associated_with_campaign`.
  - Reusable structured services (`build_threat_graph`, `get_threat_graph_summary`, `get_incident_correlation`, `get_campaign_correlation`) ready for consumption by **Module M5 (AI Analyst)** without duplicating correlation logic.
- **API Layer ([`backend/app/api/threat_graph.py`](../backend/app/api/threat_graph.py) & [`backend/app/schemas/threat_graph.py`](../backend/app/schemas/threat_graph.py)):**
  - Enforces `require_roles(UserRole.ADMIN)` and `get_institution_scope` on every endpoint. Rejects students, faculty, evaluation student accounts, super admins (`403`), and anonymous requests (`401`). Cross-institution lookups return `404`.
- **Frontend UI ([`frontend/src/app/app/threat-graph/page.tsx`](../frontend/src/app/app/threat-graph/page.tsx)):**
  - Client-side `react-force-graph-2d` loaded dynamically via `next/dynamic(..., { ssr: false })` strictly on `/app/threat-graph` so unrelated routes incur zero canvas bundle overhead.
  - Wrapped in `GraphCanvasErrorBoundary` with automatic fallback to accessible keyboard/screen-reader `ThreatGraphListView`.
  - Responsive `InvestigationPanel` (collapsible right inspector on desktop, full-height bottom drawer on mobile) and reduced-motion-aware Canvas & Motion integration.

---

## 2. Backend API Contracts

| Endpoint | Query Parameters | Purpose |
| --- | --- | --- |
| `GET /api/admin/threat-graph` | `time_range` (`24h\|7d\|30d\|90d`), `department_id`, `severity`, `status`, `min_confidence` (`all\|medium\|high`), `search` | Returns bounded `nodes`, `edges`, `campaigns`, `isolated_incidents`, `summary`, `filters`, `generated_at`, `truncated`, `total_matching_incidents`. |
| `GET /api/admin/threat-graph/summary` | `time_range`, `department_id`, `severity`, `status`, `min_confidence` | Compact metrics summary + top 5 potential campaigns (designed for dashboards and M5 Analyst context). |
| `GET /api/admin/threat-graph/incidents/{incident_id}` | `time_range` (default `90d`) | Structured 1-hop correlation breakdown, shared domains/patterns, campaigns, and limitations for one incident (`404` across tenants). |
| `GET /api/admin/threat-graph/campaigns/{campaign_id}` | `time_range` (default `30d`) | Detailed evidence, affected departments, pairwise links, and uncertainty statement for one potential campaign (`404` across tenants). |

---

## 3. Offline Correlation & Campaign Grouping Rules

### Safe URL Normalization (`normalize_url_safely`)
- Parses reported `suspicious_url` and inline URLs extracted from descriptions locally via `urlsplit`.
- Strips `username:password@` credentials, lowercases ASCII/IDNA hostnames consistently without merging unrelated subdomains (`a.example.test` != `b.example.test`), drops default ports (`80`/`443`), removes fragments, and strips ALL raw query keys/values (`https://host/path?…`).
- Safely ignores malformed/non-HTTP(S) strings without raising runtime exceptions.
- Excludes exact registered major allowlist domains (`MAJOR_ALLOWED_DOMAINS` in `app/ml/features.py`) from malicious domain clustering.

### Deterministic Evidence Weights (No Double Counting)

| Signal Code | Strength | Weight | Rule Summary |
| --- | --- | ---: | --- |
| `IDENTICAL_URL` | Strong | `55` | Both non-benign reports share exact normalized `scheme://host[:port]/path`. Suppresses duplicate `SAME_HOST` weight on the same pair. |
| `SAME_HOST` | Supporting | `35` | Both non-benign reports reference the identical normalized hostname (when paths differ). |
| `HIGH_MESSAGE_SIMILARITY` | Supporting | `32` (`>= 0.72`) / `22` (`0.50–0.71`) | Bounded TF-IDF unigram/bigram cosine similarity after stripping URLs, `[Sample Data]`, digits, and campus boilerplate. Requires `>= 25` chars, `>= 4` content tokens, and `>= 2` shared key terms. |
| `TEMPORAL_PROXIMITY` | Contextual | `12` (`<= 24h`) / `6` (`<= 72h`) | Applied **only** when another URL/host/message signal already exists; time proximity alone never creates an edge. |
| Department / Category alone | Insufficient | `0` | Same department creates only contextual `belongs_to_department` links and never initiates correlation or campaigns. |

- **Heuristic Confidence Tiers:** `high` (`>= 55` pts), `medium` (`30–54` pts), `low` (`< 30` pts).
- **Benign Report Exclusion:** Low-severity reports classified `safe` with `ai_risk_score < 35` and `threat_score < 35` never generate correlation links or campaign nodes.
- **Anti-Transitive Campaign Clustering:** Campaigns require `>= 2` incidents, `max_pair_score >= 35`, and direct strong/corroborated cohesion (shared URL/host or `cosine >= 0.62` within type/time window), splitting weak non-domain bridges so unrelated reports never merge into mega-clusters. Every cluster is explicitly labeled **"Potential campaign"** with an uncertainty statement.

---

## 4. Confidence Limitations & Data Privacy

- **Limitations:** Correlation scores represent deterministic heuristic signal weights—never trained ML probabilities, measured accuracies, attacker attribution, confirmed intent, or causal proof.
- **Privacy Controls:** API payloads never return reporter emails, reporter full names, phone numbers, passwords, tokens, attachment paths, URL credentials, raw query parameters, or verbatim raw report descriptions. Suspicious hostnames and URLs are rendered exclusively as non-clickable text (`SafeUrlDisplay`).

---

## 5. Performance Limits & Caching

Configured cleanly in [`threat_graph_service.py`](../backend/app/services/threat_graph_service.py) for single-worker Render Free (`512 MiB` RAM):

- `MAX_CANDIDATE_INCIDENTS = 250` (SQL `ORDER BY created_at DESC LIMIT 250` + `selectinload(Incident.department)`)
- `MAX_VISIBLE_NODES = 150`
- `MAX_VISIBLE_EDGES = 300`
- `CACHE_TTL_SECONDS = 45.0` (`CACHE_MAX_ENTRIES = 64`), keyed by `(institution_id, time_range, department_id, severity, status, min_confidence, search, include_incident_id)` and invalidated cleanly on incident creation, status updates, severity overrides, reanalysis, and demo reset/exit.
- When any cap is exceeded, `truncated=true` and `summary.truncated_reasons` display an explicit banner in the UI.

---

## 6. Interactive Judge Demo Walkthrough

1. Open `/demo` and click **Explore as Student**.
2. Go to **Scan link or message** (`/app/scan`), click **Try sample URL** (`https://sso-verify-scholarship.example.test/auth/confirm`), and run **Analyze**.
3. Click **Report this as an incident**, review pre-filled fields, and submit.
4. Use **Switch Role** in the Demo toolbar to switch to **Administrator**.
5. Open **Threat graph** (`/app/threat-graph`). Locate your newly submitted incident reference connected via `sso-verify-scholarship.example.test` inside **Potential scholarship phishing campaign** alongside existing synthetic reports (`Cluster A`, plus **Cluster B: Fee payment impersonation** and **Cluster C: Suspicious login notifications**).
6. Click the shared domain or campaign node to inspect evidence and click **Open incident** to navigate directly into `/app/incidents/[id]`.

---

## 7. M5 Integration & Verification Results (M4)

- **M5 Handoff:** Clicking **Analyze campaign** or **Generate investigation brief** inside `InvestigationPanel` or `ThreatGraphListView` navigates into `/app/ai-analyst` where `ai_analyst_service.py` reuses `get_campaign_correlation` and `get_incident_correlation` cleanly without duplicating correlation math.
- **Backend Regression Suite (`pytest -v`):** `113 passed, 0 failed` (`66.18s`), including `7` new M4 unit/RBAC/isolation/Postgres compatibility tests in [`backend/tests/test_threat_graph.py`](../backend/tests/test_threat_graph.py).
- **Frontend Validation:** `tsc --noEmit` (`0` errors), `eslint` (`0` warnings/errors), `npm run build` (`30/30` static/partial routes built cleanly on Next.js `16.5.1`).
- **Performance Benchmark (`250` synthetic correlated incidents):** Cold computation `1,087.66 ms` (`150` capped nodes, `283` edges), warm cached hit `0.060 ms`, Python traced heap `13.47 MiB` current / `20.73 MiB` peak.
- **Browser E2E & Responsive Verification (Headless Chrome CDP):** Verified Student role-guard (`403` blocked UI + omitted sidebar), scanner `Try sample URL` -> `/app/report` submission (`INC-2026-0021`), Administrator role switch, `/app/threat-graph` overview, campaign & incident selection, neighborhood focus, `Open incident` navigation, browser page reload persistence, filter/search centering, list view toggle, and `1440x900` / `1280x720` / `390x844` responsive drawer (`0` console errors, `0` unexpected HTTP `>= 400` responses). Screenshots saved under `docs/screenshots/16_threat_graph_*.png` through `21_threat_graph_list_view.png`.

