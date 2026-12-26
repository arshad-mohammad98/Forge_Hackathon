# CampusGuard — Final Release Candidate Notes

**Document Date:** 26 December 2026
**Target Submission Deadline:** 29 December 2026 (Feature Freeze Active)
**Previous Stable Baseline Commit (`origin/main`):** `cad137c` *(prior pre-Phase-13 baseline: `6076972`)*
**Database Migration Revision:** `9c2d4e8a1b07` *(No new schema migration required for Phase 14A)*
**Infrastructure & Hosting Budget:** **INR 0** *(Vercel Hobby + Render Free + Supabase Free + Brevo Free)*

---

## 1. Final Release Candidate Scope

CampusGuard enters release-candidate verification under **Feature Freeze** covering modules **M1 through M10**:
- Three clearly isolated account environments backed by server-enforced FastAPI authentication and SQLAlchemy/PostgreSQL tenant isolation:
  1. **Real Institutional Portals** (`Student`, `Faculty`, `Administrator`, `Super Admin`) with verified domain checks, email verification, admin invitations, and role-scoped workflows.
  2. **Instant Interactive Judge Demo (`CampusGuard Demo University`)** via zero-PII temporary workspaces (`demo_session` cookie + session epoch `dver`) with instant Student / Faculty / Administrator persona switching and 12-step interactive guidance.
  3. **Persistent Personal-Email Evaluation Workspace (`CampusGuard Evaluation University`)** for external inbox verification, student report submission, ML URL/message scanning, password reset flows, and strict isolation from real campus tenants.
- **No new major features or unrequested schema changes** were introduced in Phase 14A; Phase 14A hardened audit UUID logging (`common.py`), Faculty RBAC test verification (`test_m9_predictions.py`), cold-start single-click demo onboarding (`demo/page.tsx`, `backend-startup-banner.tsx`, `readiness.test.mjs`), responsive layouts (`768px`–`1440px` and `320px`–`390px`), DPDP retention dry-run verification, and release documentation.

---

## 2. Module Completion Status (`M1`–`M10`)

Full criterion-by-criterion evidence is tracked in [docs/REQUIREMENT_TRACEABILITY.md](./REQUIREMENT_TRACEABILITY.md). Summary status:

| Module | Scope Summary | Audit Classification |
| --- | --- | --- |
| **M1** | Auth, RBAC, multi-institution domain registration, rotating HttpOnly refresh cookies, Brevo HTTPS email, Evaluation signup, Interactive Judge Demo, `120s` Render cold-start coordinator | **Implemented and verified** *(mocked Brevo HTTP in automated CI; live delivery tested when `BREVO_API_KEY` & verified sender are supplied)* |
| **M2** | Threat incident reporting (`INC-YYYY-NNNN`), image evidence handling (private Supabase bucket on real tenants; disabled `403` in demo/eval), triage state transitions, live notifications | **Implemented and verified** |
| **M3** | Phishing URL Random Forest & Message TF-IDF/LogReg models (SHA-256 build provisioning), rules-only harassment detector, `redact_pii()` Gemini fallback explainer, Login Anomaly alerts | **Implemented and verified** |
| **M4** | Interactive Threat Correlation Graph (`/app/threat-graph`, canvas + accessible list fallback, bounded `250` candidate incidents / `150` nodes, anti-transitive campaign splits) | **Implemented and verified** |
| **M5** | AI Security Analyst (`INV-YYYY-NNNN`, separated facts vs ML scores vs inferred links) & sequential Human Approval Queue (`/app/ai-analyst`, `/app/approvals`) | **Implemented and verified** |
| **M6** | Executive security dashboard (`/app`), comparative analytics & `Asia/Kolkata` heatmap (`/app/analytics`), pure-Python PDF & formula-safe CSV exports (`/app/analytics/reports`), tamper-evident audit log (`/app/audit-logs`) | **Implemented and verified** |
| **M7** | Account Exposure & Network Anomaly Telemetry Simulator (`/app/security-monitoring`, `.example.test` / RFC 5737 synthetic fixtures, `z`-score baseline, review & demo-only escalation) | **Simulated by design** |
| **M8** | Campus Digital Twin & Security Resilience Simulator (`/app/digital-twin`, 9-facility interactive isometric SVG campus + list view, 6 deterministic scenarios, checkpoint pause choices, Presentation Mode) | **Simulated by design** |
| **M9** | Predictive reporting-volume forecasting (`/app/predictions`, walk-forward backtest, `14d`/`45d` sufficiency thresholds, empirical dispersion band, Faculty department scope) & Cybersecurity Awareness Centre (`/app/awareness`, 8 modules / 48 questions, `<5` group suppression) | **Implemented and verified** |
| **M10** | DPDP Privacy Readiness Controls (`/privacy`, `/grievance`, `/app/profile` opt-in consents, separate optional vs full withdrawal, JSON export, password-verified erasure/anonymization, under-18 toggles, dry-run retention engine) | **Partially implemented** *(technical safeguards verified; no formal legal certification; external daily retention trigger & optional mailbox env vars unconfigured by default)* |
| **EXT** | External hackathon PDF problem statements *(absent from workspace)* | **Original specification unavailable** |

