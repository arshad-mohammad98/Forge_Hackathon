<div align="center">

<h1>CampusGuard</h1>

<p><strong>AI-Assisted Cybersecurity and Incident Response Platform for Educational Institutions</strong></p>

<p>
A multi-institution cybersecurity and incident triage platform for schools, colleges, and universities. Students and faculty report suspicious links and messages, machine learning and deterministic correlation surface campaign patterns, and campus administrators review evidence and approve response actions under strict tenant-isolated audit controls.
</p>

<p>
<a href="https://forge-hackathon-nine.vercel.app"><strong>Launch Live Application</strong></a> ·
<a href="https://forge-hackathon-nine.vercel.app/demo"><strong>Try Interactive Demo (Student, Faculty &amp; Admin)</strong></a> ·
<a href="https://forge-hackathon-nine.vercel.app/register?mode=evaluation"><strong>Register with Personal Email</strong></a> ·
<a href="#judge-access"><strong>Judge Access Guide</strong></a> ·
<a href="#documentation"><strong>Documentation</strong></a>
</p>

<p>
<img src="https://img.shields.io/badge/Next.js-16.5.1-14233B?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16.5.1" />
<img src="https://img.shields.io/badge/React-19.3.1-2B6CD4?style=flat-square&logo=react&logoColor=white" alt="React 19.3.1" />
<img src="https://img.shields.io/badge/TypeScript-5-2B6CD4?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5" />
<img src="https://img.shields.io/badge/FastAPI-0.168-1A9E9E?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI 0.168" />
<img src="https://img.shields.io/badge/PostgreSQL-17.12%20%2F%20SQLite-14233B?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 17.12 and SQLite" />
<img src="https://img.shields.io/badge/scikit--learn-1.10.0-2B6CD4?style=flat-square&logo=scikitlearn&logoColor=white" alt="scikit-learn 1.10.0" />
</p>

</div>

CampusGuard is built for institutions operating on lean security budgets, combining verified incident intake, phishing URL and message scoring, explainable incident correlation, human-approved response workflows, resilience simulation, statistical volume forecasting, and cybersecurity awareness modules in a single deployable system.

## Judge Access

