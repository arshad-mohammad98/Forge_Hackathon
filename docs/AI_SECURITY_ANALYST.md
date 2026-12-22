# CampusGuard Module M5 — AI Security Analyst & Investigation Intelligence

> **Module Status:** Complete (Administrator-only backend intelligence engine, versioned evidence snapshots, Mode A deterministic analysis + Mode B privacy-redacted Gemini fallback, and `/app/ai-analyst` UI).  
> **Advisory Guarantee:** M5 synthesizes evidence and proposes defensive recommendations for human review. It **never** claims verified compromise, **never** invents counts/incidents, and **never** automatically executes enforcement actions.

---

## 1. Architecture & Access Control

- **Backend Service (`backend/app/services/ai_analyst_service.py`):**
  - Strictly scoped to the authenticated administrator's institution (`require_roles(UserRole.ADMIN)` + `get_institution_scope`, returning `404` on cross-tenant lookups).
  - Students, faculty, evaluation student accounts, super administrators (`403`), and anonymous visitors (`401`) are rejected at the API boundary.
  - Never trusts client-provided evidence snippets, risk scores, departments, or institution IDs—every metric, ML score, and incident metadata row is fetched from authorized backend queries and M4 (`app/services/threat_graph_service.py`).
- **Two Investigation Modes (`backend/app/ai/analyst_llm.py`):**
  - **Mode A — `Local evidence analysis`:** Always available offline without external APIs using existing trained ML classifiers, M4 correlation evidence, deterministic priority weights, structured brief synthesis templates, and server catalog action matching.
  - **Mode B — `Optional Gemini investigation (sanitized evidence)`:** Strictly gated on adult (`is_minor=false`), non-demo (`is_demo=false`), non-evaluation (`is_evaluation=false`) institution administrators who granted `ai_redacted_llm_consent` and have not withdrawn consent, when `GEMINI_API_KEY` is configured and requested explicitly. Before calling Gemini (`8s` timeout, 1 retry), all inputs pass through `redact_pii()` and `normalize_url_safely()` (query/credential stripping) inside explicit `UNTRUSTED EVIDENCE DIGEST` prompt-injection fences. Output must validate cleanly via `GeminiInvestigationPayload` (`extra="forbid"`) without inventing incident references, URLs, or uncatalogued actions; any failure falls back automatically to Mode A.
- **Knowledge Separation (`EvidenceCategory`):**
  - `observed_fact`: Verifiable incident references, types, severities, departments, reporting timestamps, and redacted descriptions.
  - `ml_classification`: Per-incident advisory `ai_risk_score`, `threat_score`, model version, and detected classifier/rule signals.
  - `inferred_relationship` & `correlation_indicator`: Heuristic similarities and shared sanitized hostnames/URLs derived from M4 Threat Graph (`IDENTICAL_URL`, `SAME_HOST`, `HIGH_MESSAGE_SIMILARITY`).

---

## 2. Investigation Sources & Lifecycle

Administrators can initiate investigations from three authorized scopes:

1. **Incident (`source_type="incident"`):** Investigates a target incident alongside directly correlated peer reports (`Generate investigation brief` on `/app/incidents/[id]` or Threat Graph).
2. **Potential Campaign (`source_type="campaign"`):** Pulls full membership and shared indicators from an M4 campaign (`Analyze campaign` inside Threat Graph or AI Analyst generator).
3. **Custom Incident Set (`source_type="incident_set"`):** Combines up to `25` authorized incidents selected by an administrator.

### Versioning & Stale Evidence Detection
- Each investigation receives an atomic institution-scoped reference (`INV-YYYY-NNNN` via `investigation_counters`), immutable `investigation_evidence` rows tied to `investigation_version`, and a SHA-256 `evidence_fingerprint`.
- When new matching incidents are submitted or source incidents change status, severity, or AI reanalysis results (`app/services/incident_service.py`), linked investigations automatically flip to `is_outdated=true` (`review_status="outdated"`) and record an `investigation.evidence_changed` entry in `audit_logs`.
- Calling `POST /api/admin/investigations/{id}/regenerate` snapshots the prior brief into `version_history` (retaining historical evidence rows under their version number), increments `version`, recalculates metrics, and records `investigation.regenerated`.

---

## 3. Explainable Priority Rubric (No Double Counting)

| Factor | Weight Basis | Notes |
| --- | ---: | --- |
| Highest ML risk / threat score | `0–38` pts | Evaluated once using max score across source reports (`>=80 -> 38`, `>=65 -> 30`, `>=35 -> 18`, `>0 -> 8`) |
| Highest incident severity | `2–24` pts | `critical=24`, `high=16`, `medium=8`, `low=2` |
| Report & department spread | `0–26` pts | Unique correlated incidents (`min(14, (n-1)*4)`) + distinct departments (`min(12, (d-1)*5)`) |
| Distinct shared indicators | `0–10` pts | Counted once per deduplicated indicator (`min(10, k*5)`) — never multiplied across pairs |
| Recency & open status | `-12–12` pts | `+8` if latest `<=24h` (`+4 <=72h`); `+4` if open reports exist, else `-12` moderation when all closed/resolved |

Thresholds: `critical >= 78` (or open critical harassment), `high >= 52`, `medium >= 26`, `low < 26`. Every brief includes a plain-English `why_this_priority` explanation computed from actual database counts and explicitly discloses that priority is an advisory triage rubric, never a probability of compromise.

---

## 4. Backend API Endpoints (`/api/admin/investigations*`)

| Endpoint | Method | Purpose |
| --- | :--- | :--- |
| `/api/admin/investigations` | `POST` | Generate a structured investigation brief (`30/hour/admin`, returns `201`) |
| `/api/admin/investigations` | `GET` | Paginated history (`priority`, `review_status`, `source_type`, `search`) + summary KPIs |
| `/api/admin/investigations/{id}` | `GET` | Complete structured brief with separated evidence, ML scores, recommendations & version snapshots |
| `/api/admin/investigations/{id}/regenerate` | `POST` | Refresh brief on current evidence while preserving prior versions |
| `/api/admin/investigations/{id}/recommendations/submit` | `POST` | Queue reviewed `draft`/`revision_requested` proposals for human approval |

---

## 5. Interactive Judge Demo & Verification Metrics

- Demo seed initializes one baseline investigation (`INV-YYYY-0001`) for the synthetic fee-impersonation cluster while leaving `Potential scholarship phishing campaign` ready for the live judge walkthrough.
- **Measured Performance (`measure_m5_metrics.py`):**
  - Campaign brief generation: **`54.39 ms`** (`17` SQL queries)
  - Worker process RSS memory: **`195.2 MiB`** (within Render Free `512 MiB` budget)
- Demo expiration and `POST /api/demo/exit` purge all M5 tables (`approval_decisions`, `response_recommendations`, `investigation_evidence`, `investigations`, `investigation_counters`) cleanly without touching real institutions.