---

## 3. Honest Disclosure: Capability Boundaries

To prevent ambiguity for judges, reviewers, and deployment operators:
1. **Real Persisted Institutional Controls (`M1`–`M6`, `M9`–`M10`):** Institutional authentication, incident workflows, audit logging, PDF/CSV exports, consent ledgers, account erasure, and real-tenant analytics operate on SQLAlchemy/PostgreSQL persistence with strict server-side institution and role scoping.
2. **Synthetic Interactive Demo & Simulations (`M1.4`, `M7`, `M8`):** `CampusGuard Demo University` seeds fictional users (`Aarav Mehta`, `Dr. Priya Krishnan`, etc.) and fictional incidents per temporary workspace. M7 Security Monitoring displays clearly badged **"Simulated Campus Telemetry"** (`@demo-campus.example.test`, RFC 5737 IPs `192.0.2.x`/`203.0.113.x`), and M8 Digital Twin displays **"Campus Digital Twin — Simulated Environment"** with illustrative tabletop coefficients—neither touches real network hosts, live breach feeds, or external infrastructure.
3. **Statistical Estimates vs Attack Prediction (`M9`):** `/app/predictions` forecasts **aggregate incident reporting volume** using transparent statistical baselines (`seasonal_naive_7d`, trailing MA, damped OLS, prefix-tuned SES) over `Asia/Kolkata` days with empirical residual dispersion bands and `<5` department learner suppression. It never claims to predict individual cyberattacks, attackers, or statistical confidence intervals where history is insufficient (`<14d` for 7d forecast, `<45d` for 30d estimate). Note that inside temporary demo workspaces, seeded fixtures run deterministically in memory.
4. **Partially Implemented Operational & Legal Controls (`M10`, Live Email):**
   - DPDP readiness controls are technical engineering safeguards, **not** formal legal or regulatory certification.
   - Under-18 signup protection enforces an explicit guardian-attestation checkbox and server lock rather than external parental KYC verification.
   - `PRIVACY_CONTACT_EMAIL` and `GRIEVANCE_OFFICER_EMAIL` are optional environment variables (defaulting cleanly to `null` / `email_contact_configured: false` alongside the database-backed `/grievance` portal until monitored deployment addresses are configured).
   - Data retention (`python -m scripts.apply_retention` / `POST /api/admin/privacy/retention/apply`) must be triggered via an external scheduler (e.g., daily `02:00 UTC` GitHub Actions or Render Cron) because the single-worker Render Free service runs no in-process background cron loop.
   - Live Brevo transactional email delivery depends on configuring `BREVO_API_KEY` and verified `BREVO_SENDER_EMAIL` in Render; local and CI checks run `EMAIL_BACKEND=console` or mocked `httpx` transports.
5. **Future Capabilities (Out of Scope for Hackathon Freeze):** Automated firewall/account containment from AI briefs (M5 intentionally restricts recommendations to human-approved advisories), FIDO2 hardware MFA / SMS OTP, external SIEM/SOAR webhook ingestion, Redis-backed distributed rate limiting across multiple web workers, and paid dedicated compute tiers.

---

## 4. Required Production Environment Variables *(No Secrets Included)*