> **Quick Start:** To explore **Student**, **Faculty**, and **Administrator** views immediately without creating an account or waiting for email verification, open the [**Interactive Judge Demo**](https://forge-hackathon-nine.vercel.app/demo). To test live inbox verification with a Gmail or Outlook address, choose [**Personal Email Evaluation**](https://forge-hackathon-nine.vercel.app/register?mode=evaluation) (creates a persistent **Student** evaluation account).

| Access Path | URL | Role Scope &amp; Purpose |
| --- | --- | --- |
| **Instant Judge Demo** | <https://forge-hackathon-nine.vercel.app/demo> | Explore **Student**, **Faculty**, and **Administrator** personas in an isolated synthetic workspace with zero registration |
| **Evaluation Registration** | <https://forge-hackathon-nine.vercel.app/register?mode=evaluation> | Register with any personal email inbox to verify live email confirmation and persistent **Student** portal workflows |
| **Live Application** | <https://forge-hackathon-nine.vercel.app> | Public portal landing page, threat workflow overview, and role entry points |
| **Sign In** | <https://forge-hackathon-nine.vercel.app/login> | Sign in with an existing institutional account or verified evaluation email |

### How Judge Environments Work
- **Isolated Demo Workspaces:** Clicking **Explore as Student**, **Explore as Faculty**, or **Explore as Administrator** on `/demo` (or in the registration page's multi-role demo callout) provisions an isolated server-verified **CampusGuard Demo University** tenant containing synthetic identities (`@demo-campus.example.test`) and synthetic reports. Separate browsers never share workspace state or leak data into real campus tenants.
- **Role Switching & Reset Controls:** While inside the interactive demo, judges can switch directly between **Student**, **Faculty**, and **Administrator** from the persistent demo bar, follow the optional **12-step guided tour**, restore baseline fixtures with **Restart Demo**, or wipe their session with **Exit Demo**. Demo sessions expire automatically after **2 hours** (`120` minutes).
- **Personal Email Evaluation Onboarding (Student Scope):** `/register?mode=evaluation` (`OPTION B — Personal Email Evaluation`) provisions a persistent **Student** account inside **CampusGuard Evaluation University** (`EVALUATION_SIGNUP_ENABLED`) with mandatory email confirmation (`/verify-email` requires an explicit confirmation click to protect tokens from mail link scanners), tracked verification email delivery status, and password reset testing (`/forgot-password` -> `/reset-password`). To keep institutional role governance intact, personal email self-signup never grants **Faculty** or **Administrator** privileges — judges exploring those roles can launch **Faculty Demo** or **Administrator Demo** anytime from the registration page, `/demo`, or the confirmed **Explore other roles** switcher inside the Evaluation Student Dashboard and Profile.
- **Institutional Onboarding & Admin Invitations:** Participating institutions (`OPTION A — Institutional Account`) enforce verified institutional email domains for students, mandatory verification plus administrator approval for faculty, and single-use invitation codes generated by platform super-administrators for institutional administrators.
- **Free Hosting Cold-Start Behavior & Fast Sign-Out:** The FastAPI backend runs on Render Free tier and sleeps after inactivity. First-visit wake takes roughly 40–65 seconds; CampusGuard runs a single-flight `/api/ready` recovery coordinator with up to a 120-second recovery banner (`"Our security service is starting. Your first visit may take around a minute."`), preserves entered form values in memory, caches read-only institution directories with invalidation on writes, and uses a single-flight abort-aware sign-out controller that masks protected views immediately.

### Recommended 3-Minute Walkthrough
1. Open [the interactive demo](https://forge-hackathon-nine.vercel.app/demo), keep **Start with interactive 12-step guided tour** checked, and select **Explore as Student**.
2. Visit **Scan link or message** (`/app/scan`), click **Try sample URL**, run **Analyze**, and submit the pre-filled report on **Report incident** (`/app/report`) to receive an `INC-YYYY-NNNN` ticket.
3. Use the demo bar to switch to **Faculty** and open **Department insights** (`/app/predictions`) to verify department-only aggregate scoping.
4. Switch to **Administrator** -> open **Threat graph** (`/app/threat-graph`) -> select **Potential scholarship phishing campaign** -> click **Analyze campaign** to open **AI analyst** (`/app/ai-analyst`), generate an `INV-YYYY-NNNN` brief, submit advisory recommendations, and approve/reject items in **Approvals** (`/app/approvals`).
5. Inspect **Security telemetry** (`/app/security-monitoring`), run a guided tabletop response inside **Digital twin** (`/app/digital-twin`), inspect statistical forecasts on **Predictions** (`/app/predictions`) and CSV/PDF reports on **Analytics** (`/app/analytics/reports`), then return to **Student** -> **Alerts** (`/app/alerts`) and **Audit logs** (`/app/audit-logs`).

## Project Overview

### Problem Statement
Educational institutions handle sensitive student, faculty, and examination workflows while facing high volumes of scholarship lures, credential phishing, QR/UPI scams, and account-takeover attempts. Yet campus reporting is often fragmented across generic mailboxes or chat channels, leaving security teams with slow manual triage, no correlation across departments, weak privacy guardrails on shared logs, and costly enterprise tooling outside university budgets.

### Proposed Solution
CampusGuard consolidates campus threat reporting, triage, explainable analysis, and administrative governance into a multi-tenant web platform designed around a strict defensive loop:

`Report -> AI analysis -> Link related incidents -> AI-suggested response -> Admin approval -> Audit log`

### Key Differentiators
- **Three-Environment Tenancy Isolation:** Real university tenants (institutional domain verification + invite-only admins), isolated personal-email judge evaluation workspaces, and ephemeral multi-role demo tenants coexist cleanly with server-verified role and `institution_id` scoping (`404` on cross-tenant lookups).
- **Non-Black-Box Phishing Classification:** Separate lexical Random Forest URL scoring (query/scheme shortcuts removed via feature ablation) and calibrated message TF-IDF classification paired with deterministic heuristic rules and optional PII-redacted LLM summaries.
- **No Auto-Enforcement Claims:** AI briefs (`INV-YYYY-NNNN`) separate observed facts, ML scores, and inferred correlations. Proposed actions use a server allowlist and require explicit administrator modal confirmation (`confirm=true`, optimistic concurrency) without autonomous firewall or account lockouts.
- **Resilience Training & Educational Privacy:** Combines deterministic Digital Twin campus tabletop simulations (M8), synthetic monitoring exercises (M7), small-group (`< 5` member) suppressed analytics and awareness metrics (M6/M9), and DPDP readiness rights workflows (M10).
- **Zero-Cost Hosting Footprint:** Designed for Vercel Hobby, Render Free (`512 MiB` RAM single-worker), Supabase PostgreSQL & Private Storage, and Brevo HTTPS transactional email (`INR 0` budget).

## Implemented Modules (M1–M10)

| Module | Capability | Core Routes | Implementation Classification |
| :--- | :--- | :--- | :--- |
| **M1 — Auth & Tenancy** | Multi-institution domain registration, role-gated onboarding (`student`, `faculty`, `admin`, `super_admin`), rotating `HttpOnly` refresh cookies, SHA-256 verification/reset/invite tokens, Interactive Judge Demo, `120s` cold-start recovery | `/`, `/demo`, `/register`, `/verify-email`, `/login`, `/forgot-password`, `/reset-password`, `/app/users` | Implemented *(live Brevo email delivery depends on deployment `BREVO_API_KEY` & verified sender)* |
| **M2 — Incident Intake & Triage** | Atomic `INC-YYYY-NNNN` references, magic-byte attachment validation (disabled in demo/eval), admin triage state machine, reporter-safe note/event filtering, notification feed | `/app/report`, `/app/reports`, `/app/reports/[id]`, `/app/incidents`, `/app/incidents/[id]`, `/app/alerts` | Implemented |
| **M3 — Threat Analysis & Signals** | URL Random Forest + calibrated Message TF-IDF models, transparent scam/harassment rules, PII-redacted Gemini template fallback, login anomaly detectors (`IsolationForest` + 6 rules) | `/app/scan`, `/app/security`, `/app/incidents/[id]` | Implemented *(harassment detector is rules-only; Gemini optional)* |
| **M4 — Threat Correlation Graph** | Interactive 2D graph (`react-force-graph-2d`) + accessible list view linking identical normalized URLs, hostnames, TF-IDF message similarities, and anti-transitive potential campaigns (`<= 250` incidents) | `/app/threat-graph` | Implemented |
| **M5 — AI Analyst & Approval Queue** | Versioned `INV-YYYY-NNNN` briefs separating facts vs ML vs inferences, outdated-evidence detection, server-catalogued response proposals, optimistic compare-and-swap human decisions | `/app/ai-analyst`, `/app/approvals` | Implemented *(advisory decision logging only)* |
| **M6 — Security Analytics & Reports** | Operational overview, period-vs-stock KPIs, heuristic department Security Attention Score with explanation drawer, `Asia/Kolkata` 7×24 submission heatmap, pure-Python PDF & formula-safe CSV exports, audit logs | `/app`, `/app/analytics`, `/app/analytics/reports`, `/app/audit-logs` | Implemented |
| **M7 — Security Monitoring Simulator** | Synthetic exposure awareness (`@demo-campus.example.test`) and statistical `z`-score telemetry scenarios (`normal`, `after_hours`, `auth_burst`, `traffic_spike`) with demo-only incident escalation | `/app/security-monitoring` *(redirects from `/app/leak-scanner`, `/app/network`)* | **Simulated by design** |
| **M8 — Campus Digital Twin** | 9-facility isometric SVG campus & accessible list view with 6 deterministic disruption scenarios, paused human decision checkpoints, trajectory comparison charts, and Presentation Mode | `/app/digital-twin` *(redirects from `/app/simulator`)* | **Simulated by design** |
| **M9 — Predictions & Awareness** | Walk-forward reporting volume estimation (`7d`/`30d` horizons, Faculty department-only view) and 8-module / 48-question Awareness Centre with `< 5` learner suppression | `/app/predictions`, `/app/awareness` | Implemented |
| **M10 — Privacy & DPDP Controls** | Collection notices, non-preselected consents, consent ledger, optional vs full withdrawal, scoped data export, password-verified erasure/anonymization, under-18 flags, dry-run retention engine, `/grievance` portal | `/privacy`, `/grievance`, `/app/profile`, `/app/users` | **Partially implemented** *(prototype technical safeguards; no legal certification; external cron & optional mailbox env vars required for automated retention/email)* |

## Product Screenshots

### Desktop & Core Security Views

<table>
  <tr>
    <td width="50%">
      <strong>Landing Page (<code>/</code>)</strong><br />
      <img src="docs/screenshots/01_homepage.png" alt="CampusGuard landing page" />
    </td>
    <td width="50%">
      <strong>Evaluation Account Onboarding (<code>/register?mode=evaluation</code>)</strong><br />
      <img src="docs/screenshots/87_register_evaluation_ready.png" alt="Evaluation registration form ready" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Student Dashboard (<code>/app</code>)</strong><br />
      <img src="docs/screenshots/03_student_dashboard.png" alt="Student security dashboard" />
    </td>
    <td width="50%">
      <strong>AI Content Scanner (<code>/app/scan</code>)</strong><br />
      <img src="docs/screenshots/04_scanner_results.png" alt="AI URL and message threat scanner results" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Administrator Security Dashboard (<code>/app</code>)</strong><br />
      <img src="docs/screenshots/34_admin_dashboard.png" alt="Administrator executive security dashboard" />
    </td>
    <td width="50%">
      <strong>Threat Correlation Graph (<code>/app/threat-graph</code>)</strong><br />
      <img src="docs/screenshots/16_threat_graph_overview.png" alt="Interactive threat correlation graph" />
    </td>
  </tr>
</table>

<details>
<summary><strong>Explore more views: AI Analyst, Security Analytics, Monitoring Simulator, Campus Digital Twin, Predictive Intelligence, Awareness Centre & Mobile</strong></summary>

<table>
  <tr>
    <td width="50%">
      <strong>AI Security Analyst Brief (<code>/app/ai-analyst</code>)</strong><br />
      <img src="docs/screenshots/27_investigation_brief.png" alt="AI security analyst investigation brief" />
    </td>
    <td width="50%">
      <strong>Security Analytics Overview (<code>/app/analytics</code>)</strong><br />
      <img src="docs/screenshots/35_analytics_overview.png" alt="Security analytics dashboard overview" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Security Monitoring Simulator (<code>/app/security-monitoring</code>)</strong><br />
      <img src="docs/screenshots/43_security_monitoring.png" alt="Security monitoring simulated telemetry dashboard" />
    </td>
    <td width="50%">
      <strong>Campus Digital Twin (<code>/app/digital-twin</code>)</strong><br />
      <img src="docs/screenshots/60_redesigned_digital_twin.png" alt="Campus digital twin isometric campus map" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Predictive Intelligence (<code>/app/predictions</code>)</strong><br />
      <img src="docs/screenshots/69_prediction_dashboard.png" alt="Predictive security intelligence dashboard" />
    </td>
    <td width="50%">
      <strong>Cybersecurity Awareness Centre (<code>/app/awareness</code>)</strong><br />
      <img src="docs/screenshots/72_awareness_centre.png" alt="Cybersecurity awareness learning hub" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Mobile Digital Twin Layout (<code>390×844</code>)</strong><br />
      <img src="docs/screenshots/67_mobile_campus.png" alt="Mobile responsive campus digital twin layout" />
    </td>
    <td width="50%">
      <strong>Cold-Start Recovery Banner (<code>/register</code>)</strong><br />
      <img src="docs/screenshots/86_register_waking_state.png" alt="Unified cold-start recovery banner on registration" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Registration Modes &amp; Role Explorer (<code>/register</code>)</strong><br />
      <img src="docs/screenshots/89_registration_modes.png" alt="Registration modes and multi-role interactive demo selector" />
    </td>
    <td width="50%">
      <strong>Mobile Registration Layout (<code>390×844</code>)</strong><br />
      <img src="docs/screenshots/95_mobile_registration.png" alt="Mobile responsive personal email evaluation registration layout" />
    </td>
  </tr>
</table>

</details>

## System Architecture

### 1. Deployment & Request Flow
Browser requests flow same-origin through Vercel (`/api/:path*` via `frontend/src/proxy.ts`) to the single-worker Render FastAPI backend so `HttpOnly` refresh cookies (`SameSite=Lax`, `Path=/api/auth`) work cleanly without third-party cookie rejection or exposed backend ports.

```mermaid
flowchart LR
    Browser["Browser Client (In-Memory JWT + HttpOnly Cookie)"] -->|"Same-origin HTTPS /api/*"| NextProxy["Vercel Hobby Next.js 16 + src/proxy.ts"]
    NextProxy -->|"Forwarded X-Forwarded-For"| FastAPI["Render Free FastAPI + Uvicorn (--workers 1)"]
    FastAPI -->|"psycopg3 SSL (:5432)"| Postgres["Supabase PostgreSQL 17.12 (34 RLS-locked tables)"]
    FastAPI -->|"Server-side apikey proxy"| Storage["Supabase Private Storage (incident-attachments, ml-models)"]
    FastAPI -->|"In-process LRU-cached joblib"| ML["Local ML Models + Rules Engine"]
    FastAPI -->|"Optional PII-redacted opt-in"| Gemini["Gemini API (fallback to templates)"]
    FastAPI -->|"BackgroundTasks HTTPS :443"| Brevo["Brevo Transactional Email API"]
```

### 2. Incident Reporting, ML Triage & Investigation Pipeline

```mermaid
flowchart TD
    Submit["Reporter submits scan or incident (/app/scan -> /app/report)"] --> Counter["Atomic INC-YYYY-NNNN transaction + audit log"]
    Counter --> Pipeline["analysis_service: Set E URL RF + Calibrated SMS TF-IDF + Rules"]
    Pipeline --> Explainer["app/ai/explainer.py (local template or redact_pii Gemini fallback)"]
    Explainer --> Queue["Admin Incident Queue (/app/incidents)"]
    Queue --> Graph["M4 Threat Graph (/app/threat-graph): URL, host & cosine text clustering"]
    Graph --> Analyst["M5 AI Analyst (/app/ai-analyst): INV-YYYY-NNNN brief"]
    Analyst --> Sep["Separated Evidence: observed_fact vs ml_classification vs inferred_relationship"]
    Sep --> Funnel["M6 Analytics, M9 Forecasting & Reporter-safe Notifications"]
```

### 3. Human-in-the-Loop Approval Workflow (`M5`)

```mermaid
stateDiagram-v2
    [*] --> Draft : Investigation generates catalog proposals
    Draft --> Pending : Admin submits recommendations (/recommendations/submit)
    Pending --> Blocked409 : Evidence changed (is_outdated = true) -> regenerate brief
    Blocked409 --> Draft : INV brief regenerated cleanly
    Pending --> Approved : Modal confirm=true + CAS version match
    Pending --> Rejected : Modal confirm=true + mandatory reason >= 5 chars
    Pending --> RevisionRequested : Modal confirm=true + feedback >= 5 chars
    RevisionRequested --> Pending : Regenerated & resubmitted
```

## Methodology Overview

### AI & Machine Learning Pipeline (`backend/app/ml/` & `backend/app/ai/`)
- **URL Phishing Model:** `RandomForestClassifier` trained on `100,000` URLs (`80,000` train / `20,000` test) from the **PhiUSIIL Phishing URL Dataset (UCI #967)** using **Feature Set E** (`21` lexical host/path/ratio features; explicit removal of `is_https`, `url_length`, `digit_count`, and `host_length` to avoid homepage scheme shortcuts; query strings excluded from keyword scans and log-compressed). Verified holdout test metrics from `metrics.json`: **`87.6%` accuracy**, **`94.88%` precision**, **`75.03%` recall**, **`83.79%` F1**. Deep campus URL paths can still trigger elevated false positives near dataset boundaries.
- **Message Scam/Phishing Model:** TF-IDF + Logistic Regression (`class_weight="balanced"`, sigmoid calibration) trained on `5,158` messages (`4,126` train / `1,032` test) from **SMS Spam Collection (UCI #228)**. Calibration improved Brier score `0.0295 -> 0.0134`. Verified holdout test metrics from `metrics.json`: **`98.06%` accuracy**, **`93.55%` precision**, **`90.62%` recall**, **`92.06%` F1**.
- **Harassment & Threat Track:** Explicitly **rules-only** (`model_version: "rules-only"`) combining benign campus/technical idiom & negation masking with six transparent violence/extortion/harassment keyword groups; no harassment dataset is bundled.
- **Sanitized LLM Integration (`app/ai/explainer.py`, `analyst_llm.py`):** External Gemini (`gemini-2.5-flash`) calls occur only when `GEMINI_API_KEY` is configured and explicitly permitted (`is_demo=false`, `is_evaluation=false`, `is_minor=false`, user consent granted). Inputs pass through `redact_pii()` and `normalize_url_safely()` inside prompt-injection delimiters, timing out safely to deterministic templates.
- **Build-Time Model Provisioning (`render.yaml`):** `python -m scripts.provision_ml_models --require-models` pulls `.joblib` binaries (`url_model.joblib` `22.53 MiB`, `message_model.joblib` `1.12 MiB`) from the private Supabase `ml-models` bucket during Render build, verifies pinned SHA-256 hashes before loading, and enforces single-thread BLAS/RF inference (`OMP_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1`).

### Statistical Forecasting Methodology (`backend/app/services/prediction_service.py`)
- Forecasts **aggregate expected daily incident submissions** (never specific attackers or attacks) aligned to `Asia/Kolkata` with today's incomplete calendar day excluded from calibration and surfaced separately.
- Compares four pure-Python methods via **horizon-specific zero-leakage walk-forward backtesting** (`seasonal_naive_7d`, trailing 7-day moving average, prefix-tuned SES over $\alpha \in \{0.20, 0.35, 0.50\}$, and damped trailing OLS regression). Complex models replace the weekly seasonal naive baseline only when out-of-sample MAE improves by strictly more than `0.02`.
- **Minimum Sufficiency Gates:** **7-day forecasts** withhold output below `14` complete historical days, `7` incidents, and `4` non-zero active days; **30-day projections** withhold output below `45` historical days, `20` incidents, and `8` active days.
- **Uncertainty Dispersion:** Displays empirical `15th–85th` percentile signed out-of-sample residual bands when $\ge 10$ horizon splits exist (or scaled RMS residuals otherwise), explicitly labeled as illustrative empirical dispersion rather than calibrated statistical confidence intervals.

### Digital Twin Resilience Simulation (`frontend/src/lib/digital-twin/`)
- Models `9` synthetic university facilities across `6` deterministic scenarios (`Campus Phishing Wave Awareness`, `Student Portal Unavailability`, `Unusual Sign-in Activity`, `Examination System Disruption`, `Department Communication Interruption`, and `Normal Campus Baseline`).
- Evaluates deterministic weighted Campus Health (`Healthy=100`, `Restored=96`, `Recovering=76`, `Attention Required=62`, `Disrupted=28`), clock-bounded active disruption duration, snapshot-scoped affected fictional users (`<= 3,045` total without cumulative double counting), and Continuity Score (`0.50 × Health + 0.32 × Service Availability + decision readiness points`), pausing at interactive human decision checkpoints. Rewinding prunes invalidated future decisions cleanly.

### Security & Privacy Safeguards
- **Token & Session Security:** 15-minute HS256 JWT stored strictly in React memory (never `localStorage`/`sessionStorage`); opaque 32-byte `HttpOnly`, `SameSite=Lax`, `Path=/api/auth` rotating refresh cookies with replay-reuse token revocation (`auth.refresh_reuse_detected`); Argon2id password hashing with bcrypt fallback; single-use hashed email/reset tokens.
- **PostgreSQL & Data API Defense:** All `34` tables in Supabase (`33` app tables + `alembic_version`) enforce `ROW LEVEL SECURITY` with `ALL` privileges revoked from `PUBLIC`, `anon`, and `authenticated` inside Alembic migrations and hardening scripts.
- **DPDP Technical Controls:** Data-minimized signup, SHA-256 + 200-char redacted scan previews, collection notices, non-preselected consents, `consent_records` audit trail, distinct optional-only vs full withdrawal scopes, scoped `/api/privacy/export` JSON downloads, password-verified erasure/tombstoning (`/api/privacy/erasure`), `< 5` small-group suppression on analytics, UUID-preserving PII/secret log scrubbing (`common.py`, `logging_filters.py`), and documented dry-run retention scripts.

## Honest Capabilities vs. Limitations

| Area | What CampusGuard Does Today | Explicit Boundaries & Limitations |
| :--- | :--- | :--- |
| **Auth & Approvals** | Real DB-backed institutional & evaluation accounts, hashed tokens, RBAC (`student`, `faculty`, `admin`, `super_admin`), rotating cookies | Single-worker in-memory rate limiters and caches assume `--workers 1`; SMS OTP / WebAuthn MFA are not implemented |
| **ML Classification** | Real `scikit-learn` URL & message classifiers + transparent scam/harassment rules | Threat/harassment track is rules-only; benign campus deep links can occasionally trigger false positives; does not guarantee catching all phishing |
| **M4 / M5 Analytics** | Deterministic incident correlation (`<= 250` reports), structured briefs (`INV-YYYY-NNNN`), mandatory human approval audit records | Correlation never proves attacker identity or causation; approvals are advisory records and do **not** block firewalls or accounts automatically |
| **M7 & M8 Simulators** | Educational exposure checks (`@demo-campus.example.test`), RFC 5737 telemetry baselines (`z`-score), 9-building Digital Twin drills | **Purely synthetic telemetry and illustrative tabletop coefficients** — never monitors real university networks or breached accounts |
| **M9 Predictions** | Horizon-specific historical submission count volume estimates & server-graded awareness modules | Never predicts specific cyberattacks or users; demo metrics run against deterministic fixtures |
| **M10 Privacy (DPDP)** | Consent ledger, optional vs full withdrawal, JSON export, erasure/anonymization, dry-run retention CLI, `/grievance` portal | **Not formally legally certified**; minor guardian consent relies on self-attestation checkbox rather than KYC; automated daily retention requires external cron; `PRIVACY_CONTACT_EMAIL` / `GRIEVANCE_OFFICER_EMAIL` are optional deployment env vars |
| **External Hosting** | Free-tier Vercel + Render + Supabase + Brevo HTTPS architecture (`INR 0`) | Render Free sleeps after inactivity (`40–65s` wake time); no high-availability SLA or multi-region scaling |

## Technology Stack & Repository Structure

- **Frontend (`frontend/`):** Next.js `16.5.1` (App Router, Turbopack, `cacheComponents: true`), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3`, `@base-ui/react` / `shadcn` `4.24.1`, `lucide-react`, `motion`, Recharts `3.11.3`, `react-force-graph-2d` `1.29.4`.
- **Backend (`backend/`):** Python `3.14.7`, FastAPI `0.168.0`, Starlette `1.10.0`, Uvicorn `0.56.0`, SQLAlchemy `2.1.10`, Alembic `1.20.1`, `psycopg` `3.3.10`, Pydantic `2.14.4`, `argon2-cffi`, `scikit-learn` `1.10.0`, `httpx` `0.29.0`.
- **Data & Infrastructure:** SQLite (local dev), Supabase PostgreSQL `17.12` (Session Pooler `:5432`), Supabase Private Storage (`incident-attachments`, `ml-models`), Brevo Transactional Email API, Render Free, Vercel Hobby.

```text
Forge_Hackathon/
├── backend/
│   ├── alembic/                  # 12 PostgreSQL/SQLite migrations (head: 9c2d4e8a1b07)
│   ├── app/
│   │   ├── ai/                   # Sanitized Gemini explainer & M5 analyst catalog
│   │   ├── api/                  # 22 FastAPI router modules (/api/*)
│   │   ├── core/                 # Config, security, rate limits, privacy, log filters
│   │   ├── ml/                   # Set E feature extraction, training, metrics.json
│   │   ├── models/               # SQLAlchemy ORM models (33 application tables)
│   │   ├── schemas/              # Strict Pydantic v2 request/response schemas
│   │   └── services/             # Analytics, PDF/CSV exports, Threat Graph, Analyst, M7, M9, Retention
│   ├── scripts/                  # Seeds, Supabase RLS hardening, DB diagnostics, ML provisioning, retention CLI
│   ├── tests/                    # Automated pytest suites
│   └── requirements.txt          # Pinned Python 3.14.7 dependencies
├── frontend/
│   ├── src/
│   │   ├── app/                  # 36 Next.js routes (landing, /demo, auth pages, /app/* portal)
│   │   ├── components/           # UI primitives, Digital Twin SVG, charts, forms, cold-start banner
│   │   ├── lib/                  # Same-origin API client, readiness coordinator, AuthProvider, Twin engine
│   │   └── proxy.ts              # Runtime Vercel/dev reverse proxy rewriting /api/* -> BACKEND_INTERNAL_URL
│   └── tests/                    # Digital Twin math & cold-start readiness test suites
├── data/                         # Dataset instructions (gitignored raw downloads)
├── docs/                         # Architecture guides, audits, screenshots & traceability docs
├── AGENTS.md                     # Security and engineering rules
└── render.yaml                   # Render Free build & start configuration
```

## Local Setup & Development

### 1. Backend Setup (`backend/`)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit backend/.env to set a secure SECRET_KEY, SEED_DEFAULT_PASSWORD, and optional feature flags
alembic upgrade head
python -m scripts.seed_dev
python -m scripts.seed_evaluation
python -m scripts.seed_demo_incidents
python -m scripts.seed_demo_logins
python -m app.ml.train
uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips 127.0.0.1
```

- **Local ML Datasets & Training:** See [`data/README.md`](data/README.md). If raw datasets exist under `data/downloads/`, run `python -m scripts.prepare_datasets` before `python -m app.ml.train` (when raw datasets are absent locally, `app.ml.train` falls back to synthetic samples with a clear warning). Optional feature ablation runs via `python -m scripts.ablate_urls`.
- **Verification Links in Dev Console:** With `EMAIL_BACKEND=console` (default locally), registration and password reset print single-use URLs (`http://localhost:3000/verify-email?token=...` and `/reset-password?token=...`) directly to the Uvicorn terminal stdout.
- **Health & Readiness Endpoints:** `GET http://localhost:8000/api/health` and `GET http://localhost:8000/api/ready`.

### 2. Frontend Setup (`frontend/`)

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

- Open `http://localhost:3000`. All browser requests call relative `/api/*` paths proxied to `BACKEND_INTERNAL_URL` (`http://127.0.0.1:8000`) through `frontend/src/proxy.ts`. Keep `NEXT_PUBLIC_API_URL` unset unless overriding same-origin proxying intentionally.

### 3. Sharing Over a Public HTTPS Tunnel (`cloudflared` / `ngrok`) & Real Email

1. Start Uvicorn strictly on loopback with trusted proxy headers (`--host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1`).
2. Tunnel only frontend port `3000` (e.g., `cloudflared tunnel --url http://localhost:3000`).
3. Update `backend/.env` (`FRONTEND_BASE_URL`, `CORS_ORIGINS`, `COOKIE_SECURE=true`, `SHARE_MODE=true`, `ENABLE_TEST_ROUTES=false`) and `frontend/.env.local` (`ALLOWED_DEV_ORIGINS=<tunnel-host>`). Note: `SHARE_MODE=true` disables `/docs`, `/redoc`, and `/openapi.json`.
4. For live inbox verification instead of `console`, configure `EMAIL_BACKEND=brevo` (`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, see [`docs/BREVO_SETUP.md`](docs/BREVO_SETUP.md)) or `EMAIL_BACKEND=smtp` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_STARTTLS=true`; Gmail App Passwords or Brevo/Resend SMTP supported in FastAPI `BackgroundTasks`).

## Environment Variables Reference (Names Only)

Never commit real secrets, passwords, connection URLs, or API keys.

### Backend (`backend/.env.example` & `render.yaml`)
- **Core & Database:** `ENV`, `SHARE_MODE`, `ENABLE_TEST_ROUTES`, `DATABASE_URL`, `SUPABASE_DATABASE_URL` *(diagnostic-only override)*, `DB_SSL_MODE`, `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_POOL_RECYCLE`, `SECRET_KEY`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`, `SEED_DEFAULT_PASSWORD`
- **Proxy, CORS & Cookies:** `FRONTEND_BASE_URL`, `CORS_ORIGINS`, `FORWARDED_ALLOW_IPS`, `COOKIE_SECURE`
- **Storage & ML Artifacts:** `STORAGE_BACKEND` (`local` | `supabase`), `SUPABASE_URL`, `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `UPLOAD_DIR`, `ML_MODELS_DIR`, `ML_MODELS_BUCKET`, `ML_MODELS_RELEASE_PREFIX`, `ML_URL_MODEL_SHA256`, `ML_MESSAGE_MODEL_SHA256`, `ML_METRICS_SHA256`, `REQUIRE_ML_MODELS`, `OMP_NUM_THREADS`, `OPENBLAS_NUM_THREADS`
- **Email & Optional AI:** `EMAIL_BACKEND` (`console` | `brevo` | `smtp` | `noop`), `BREVO_API_URL`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_STARTTLS`, `GEMINI_API_KEY`, `GEMINI_MODEL`
- **Demo, Evaluation & Analytics:** `DEMO_MODE_ENABLED`, `DEMO_SESSION_TTL_MINUTES`, `DEMO_MAX_ACTIVE_WORKSPACES`, `DEMO_START_RATE_LIMIT`, `DEMO_START_RATE_WINDOW_SECONDS`, `DEMO_ALLOW_EXTERNAL_LLM`, `DEMO_ALLOW_ATTACHMENTS`, `EVALUATION_SIGNUP_ENABLED`, `EVALUATION_ALLOW_EXTERNAL_LLM`, `EVALUATION_ALLOW_ATTACHMENTS`, `REPORTING_TIMEZONE`
- **Privacy & Retention:** `PRIVACY_POLICY_VERSION`, `PRIVACY_CONTACT_EMAIL`, `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`, `GRIEVANCE_RESPONSE_SLA_HOURS`, `RETENTION_LOGIN_HISTORY_DAYS`, `RETENTION_SCAN_RESULTS_DAYS`, `RETENTION_NOTIFICATIONS_DAYS`, `RETENTION_REVOKED_TOKENS_DAYS`, `RETENTION_CLOSED_INCIDENTS_DAYS`

### Frontend (`frontend/.env.example`)
- `BACKEND_INTERNAL_URL`: Server-only upstream URL used by `frontend/src/proxy.ts` (`http://127.0.0.1:8000` locally; Render URL in production).
- `ALLOWED_DEV_ORIGINS`: Comma-separated dev tunnel hostnames.
- `NEXT_PUBLIC_API_URL`: Leave unset so browser traffic stays same-origin (`/api/*`).

## Database Setup, Hardening & Retention Scripts

Current production and migration head revision: **`9c2d4e8a1b07`** (`33` application tables + `alembic_version`). Run PostgreSQL setup against Supabase Session Pooler (`port 5432`, SSL enabled):

```powershell
cd backend
.\venv\Scripts\python.exe -m alembic upgrade head
.\venv\Scripts\python.exe -m scripts.harden_supabase_exposure
.\venv\Scripts\python.exe -m scripts.seed_dev --institutions-only
.\venv\Scripts\python.exe -m scripts.seed_evaluation
.\venv\Scripts\python.exe -m scripts.check_db_connection --check-storage
```

Dry-run and apply documented DPDP data retention cleanup:

```powershell
cd backend
.\venv\Scripts\python.exe -m scripts.apply_retention --dry-run
.\venv\Scripts\python.exe -m scripts.apply_retention
```

## Testing & Verification Commands

```powershell
# Backend complete suite (with default warning check)
cd backend
.\venv\Scripts\python.exe -m pytest -v -W default

# Frontend unit/simulation suite, linting, type-check, and production build
cd ..\frontend
node --test tests/*.mjs
npm run lint
npx tsc --noEmit
npm run build
```

Latest verified test scope:
- **Backend (`pytest -v -W default`):** `159` tests passing (`1` upstream `StarletteDeprecationWarning` in FastAPI/Starlette `TestClient`; `0` project warnings).
- **Frontend (`node --test tests/*.mjs`):** `23` tests passing (`6` Digital Twin math/determinism + `17` cold-start recovery, offline/online recovery, HTTP `429`/`500`/`502`/`503` handling, single-flight logout/abort behavior, and tracked email delivery status checks).
- **Static & Build Checks:** `eslint` (`0` errors/warnings), `tsc --noEmit` (`0` errors), and `next build` compiling **`36` App Router routes**.
- **Browser Matrix Verification:** Headless Chromium CDP runs covering SSR route shells (no pre-hydration blocking fallback), waking banner recovery, independent registration mode failures (`500`/`429`), non-blocking personal-email signup initialization, live progress/delivery status transitions, single-flight logout with immediate protected UI masking and error retry, mobile overflow checks (`390×844`, `360×800`), offline value preservation & reconnect recovery, concurrent demo workspace isolation, PDF/CSV exports, and end-to-end mock-email registration/login/reset flows.

## Deployment Architecture (`INR 0` Tier)

- **Frontend (Vercel Hobby):** Root `frontend/`, build `npm run build`, runtime variable `BACKEND_INTERNAL_URL=https://<render-service>.onrender.com`, `NEXT_PUBLIC_API_URL` unset. Detailed steps in [`docs/VERCEL_DEPLOYMENT.md`](docs/VERCEL_DEPLOYMENT.md).
- **Backend (Render Free via [`render.yaml`](render.yaml)):** Root `backend/`, `PYTHON_VERSION=3.14.7`, build command installs dependencies and runs SHA-256 ML model provisioning (`python -m scripts.provision_ml_models --require-models`), start command runs single-worker Uvicorn with `$PORT` and trusted reverse-proxy CIDRs. Detailed steps in [`docs/RENDER_DEPLOYMENT.md`](docs/RENDER_DEPLOYMENT.md).
- **Database & Private Storage (Supabase Free):** Managed PostgreSQL `17.12` accessed exclusively server-side through Session Pooler `:5432`, with Data API roles locked down (`RLS` ON, grants revoked) and private `incident-attachments` and `ml-models` buckets. Detailed status in [`docs/CLOUD_DATABASE_STATUS.md`](docs/CLOUD_DATABASE_STATUS.md).

## Future Scope

- Redis-backed shared rate limiting and analytics caching to support horizontal multi-worker scaling cleanly.
- Verified institutional SSO (OIDC/SAML) and phishing-resistant hardware FIDO2 WebAuthn authentication.
- External daily cron integration (`02:00 UTC`) calling `/api/admin/privacy/retention/apply` automatically.
- Expanded institutional multilingual dataset coverage and benchmarked campus-specific URL/message fine-tuning.
- Optional authorized SIEM/SOAR webhook adapters behind human approval gates.

## Documentation

- **Core Governance & Audits:** [PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) · [REQUIREMENT_TRACEABILITY.md](docs/REQUIREMENT_TRACEABILITY.md) · [FINAL_PLATFORM_AUDIT.md](docs/FINAL_PLATFORM_AUDIT.md) · [PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md) · [RELEASE_CANDIDATE.md](docs/RELEASE_CANDIDATE.md) · [AGENTS.md](AGENTS.md)
- **Judge & Onboarding Guides:** [JUDGE_DEMO.md](docs/JUDGE_DEMO.md) · [JUDGE_READINESS.md](docs/JUDGE_READINESS.md) · [EVALUATION_SIGNUP.md](docs/EVALUATION_SIGNUP.md) · [ENVIRONMENT_SETUP.md](docs/ENVIRONMENT_SETUP.md)
- **Modules (M4–M10):** [THREAT_GRAPH.md](docs/THREAT_GRAPH.md) · [AI_SECURITY_ANALYST.md](docs/AI_SECURITY_ANALYST.md) · [APPROVAL_WORKFLOW.md](docs/APPROVAL_WORKFLOW.md) · [SECURITY_ANALYTICS.md](docs/SECURITY_ANALYTICS.md) · [REPORT_EXPORTS.md](docs/REPORT_EXPORTS.md) · [SECURITY_MONITORING.md](docs/SECURITY_MONITORING.md) · [DIGITAL_TWIN.md](docs/DIGITAL_TWIN.md) · [PREDICTIONS_AND_AWARENESS.md](docs/PREDICTIONS_AND_AWARENESS.md) · [PRIVACY_AND_DPDP.md](docs/PRIVACY_AND_DPDP.md)
- **Cloud & Deployment:** [FREE_DEPLOYMENT.md](docs/FREE_DEPLOYMENT.md) · [CLOUD_DATABASE_STATUS.md](docs/CLOUD_DATABASE_STATUS.md) · [SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) · [ML_ARTIFACT_DEPLOYMENT.md](docs/ML_ARTIFACT_DEPLOYMENT.md) · [BREVO_SETUP.md](docs/BREVO_SETUP.md) · [RENDER_DEPLOYMENT.md](docs/RENDER_DEPLOYMENT.md) · [VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md)

## Author

Developed by **Mohammad Arshad** ([arshad-mohammad98/Forge_Hackathon](https://github.com/arshad-mohammad98/Forge_Hackathon)).