### Backend Web Service (`Render Free` via [render.yaml](../render.yaml))
- **Runtime & Hardening:** `PYTHON_VERSION` (`3.14.7`), `ENV` (`production`), `SHARE_MODE` (`true`), `ENABLE_TEST_ROUTES` (`false`), `COOKIE_SECURE` (`true`), `REQUIRE_ML_MODELS` (`true`), `OMP_NUM_THREADS` (`1`), `OPENBLAS_NUM_THREADS` (`1`)
- **Database & Pooling (`Supabase Session Pooler IPv4 :5432`):** `DATABASE_URL` *(private)*, `DB_SSL_MODE` (`require`), `DB_POOL_SIZE` (`5`), `DB_MAX_OVERFLOW` (`5`), `DB_POOL_RECYCLE` (`300`)
- **Auth & CORS / Proxy:** `SECRET_KEY` *(private, >= 32 bytes)*, `FRONTEND_BASE_URL` *(Vercel production origin)*, `CORS_ORIGINS` *(explicit origin list; never `*` with credentials)*, `FORWARDED_ALLOW_IPS` (`127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1`)
- **Private Storage & Build-Time ML Artifacts:** `STORAGE_BACKEND` (`supabase`), `SUPABASE_URL` *(private)*, `SUPABASE_SECRET_KEY` *(or `SUPABASE_SERVICE_ROLE_KEY`, private)*, `SUPABASE_STORAGE_BUCKET` (`incident-attachments`), `ML_MODELS_BUCKET` (`ml-models`), `ML_MODELS_RELEASE_PREFIX` (`releases/20261214T161922Z-375b7b5a`), `ML_URL_MODEL_SHA256`, `ML_MESSAGE_MODEL_SHA256`, `ML_METRICS_SHA256`
- **Email & Evaluation Features:** `EMAIL_BACKEND` (`brevo`), `BREVO_API_URL` (`https://api.brevo.com/v3/smtp/email`), `BREVO_API_KEY` *(private)*, `BREVO_SENDER_EMAIL` *(private verified sender)*, `BREVO_SENDER_NAME` (`CampusGuard`), `DEMO_MODE_ENABLED` (`true`), `EVALUATION_SIGNUP_ENABLED` (`true`), `DEMO_ALLOW_EXTERNAL_LLM` (`false`), `EVALUATION_ALLOW_EXTERNAL_LLM` (`false`), `REPORTING_TIMEZONE` (`Asia/Kolkata`)
- **Privacy & Optional AI Explainer:** `PRIVACY_POLICY_VERSION` (`dpdp-readiness-v1`), `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_RESPONSE_SLA_HOURS` (`48`), optional `PRIVACY_CONTACT_EMAIL`, optional `GRIEVANCE_OFFICER_EMAIL`, optional `GEMINI_API_KEY`

### Frontend Web App (`Vercel Hobby` via [frontend/.env.example](../frontend/.env.example))
- `BACKEND_INTERNAL_URL`: Server-only Render backend origin used by Next.js `/api/:path*` proxy ([frontend/src/proxy.ts](../frontend/src/proxy.ts)); never exposed to browser clients.
- `NEXT_PUBLIC_API_URL`: Must remain **unset** in production so cookies and API calls stay same-origin through Vercel.

---

## 5. Judge Access, Guided Tour & Cold-Start Behavior

### Entry URLs
- **Production Website:** `https://forge-hackathon-nine.vercel.app`
- **Landing & Primary Entry:** `/` (`Explore Live Demo` CTA -> `/demo`)
- **Interactive Role Selector:** `/demo` (`Student`, `Faculty`, `Administrator`, zero registration required)
- **Personal Email Evaluation Onboarding:** `/register` -> **Personal Email — Explore CampusGuard** *(for judges wishing to test inbox verification, login, incident creation, and password reset)*
- **Sign In & Trust Pages:** `/login`, `/privacy`, `/grievance`

### Interactive 12-Step Guided Tour (`DemoGuidedTour`)
Selecting **"Start with interactive 12-step guided tour"** on `/demo` walks reviewers smoothly across all personas with automatic role-switch action buttons:
1. **Scan suspicious content** (`Student` -> `/app/scan`) — run built-in harmless sample URLs/messages through ML + heuristic checks.
2. **Submit an incident** (`Student` -> `/app/report`) — report scan findings into a tracked `INC-YYYY-NNNN` ticket.
3. **Inspect Faculty department insights** (`Faculty` -> `/app/predictions`) — switch cleanly to `Dr. Priya Krishnan` and inspect strictly department-scoped reporting indicators (`Department Scope Only`) and `<5` privacy protections.
4. **Switch to Administrator & triage incidents** (`Administrator` -> `/app/incidents`) — transition status (`Under review -> Investigating`) with reporter-visible vs internal notes.
5. **Inspect Threat Graph (M4)** (`Administrator` -> `/app/threat-graph`) — inspect correlated indicators and potential campaigns, toggling Graph vs List views.
6. **Generate brief & submit proposals (M5)** (`Administrator` -> `/app/ai-analyst`) — generate `INV-YYYY-NNNN` briefs separating verified facts from ML signals and submit advisory recommendations.
7. **Review Human Approval Queue (M5)** (`Administrator` -> `/app/approvals`) — approve or reject advisory proposals with reviewer reasoning.
8. **Explore Security Monitoring (M7)** (`Administrator` -> `/app/security-monitoring`) — switch synthetic telemetry scenarios (`Authentication failure burst`), review exposures, and escalate into demo incidents.
9. **Explore Digital Twin (M8)** (`Administrator` -> `/app/digital-twin`) — start a guided resilience drill, pause at `"Decision (N choices)"`, compare outcome trajectories, or open Presentation Mode (`Esc` closes).
10. **Inspect Analytics, Predictions & Reports (M6 & M9)** (`Administrator` -> `/app/analytics/reports`) — review comparisons, period trends, statistical volume forecasts, and PDF/CSV downloads.
11. **Complete Awareness Lesson & Quiz (M9)** (`Student` -> `/app/awareness`) — finish a phishing safety lesson & server-graded quiz, then inspect `<5` privacy-suppressed analytics under Administrator.
12. **Verify audit logs & student status (M2–M9)** (`Administrator` -> `/app/audit-logs`) — review immutable security audit events across monitoring scenarios, Digital Twin decisions, approvals, exports, and student alerts.

### Render Free Cold-Start Handling
- **Build-Time ML Provisioning:** `render.yaml` downloads and SHA-256-verifies `url_model.joblib` (`22.53 MiB`) and `message_model.joblib` (`1.12 MiB`) during the Render build stage (`python -m scripts.provision_ml_models --require-models`) so runtime startup boots directly without waiting on model downloads.
- **Measured Live Wake Probe:** Cold wake on `https://forge-hackathon-nine.vercel.app` measured `43,250 ms` on `/api/health` followed by `/api/ready` (`7,319.5 ms`), fitting well within the `120s` bounded recovery window (`frontend/src/lib/api/readiness-core.ts`).
- **Single-Click Demo Onboarding Safeguard:** Clicking any persona on `/demo` during cold start displays a single calm connection banner (`"Preparing your campus workspace..."` — indeterminate progress bar, no misleading percentages), awaits `ensureBackendReady()`, and dispatches **exactly one** `POST /api/demo/start` request once ready. Authenticated sessions rely on an in-memory access token plus an `HttpOnly` refresh cookie (`POST /api/auth/refresh`); anonymous guest visits to `/` or `/demo` prior to sign-in will emit one expected HTTP `401` on the initial refresh probe while the UI remains ready.

---

## 6. Verified Test Counts, Benchmarks & E2E Evidence

*(Verified locally against isolated SQLite schemas mirroring Supabase PostgreSQL revision `9c2d4e8a1b07`:)*
- **Backend Automated Test Suite (`pytest -v -W default`):** **`158 passed, 0 failed`** (`1` upstream `StarletteDeprecationWarning`; `0` project warnings). Includes Phase 14A Faculty RBAC verification across `14` administrative routes (`test_faculty_strict_department_scope_and_admin_endpoint_denials`) and extended UUID audit-log preservation assertions (`test_write_audit_log_preserves_uuid_entity_ids`).
- **Frontend Automated Test Suite (`node --test tests/*.mjs`):** **`18 passed, 0 failed`** (`6` Digital Twin engine/math determinism tests + `12` frontend cold-start readiness recovery tests covering `5s`, `15s`, `30s`, `45s`, `60s`, `90s` delays, `>120s` outage recovery, manual retry, single-POST demo wait, and non-idempotent mutation safety).
- **Frontend Static & Build Checks:** `eslint` (`0` errors/warnings), `tsc --noEmit` (`0` errors), and `next build` (**`36` routes** compiled cleanly).
- **Retention Dry-Run Verification:** Isolated migration + seeded 400-day aged rows executed `python -m scripts.apply_retention --dry-run` (`[DRY-RUN] expired_verification_tokens=1, expired_password_reset_tokens=1, expired_refresh_tokens=1, aged_login_history=1, aged_scan_results=1, aged_read_notifications=1, expired_demo_workspaces=0`) with `0` rows deleted.
- **Headless Chromium CDP End-to-End & Responsive Validation:**
  - **Path A (Instant Judge Demo + Student -> Faculty -> Admin -> Approval -> Restart -> Exit):** Completed in **`19.4s`** (`0` console errors, `0` authenticated non-OK HTTP responses, `0` 5xx responses).
  - **Path B (Personal Evaluation Signup + Token Verification + Login + RBAC Isolation + Password Reset + Re-Login):** Completed in **`9.0s`** (`0` console errors, `0` authenticated non-OK HTTP responses, `0` 5xx responses).
  - **Path C (Threat Graph + Security Monitoring + Digital Twin Presentation/Simulation + Predictions + Awareness Analytics + Simultaneous Judge D Workspace Isolation + PDF/CSV Export):** Completed in **`13.0s`** (`pdfBytes=5970` `%PDF-` header, `18`-line formula-safe CSV, strict cross-context workspace isolation verified).
  - **5-Viewport Responsive Sweep (`1440×900`, `1366×768`, `768×1024`, `390×844`, `360×800` across `/demo`, `/app`, `/app/digital-twin`, `/app/predictions`, `/app/awareness`):** **`25/25` checks passed with `0` horizontal overflow offenders**.
  - **Latest Synthetic Verification Screenshots:**
    - [83_demo_selection.png](./screenshots/83_demo_selection.png) (`/demo` 3-persona launch & 12-step guided tour opt-in)
    - [84_faculty_department_insights.png](./screenshots/84_faculty_department_insights.png) (`Dr. Priya Krishnan` Faculty department-scoped `/app/predictions` & restricted sidebar)
    - [85_evaluation_registration.png](./screenshots/85_evaluation_registration.png) (`/register` Personal Email Evaluation account flow)

---

## 7. Production Verification Checklist & Rollback Procedure

### Post-Push Manual Deployment Verification Checklist
1. Confirm GitHub `main` contains all 3 Phase 14A release commits and **zero** untracked secrets, `.env*`, `.db`, `.joblib`, or backup artifacts.
2. Allow Vercel (`frontend/`) and Render (`backend/`) to build from the synchronized `main` commit (or trigger manual deploy in each dashboard when ready).
3. Probe `GET https://<vercel-host>/api/health` and `GET https://<vercel-host>/api/ready` -> confirm `{"status":"ready","database":"ok","ml_models":"loaded"}` once cold boot completes.
4. Open `https://forge-hackathon-nine.vercel.app/`, launch **Explore Live Demo -> Student**, switch **Student -> Faculty** (`/app/predictions` shows **Department Scope Only**) -> **Administrator**, open **Digital Twin**, **Threat Graph**, **Security Monitoring**, **AI Analyst**, and confirm **Exit Demo** cleanly returns to `/`.
5. Confirm `GET /api/predictions/overview` returns `403` when requested under a Faculty session and normal institutions show zero demo seed contamination.

### Rollback Plan (`No Schema Destructive Steps Needed`)
Because Phase 14A requires **zero database schema changes** (Supabase remains stably at Alembic revision `9c2d4e8a1b07`, backward-compatible with `cad137c` and earlier M9 releases):
1. Identify the last known-good baseline commit prior to Phase 14A (`cad137c`, or earlier pre-Phase-13 release `6076972`).
2. In Render Dashboard -> **Events / Deploys** (and Vercel Dashboard -> **Deployments**), trigger **Redeploy** on the previous successful deployment for `cad137c` (or run `git revert` on `main` if rolling forward cleanly).
3. **Do NOT drop or downgrade PostgreSQL revision `9c2d4e8a1b07`**; all existing users, institutions, privacy records, and reports remain intact without downtime.
