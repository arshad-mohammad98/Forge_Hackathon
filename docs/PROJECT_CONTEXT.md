# AI-Powered Intelligent Cybersecurity Platform for Educational Institutions

## Overview

The **AI-Powered Intelligent Cybersecurity Platform for Educational Institutions** is a multi-institution web platform designed to help schools, colleges, and universities detect, investigate, and respond to cyber threats collaboratively. Students and faculty submit suspicious emails, messages, URLs, or security incidents; machine learning and LLM components analyze threat signals and link related incidents across the institution; and administrators review AI-generated investigations and proposed response plans before approving any action, with every consequential step recorded in an immutable audit log.

### Core Loop

```text
Report -> AI analysis -> Link related incidents -> AI-suggested response -> Admin approval -> Audit log
```

---

## Tech Stack & Confirmed Deployment Constraints

- **Milestones & Budget:** Hosting budget **INR 0** | Target feature completion **28 December 2026** | Hackathon deadline **31 December 2026** | Dev host Windows (`Google Antigravity`) -> Source repository **GitHub**.
- **Frontend:** Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Recharts, `react-force-graph` — hosted on **Vercel Hobby** (`src/proxy.ts` runtime API proxy).
- **Backend:** FastAPI, SQLAlchemy, Alembic, Pydantic (`uvicorn --workers 1`) — hosted on **Render Free Web Service**.
- **Database:** SQLite for local development; **Supabase PostgreSQL** (`psycopg[binary]`, Session Pooler `5432` with `sslmode=require` & `prepare_threshold=None`) for deployment.
- **File Storage:** Local disk (`UPLOAD_DIR`) in development; **Supabase Private Storage** (`incident-attachments`, server-proxied behind backend RBAC) for deployment.
- **Email:** Dev `console` (blocked in production) or **Brevo Transactional Email HTTPS API** (`EMAIL_BACKEND=brevo`, port `443`) for deployment.
- **Machine Learning:** `scikit-learn` (single-copy `@lru_cache` with deterministic `rules-only` fallback and honest degraded reporting).
- **LLM Explanations:** Gemini API (`gemini-2.5-flash` optional) with deterministic plain-language template fallback.
- **Authentication & Password Hashing:** In-memory short-lived JWT access tokens + rotating `httpOnly` refresh cookies; Argon2 (`argon2id`) primary with bcrypt verification fallback.

---

## Domain Model Reference

### User Roles

- `student` — Submits threat reports, views own report statuses, receives notifications, and accesses awareness resources.
- `faculty` — Submits threat reports, views own report statuses, receives notifications, and accesses awareness resources.
- `admin` — Institution-scoped security administrator; reviews incidents, investigates AI findings, approves or rejects proposed response plans, and inspects institution dashboards and audit logs.
- `super_admin` — Platform-level administrator managing institution onboarding, institution admin approvals, and cross-platform governance.

### Account Statuses

- `pending_verification`
- `pending_approval`
- `active`
- `suspended`

### Incident Statuses

- `new`
- `under_review`
- `investigating`
- `resolved`
- `closed`

---

## Foundation Database Schema

All tables use string UUID (`String(36)`) primary keys (except 1:1 profile tables keyed by `user_id`) and SQLite/PostgreSQL-compatible types:

- **`institutions`** — Multi-tenant root (`id`, `name`, `code` unique, `email_domain`, `is_active`).
- **`departments`** — Scoped to `institutions.id` (`unique(institution_id, name)`).
- **`users`** — Scoped to `institutions.id` (nullable only when `role = super_admin`), optional `departments.id`, lowercase unique `email`, `role` (`UserRole`), `status` (`AccountStatus`), `password_hash`, `email_verified`, `consented_at`, `ai_redacted_llm_consent`, `optional_analytics_consent`, `is_minor`, `guardian_consent_confirmed`, `consent_withdrawn_at`, `erased_at`, `last_login_at`.
- **`consent_records`** — Append-only per-user consent ledger tracking purpose, grant/withdrawal status, policy version, and source.
- **`privacy_grievances`** — Data Principal rights and grievance requests (`reference`, `institution_id`, `user_id`, category, status, resolution note) scoped per institution.
- **`student_profiles`** — 1:1 with `users.id` (`enrollment_number`, `course`, `current_year`, `semester`).
- **`staff_profiles`** — 1:1 with `users.id` for `faculty` and `admin` (`employee_id`, `designation`).
- **`admin_invitations`** — Scoped to `institutions.id`; stores SHA-256 `code_hash`, `created_by` and `used_by` referencing `users.id`, `expires_at`, `used_at`.
- **`email_verification_tokens`** — Belongs to `users.id`; stores SHA-256 `token_hash`, `expires_at`, `used_at`.
- **`refresh_tokens`** — Belongs to `users.id`; stores SHA-256 `token_hash`, `expires_at`, `revoked_at`.
- **`login_history`** — Optional `users.id` FK (`SET NULL`), `email_attempted`, `success`, `ip_address`, `user_agent`, `created_at`.
- **`audit_logs`** — Optional `institutions.id` and `actor_user_id` (`users.id`) FKs, `action`, `entity_type`, `entity_id`, `metadata` (JSON), `ip_address`, `created_at`; indexed on `(institution_id, created_at)` and `action`.
- **`incidents.ai_*`** — Extended with `category`, `ai_risk_score`, `threat_score`, `ai_classification`, `ai_signals` (JSON), `ai_summary`, and `ai_model_version` for synchronous AI triage and background explanation generation.
- **`scan_results`** — Standalone link/message threat scan history scoped to `user_id` and `institutions.id`, storing only a 200-char `input_preview`, `input_sha256` digest, `category`, `risk_score`, `threat_score`, `classification`, `signals` (JSON), `explanation`, and `model_version` (never full submitted text).
- **`login_anomalies`** — Institution-scoped advisory login anomalies (`institution_id`, optional `user_id`, `email_attempted`, `anomaly_score`, `signals` JSON, `status` [`open | reviewed | dismissed`], `detected_at`, `reviewed_by`, `reviewed_at`, `review_note`).
- **`investigations`, `investigation_evidence`, `investigation_counters`, `response_recommendations`, `approval_decisions`** — Institution-scoped Module M5 investigation intelligence (`INV-YYYY-NNNN`), categorized evidence snapshots (`observed_fact | ml_classification | inferred_relationship | correlation_indicator`), server-catalogued response proposals (`REC-YYYY-NNNN-V{ver}-{idx}`), and optimistic-concurrency human decision ledgers (`approve | reject | request_revision`).
- **`monitoring_workspaces`, `monitoring_exposures`, `monitoring_events`** — Institution-scoped Module M7 educational security monitoring simulator tables persisting active synthetic scenario selection (`normal | after_hours | auth_burst | traffic_spike`), fictional `@demo-campus.example.test` exposure findings (`exposed | no_exposure`, review state), and statistical `z`-score anomaly events (`MON-{NRM|AFT|AUT|TRF}-NNN`, review/dismiss state, and demo-only `linked_incident_id`).

---

## Authentication & Onboarding Flow (P1)

- **Public Institution Lookups:** `GET /api/institutions` (returns `id`, `name`, `code` for active institutions) and `GET /api/institutions/{id}/departments` (returns scoped departments).
- **Role-Specific Registration:** `POST /api/auth/register/student`, `POST /api/auth/register/faculty`, and `POST /api/auth/register/admin` assign `UserRole` strictly by endpoint (schemas use `extra="forbid"` to reject unknown fields including `role`), require active institutions, enforce institution `email_domain` and department scoping, require student `terms_accepted` consent, and require an unexpired unused `AdminInvitation` hash for admin signup.
- **Email Verification & Anti-Enumeration:** All new registrations start as `pending_verification` with a 32-byte URL-safe token (stored as SHA-256 `token_hash`, 24h TTL) delivered via `EmailService` (`EMAIL_BACKEND=console` prints links in dev mode only). `POST /api/auth/verify-email` marks the token used and transitions students to `active` and faculty/admins to `pending_approval`. `POST /api/auth/resend-verification` always returns a generic `200` message.
- **Rate Limiting & Auditability:** `app/core/rate_limit.py` applies an in-memory per-IP sliding window (`10 req/min`, replace with Redis in production) to register, verify, and resend endpoints; `audit_logs` records `user.registered`, `admin_invitation.used`, and `user.email_verified`.
- **Login, JWT Access & Rotating Refresh Sessions:** `POST /api/auth/login` verifies credentials, `email_verified`, and `active` status (returning generic `401` on invalid credentials and safe `403` status errors on unverified/pending/suspended accounts), logs all attempts in `login_history` + `audit_logs`, enforces an in-memory 5-failure / 15-minute brute-force lockout (`429`) per IP and email, returns a 15-minute HS256 JWT (`sub`, `role`, `institution_id`, `type="access"`), and sets an opaque random refresh token in an `httpOnly`, `SameSite=Lax`, `path=/api/auth` cookie (`Secure` when `ENV=production`; `SECRET_KEY` placeholder/missing fails startup in production).
- **Rotation, Reuse Detection, Logout & Profile:** `POST /api/auth/refresh` rotates the refresh cookie and revokes all user refresh tokens if a revoked token is replayed (`auth.refresh_reuse_detected`). `POST /api/auth/logout` revokes the refresh token and clears the cookie. `GET /api/auth/me`, `POST /api/auth/change-password` (revokes all refresh tokens), and `GET /api/auth/login-history` require a DB-verified active `get_current_user`.
- **RBAC & Institution Scoping Dependencies:** `app/api/deps.py` provides `get_current_user` (always reloads user, role, and active status from the DB), `require_roles(*roles)`, `get_institution_scope` (`super_admin` is the only unscoped role), and `require_institution_record` (returns `404` on cross-institution access). Development-only `/api/_test/*` routes validate role dependencies when `ENV=development`.
- **Approval Workflow, Invitations & Institution Onboarding:** `app/api/users_admin.py` and `app/services/user_service.py` implement `GET /api/admin/users/pending` (`admin` sees institution `pending_approval` faculty; `super_admin` sees `pending_approval` admins), `POST /api/admin/users/{id}/approve|reject|suspend|reactivate` (enforcing `404` cross-institution isolation, no self-approval/self-suspension, email notifications on approval/rejection, and full refresh token revocation on suspension), paginated `GET /api/admin/users` (default 20, max 100), `POST/GET /api/admin/invitations` + `/revoke` (super_admin only; plain code returned once, only SHA-256 hash stored), and `POST/GET /api/superadmin/institutions` + `/{id}/departments`, with `audit_logs` recorded on every action.

---

## Incident Reporting & Attachment Pipeline (P2)

- **Schema & Atomic References (`incidents`, `incident_attachments`, `incident_counters`, `incident_notes`, `incident_events`):**
  - `incidents` stores `institution_id`, per-institution unique `reference` (`INC-YYYY-NNNN`), `reporter_id`, copied `department_id`, `type`, `description`, `suspicious_url`, `severity`, `status` (default `new`), `assignee_id`, `resolution_*`, timestamps, and empty `ai_*` columns reserved for P3; indexed on `(institution_id, status)`, `(institution_id, created_at)`, and `(reporter_id)`.
  - `incident_counters` (`(institution_id, year)` composite PK, `last_number`) generates `INC-YYYY-NNNN` atomically inside the same database transaction as the incident insert.
  - `incident_attachments` records safe `original_filename` metadata, random UUID `stored_filename`, canonical `content_type`, and `size_bytes`.
  - `incident_notes` stores plain-text notes (`body` <= 5000 chars) with `visibility` (`internal` | `reporter_visible`), indexed on `(incident_id, created_at)` and `(incident_id, visibility)`.
  - `incident_events` records the per-incident lifecycle timeline (`created`, `status_changed`, `assigned`, `severity_changed`, `note_added`, `resolved`, `reopened`) with optional `actor_id`, `from_value`, `to_value`, separate from global `audit_logs`.
- **Severity & Lifecycle Rules:** `app/services/severity_rules.py` assigns initial deterministic severity (`malware`/`data_exposure` -> `high`, `phishing` with URL -> `medium`, `suspicious_login` -> `medium`, `other`/URL-less `phishing` -> `low`) until replaced by the AI classifier in P3. `app/services/incident_rules.py` enforces strict status transitions (`new -> under_review -> investigating -> resolved -> closed`, plus `investigating -> under_review` and `resolved -> investigating` reopen), returning `409` on invalid skips/closed transitions; viewing an incident never auto-advances status.
- **Reporter Endpoints & Upload Safety:** `POST /api/incidents` (`student`, `faculty` only; `10/hour/user` rate limit) validates descriptions (`10..5000` chars) and `http`/`https` `suspicious_url` values (`<=2048` chars, zero embedded credentials, never fetched) with Pydantic (`IncidentCreatePayload`), validates up to 3 PNG/JPEG/WEBP images (`<=5 MB` each) strictly by magic bytes (`app/services/file_service.py`), writes random UUID filenames under `backend/uploads/incidents/<institution_id>/`, and logs `incident.created` (`type` and `reference` metadata only) to `audit_logs`. `GET /api/incidents/mine`, `GET /api/incidents/{id}`, `POST /api/incidents/{id}/notes` (forces `reporter_visible`, rejects `closed` incidents with `409`), and `GET /api/incidents/{id}/attachments/{attachment_id}` use dedicated reporter schemas (`ReporterIncidentDetail`, `ReporterIncidentNote`, `ReporterIncidentEvent`) filtering notes strictly to `reporter_visible` and timeline strictly to status changes/resolution/reopen (no internal notes, assignee IDs/emails, AI internals, assignment/severity events, or disk paths).
- **Admin Triage & Workflow (`app/api/admin_incidents.py`):** Protected by `require_roles(UserRole.ADMIN)` and `get_institution_scope`/`require_institution_record` (`404` across institutions): `GET /api/admin/incidents` (filters for `status`, `severity`, `type`, `assignee_id`, `department_id`, `date_from`/`date_to`, `search` on reference/description, `newest`/`severity` sorting, pagination), `GET /api/admin/incidents/{id}`, `PATCH /api/admin/incidents/{id}/assign` (same-institution active `admin` or `null`), `PATCH /api/admin/incidents/{id}/severity` (requires `reason`), `POST /api/admin/incidents/{id}/status` (enforces `resolution_summary` + `resolution_outcome` + sets `resolved_at` when resolving; sets `closed_at` when closing; clears `resolved_at` + records `reopened` when reopening), and `POST /api/admin/incidents/{id}/notes` (`internal` | `reporter_visible`). Assignment, severity override, status change, resolution, and note creation write `audit_logs` entries without logging note body text.
- **Notifications, Announcements, Dashboard & Audit Viewer (`notifications`, `admin_dashboard.py`, `admin_audit.py`):**
  - `notifications` stores institution- and user-scoped alerts (`incident_submitted`, `incident_status`, `incident_assigned`, `incident_note`, `critical_alert`, `announcement`, `account`) with relative frontend links and `read_at`. `app/services/notification_service.py` dispatches notifications from incident workflows (including `critical_alert` to all active institution admins on high/critical submissions, reporter updates on status/resolution/visible notes, and assignee/admin alerts on reporter replies, without leaking note bodies). `app/api/notifications.py` provides `GET /api/notifications`, `/unread-count`, `POST /{id}/read`, `POST /read-all` (strictly scoped to caller's `user_id`), and `POST /api/admin/announcements` (broadcasts plain-text alerts to active institution users + audit log).
  - `app/api/admin_dashboard.py` computes institution-scoped SQL aggregations (`GET /api/admin/dashboard/summary`, zero-filled `timeseries` up to 180 days, `by-department` risk weighted `critical=10, high=6, medium=3, low=1`, and sanitized 15-item `recent-activity`), plus faculty-only `GET /api/faculty/department-summary` returning aggregate counts only for the caller's department.
  - `app/api/admin_audit.py` provides read-only `GET /api/admin/audit-logs` (`admin` institution-scoped; `super_admin` platform-wide) and `GET /api/admin/audit-logs/export` (CSV capped at 5,000 rows with `'=`/`'+`/`'-`/`'@` CSV-injection neutralization).
  - `backend/scripts/seed_demo_incidents.py` idempotently seeds 60 `[SYNTHETIC DEMO]` DIT incidents across 90 days with `.example.test` correlated clusters, extra demo users, notes, and events, refusing execution when `ENV=production`.

---

## AI Threat Detection & Explanation Pipeline (M3)

### Text & URL Pipeline Diagram

```text
  [Raw Input: message text / URL (<= 10,000 chars)]
                     │
       extract_urls_from_text()  (http/https & bare www.; pure URL -> input_type="url")
       ┌─────────────┴──────────────────────────┐
       ▼                                        ▼
  Extracted & Explicit URLs              Clean Message Text (URLs removed)
  (`app/ml/features.py` Set E)           ┌──────┴──────────────────────┐
  - Scheme+host+path ONLY                ▼                             ▼
    (query/fragment excluded        Scam / Phishing Track         Threat / Harassment Track
    from keywords & lengths;        - Message ML (`class_weight   - Benign idiom / tech /
    log-scaled `query_length`)        ="balanced"`, sigmoid         negation masking
  - Prototype major-domain            calibrated on 5,158 rows)   - 6 transparent threat rules
    allowlist (`MAJOR_ALLOWED_DOMAINS`,   - 12 scam & money rules   (`rules-only` model_version)
    exact registered domain)        └──────┬──────────────────────┘
       │                                   ▼
       └───────────────────────► `analysis_service.py`
                                 - `category`: scam_phishing | threat_harassment | none
                                 - `risk_score = max(scam_score, threat_score)`
                                 - `threat_score` (0–100; >=35 concerning, >=60 threatening)
                                 - Tagged signals (`message` / `url` / `threat`) + recs
                                           │
                                           ▼  Trusted signals & scores ONLY;
                              `app/ai/explainer.py`  content <= 2,000 chars isolated
                              Gemini API (8s, 1 retry) in `UNTRUSTED DATA` delimiter
                              -> Pydantic `{explanation}` + URL/Markdown Sanitizer
                              -> Fallback: plain-language template
                                           │
                                           ▼
                             Advisory Result Returned
                             (NEVER auto-triggers actions;
                              human admin approval required)
```

### Categories, Thresholds & Scoring Formulas

- **Categories (`category`):** `scam_phishing`, `threat_harassment`, or `none`.
- **Classification Thresholds (unchanged):**
  - `scam_phishing` / `none`: `0 – 34` `safe`, `35 – 69` `suspicious`, `70 – 100` `phishing`.
  - `threat_harassment`: `35 – 59` `concerning`, `60 – 100` `threatening` (with `risk_score = max(scam_score, threat_score)`). Explicit direct-threat rule hits set a minimum `threat_score` of `65`.
  - Incident Severity Mapping: `threat_harassment` + `threatening` -> `high` (or `critical` when weapons, explosives, shootings, or named campus groups/places match); `concerning` -> `medium`; `scam_phishing` >= `85` -> `critical`, `70–84` -> `high`, `35–69` -> `medium`. Final incident severity takes `max(rule_severity, ai_severity)`.
- **Single-Channel & Combined Formulas:**
  - Message/URL scam score: `round(clamp(0.50 * (ml_probability * 100) + 0.50 * rule_score, 0, 100))`. On exact registered major-domain allowlist matches (`google.com`, `microsoft.com`, `moodle.com`, `wikipedia.org`, `github.com`, etc.) with zero explicit red flags (`@`, IP host, punycode, non-standard port), unknown-host heuristic signals are suppressed and ML uncertainty contribution is damped to `<= 22` (`safe`); lookalike domains like `google.com.evil.example.test` or `paypal-google.com` never match.
  - Combined message + URL scam score: `round(clamp(max(msg_scam, url_scam) + min(15, 0.20 * min(msg_scam, url_scam)), 0, 100))` so a clean second channel never dilutes a real scam or threat.

### Documented Rule Weights (`analysis_service.py`)

| Signal Code | Category / Source | Weight | Trigger Summary |
| --- | --- | ---: | --- |
| `MSG_MONEY_REQUEST` | `scam_phishing` (`message`) | 45 | Direct request to send, transfer, pay, wire, or deposit money/currency |
| `MSG_GIFT_CARD_CRYPTO` | `scam_phishing` (`message`) | 38 | Gift cards, voucher codes, cryptocurrency wallets, or UPI payment demands |
| `MSG_CREDENTIALS_OTP` | `scam_phishing` (`message`) | 35 | Requests for password, OTP, MFA code, CVV, card number, ATM PIN, bank/IFSC |
| `MSG_FEE_FOR_OPPORTUNITY` | `scam_phishing` (`message`) | 35 | Processing/registration fee required to claim job, internship, or scholarship |
| `MSG_PRIZE_LOTTERY` | `scam_phishing` (`message`) | 32 | Lottery, raffle, jackpot, free grant, or "you have won" prize claims |
| `MSG_CURRENCY_AMOUNT` | `scam_phishing` (`message`) | 30 | Explicit currency amount (`usd`, `inr`, `rs`, `$`, `₹`) paired with payment/lure wording |
| `MSG_LINK_MISMATCH` | `scam_phishing` (`message`) | 30 | Displayed link/anchor domain differs from actual target URL host |
| `MSG_FAKE_INVOICE` | `scam_phishing` (`message`) | 28 | Overdue invoice, unauthorized debit, or billing penalty demands |
| `MSG_URGENT_MONEY` | `scam_phishing` (`message`) | 25 | Urgency phrasing (`urgent`, `immediately`, `asap`) combined with money/fee wording |
| `MSG_AUTHORITY_IMPERSONATION` | `scam_phishing` (`message`) | 24 | Claims Principal, HOD, Dean, IT Helpdesk, Registrar, or Bank Security authority |
| `MSG_URGENCY` | `scam_phishing` (`message`) | 22 | Account suspension warnings, short countdowns, or final-warning pressure |
| `MSG_UNUSUAL_ATTACHMENT` | `scam_phishing` (`message`) | 20 | Executable/archive/macro extensions (`.exe`, `.zip`, `.xlsm`) or macro lures |
| `URL_IP_HOST` | `scam_phishing` (`url`) | 30 | Raw IPv4/IPv6 host instead of institutional domain |
| `URL_AT_SYMBOL` | `scam_phishing` (`url`) | 25 | Embedded `@` in authority/path masking real host (never suppressed) |
| `URL_PUNYCODE` | `scam_phishing` (`url`) | 25 | Punycode `xn--` host label (never suppressed) |
| `URL_BRAND_MISMATCH` | `scam_phishing` (`url`) | 25 | Brand keyword in host outside brand's own registered domain (query ignored) |
| `URL_SUSPICIOUS_KEYWORDS` | `scam_phishing` (`url`) | 12–28 | Security/credential keywords in host or path only (query ignored) |
| `URL_NON_STANDARD_PORT` | `scam_phishing` (`url`) | 18 | Non-standard HTTP/HTTPS port (never suppressed) |
| `URL_RISKY_TLD` / `URL_SHORTENER` | `scam_phishing` (`url`) | 15 | High-abuse TLD or link shortener domain |
| `URL_HIGH_ENTROPY_HOST` / `URL_MANY_SUBDOMAINS` | `scam_phishing` (`url`) | 12 / 6–12 | Randomized host entropy >= 3.5 or multiple nested subdomains |
| `URL_PERCENT_ENCODING` / `URL_LONG_PATH` | `scam_phishing` (`url`) | 10 / 8 | Repeated `%XX` encoding or path > 40 / base URL > 90 (query ignored) |
| `URL_PLAIN_HTTP` | `scam_phishing` (`url`) | 6 | Unencrypted `http://` warning only (`https` never reduces score) |
| `THREAT_WEAPON_OR_MASS_HARM` | `threat_harassment` (`threat`) | 90 | Weapons/explosives/shooting targeting campus, class, hostel, or groups |
| `THREAT_DIRECT_VIOLENCE` | `threat_harassment` (`threat`) | 75 | Direct threats of harm (`I will kill you`, `I will slap you`, `beat you`, `watch your back`) |
| `THREAT_SELF_HARM_INCITEMENT` | `threat_harassment` (`threat`) | 75 | Directed self-harm encouragement (`you should die`, `kill yourself`, `kys`) |
| `THREAT_BLACKMAIL_EXTORTION` | `threat_harassment` (`threat`) | 70 | Coercive leak/exposure demands unless paid |
| `THREAT_STALKING_DOXXING` | `threat_harassment` (`threat`) | 65 | Physical tracking (`I know where you live`, `following you`, standing outside dorm) |
| `THREAT_ABUSE_HARASSMENT` | `threat_harassment` (`threat`) | 35–55 (`mild` 35–38, `high` 45–55) | Documented severity-leveled word list (`ABUSIVE_TERM_LEVELS`) + intimidation phrases for directed personal attacks (max level taken, bounding non-violent abuse into `concerning`, 35–59) |

- **Explainer Isolation (`app/ai/explainer.py`):**
  - Calls Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL`) via `x-goog-api-key` header with an `8.0s` timeout and max `1` retry; wraps user text (`<= 2,000` chars) inside `UNTRUSTED DATA` markers, validates `{explanation}` with Pydantic `extra="forbid"`, strips URLs/markdown, caps output at `<= 4` sentences / `<= 700` chars, falls back cleanly to category-aware templates (`scam_phishing`, `threat_harassment`, `none`), and **never mutates scores, category, classification, or recommendations**.

### Scan API, Incident AI Integration & Login Anomaly Detection (P3.2 / M3)

- **Standalone Scan API (`app/api/scan.py`):** Authenticated active users run `POST /api/scan` (`content` `<=10,000` chars and/or `url`; pure-URL content classifies as `input_type="url"`; rate-limited `20/hour/user`), persisting `input_preview` (`200` chars), `input_sha256`, `category`, `risk_score`, `threat_score`, and `classification` in `scan_results`, auditing `scan.executed` without raw text, and returning `GET /api/scan/history` scoped strictly to the caller. Admins inspect `GET /api/scan/model-info` for active `model_version`, `threat_model_version` (`rules-only`), `data_source`, `FEATURE_SET_E`, removed features, and `metrics.json`.
- **Incident AI Triage & Reanalysis:** `create_incident` runs `analyze_content` synchronously (fail-open inside `try/except`), stores `category`, `ai_risk_score`, and `threat_score`, maps `threat_harassment` + `threatening` -> `high` (or `critical` on weapon/group threats), applies `max(rule_severity, ai_severity)` while recording a `system-assigned` `severity_changed` event if elevated, triggers admin `critical_alert` notifications using the final severity, and populates `ai_summary` via a FastAPI `BackgroundTask` with safe fallback. `POST /api/admin/incidents/{id}/reanalyze` (admin, institution-scoped) refreshes AI fields, writes an `ai_reanalyzed` event + `audit_log`, and `AdminIncidentDetail` exposes `ai_analysis` (`category`, `score`, `threat_score`, `classification`, `signals`, `summary`, `model_version`, `threat_model_version`, `disclaimer`), while `ReporterIncidentDetail` omits all scores/categories/signals and surfaces only `priority_notice`.
- **Login Anomaly Detection (`app/services/login_anomaly_service.py` & `app/api/admin_security.py`):** Evaluates 6 transparent rule detectors on `login_history` (`LOGIN_BRUTE_FORCE_ACCOUNT`, `LOGIN_PASSWORD_SPRAY`, `LOGIN_SUCCESS_AFTER_FAILURES`, `LOGIN_NEW_IP` requiring `>=5` prior successes, `LOGIN_UNUSUAL_HOUR`, `LOGIN_MULTIPLE_IPS_SHORT_WINDOW`) plus an optional `IsolationForest` (`random_state=42`) on per-user per-day aggregates (`failure_rate`, `distinct_ips`, `hour_spread`, `attempts`) when `>=10` user-days exist (`0.80 * rule_score + 0.20 * if_risk`, rules-only below 10). Deduplicates open user/signal alerts within 1 hour, emits admin `critical_alert` notifications + `audit_logs` for scores `>=70` without ever auto-locking accounts, hooks fast rule checks after each login attempt, exposes `/api/admin/security/login-anomalies`, `/scan`, `/{id}/review`, and `/summary`, and ships with idempotent `backend/scripts/seed_demo_logins.py`.

### Known Limitations (Dataset Bias, Retraining & Eval Findings)

- **URL Feature Set E (Query-Isolated) Retraining (`100,000` PhiUSIIL rows):** Query strings & fragments are excluded from length, digit, punctuation, and keyword rules (`query_length` log-compressed). Retrained metrics: `accuracy=0.8760`, `precision=0.9488`, `recall=0.7503`, `f1=0.8379`, top feature `host_digit_ratio` (`0.2430`), `path_segment_count` (`0.1215`), `path_entropy` (`0.1037`).
- **Message Scam Model Full-Dataset + Calibration (`5,158` unique UCI SMS rows, `class_weight="balanced"`):** Preserving all `642` phishing (`spam`) and `4,516` legitimate (`ham`) messages without 2:1 downsampling yielded `accuracy=0.9806`, `precision=0.9355`, `recall=0.9062`, `f1=0.9206` (`[[896, 8], [12, 116]]`), with sigmoid `CalibratedClassifierCV` improving Brier reliability `0.0295 -> 0.0134`. Campus financial scams (`send me 500 usd`, advance fees) remain rule-weighted because UCI SMS predates UPI/campus fee scams.
- **Rules-Only Threat Detection & Benign Idioms:** Threat detection is rules-only and may miss subtle, sarcastic, or non-English threats. No external toxicity dataset is included (`threat_model_version = "rules-only"`). Idiom/tech masks suppress common figurative phrasing (`killing it`, `kill this exam`, `slap on some sunscreen`, `kill the process`, `beat the traffic`, quoted game/song lyrics), though novel slang or obfuscated spellings can still evade regex patterns.
- **PhiUSIIL Deep-Path Skew (64/65 Eval Failure on `library.campus.example.test/hours`):** Because PhiUSIIL legitimate rows are predominantly root homepages while non-allowlisted `.example.test` hosts with 2 subdomains + path segments (`library.campus.example.test/hours`, `risk=58`) trigger `URL_HIGH_ENTROPY_HOST`, `URL_MANY_SUBDOMAINS`, and elevated `ML_URL_PROB`, our 65-item offline eval (`python -m app.ml.evaluate_eval_set`) scored `64/65` (`none` P=1.0000 R=0.9667; `scam_phishing` P=0.9524 R=1.0000 FP=1; `threat_harassment` P=1.0000 R=1.0000 FP=0). Enriching real campus deep-path URLs in training data and onboarding institutional domain allowlists per tenant remain planned improvements.
- **Language & Advisory Scope:** English-trained models warn on predominantly non-ASCII text (`< 50%` ASCII alphabetic ratio). All scores are advisory estimates requiring human review.

---

## Design System

- **Brand Constant:** `CampusGuard` defined once in `frontend/src/lib/brand.ts` (`BRAND_NAME`).
- **Blue-Led Light Palette (`color-scheme: light`):** Defined exclusively in `frontend/src/app/globals.css`:
  - Surfaces & Sky Blues: `--background` `#F3F8FE`, `--surface` `#FFFFFF`, `--sky-100` `#E6F0FC`, `--sky-200` `#CFE2F8`, `--sky-300` `#A9CBF2`, `--border` `#D9E4F2`.
  - Ink & Text: `--ink` (`--foreground`) `#14233B`, `--muted-foreground` `#52627A`.
  - Primary & Supporting Accents: `--primary` `#2B6CD4`, `--primary-hover` (`--primary-dark`) `#2259B0`, `--primary-tint` `#E6F0FC`, secondary `--teal` `#1A9E9E` (`--teal-tint` `#DFF3F3`, `--teal-dark` `#0F6E6E`), rare `--amber` `#F2A93B` (`--amber-tint` `#FDF1DC`, `--amber-dark` `#8A5300`), plus existing semantic `danger`, `warning`, `success`, and `neutral` pairs. All text/surface pairings preserve WCAG AA contrast (`>= 4.5:1`).
- **Layout Rhythm, Typography & Washes:** `Inter` (`14px` portal, `16px` public) and `Source Serif 4` (headlines, display numerals, and wordmark) in calm sentence case without all-caps tracked labels, exclamation marks, or hype copy. Public pages alternate crisp color blocks (`background`, `surface`, `sky-100`, `sky-200`, and solid `primary` bands with curved SVG dividers), asymmetric splits, soft shadows (`--shadow-sm` at rest, `--shadow-md` on hover, `--shadow-lg` on hero previews and overlays), plain `20px` primary `lucide-react` icons, and low-contrast `sky-100 -> background` linear washes behind hero and auth pages. No dark sections, neon, glow, glassmorphism, blurred blobs, dot grids, gradient text, or emoji.
- **Motion System (`src/lib/motion.ts`):** Built with `motion/react` (`<MotionConfig reducedMotion="user">`) using shared durations (`150ms` fast, `250ms` base, `500ms` slow) and easing `cubic-bezier(0.22, 1, 0.36, 1)`. Includes once-only viewport scroll reveals (`12–14px`, `60ms` stagger), hero entrance with a hand-drawn SVG headline underline + single subtle `6s` floating drift + one-shot status stepper advancement, count-up numerals (`1.2s`), left-to-right progress/step line drawing, SVG line-chart stroke drawing, animated FAQ height + rotating chevron, `2px` card hover lift, `0.98` button press, animated link underlines, and reduced-motion fallbacks (`useReducedMotion` + CSS `@media (prefers-reduced-motion: reduce)`).

---

## Deployment and Sharing (INR 0 Stack)

- **Single-Origin Next.js Runtime Proxy (`frontend/src/proxy.ts`):** Routes `/api/:path*` dynamically at request time to `BACKEND_INTERNAL_URL` (default `http://127.0.0.1:8000` locally, failing `503` on Vercel if unset), keeping `NEXT_PUBLIC_API_URL` unset so JSON calls, multipart uploads, private attachment streams, CSV exports, and `httpOnly` refresh cookies (`Path=/api/auth`) share one origin. `ALLOWED_DEV_ORIGINS` configures Next.js `allowedDevOrigins` for tunnel dev sessions.
- **Render Free Web Service & Cold-Start UX:** Backend provisions verified `.joblib` models during the Render build step (`python -m scripts.provision_ml_models --require-models`) and runs single-worker Uvicorn (`--workers 1 --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips ...`) with in-process startup artifact verification (~`172 MiB` RSS at `/api/health`, ~`222–231 MiB` peak RSS once models load cleanly once into memory cache). `/api/ready` checks PostgreSQL (`connect_timeout=5`, `SET LOCAL statement_timeout = 3000`) and cached ML verification status (`~4.8 ms` warm). Frontend handles Render Free sleep via a single-flight shared readiness coordinator (`src/lib/api/readiness-core.ts`) across `/`, `/login`, `/register`, `/demo`, `/forgot-password`, `/reset-password`, `/verify-email`, `/app/*`, and `PortalErrorState` using jittered increasing backoff up to `120s`, unified `"Connecting to CampusGuard"` status UI with live elapsed timer and auto-removal on recovery, automatic cancellation on page departure, zero duplicate parallel `/api/ready` requests, zero background keep-alive pings, and strict non-replay of state-changing `POST` submissions.
- **Trusted Proxy IPs & CORS:** Uvicorn runs `--proxy-headers` so `login_history`, per-IP rate limits, and brute-force lockouts inspect client IP cleanly via `X-Forwarded-For` (`127.0.0.1` locally, `*` behind Render TLS). `CORS_ORIGINS` parses explicit comma-separated origins and forbids `"*"` with credentials.
- **HTTPS Cookies, Brevo Email & Private Storage:** `COOKIE_SECURE=true` over HTTPS alongside `HttpOnly`, `SameSite=Lax`, `Path=/api/auth`. `FRONTEND_BASE_URL` drives verification and approval links via `ConsoleEmailService` (`development` only, auto-disabled in `production`), `BrevoEmailService` (`EMAIL_BACKEND=brevo` HTTPS API on port 443), or `SMTPEmailService`. `STORAGE_BACKEND=supabase` streams attachments exclusively through backend RBAC endpoints from a private Supabase Storage bucket.
- **Sharing Safeguards:** `/api/_test/*` stays unmounted unless `ENV=development` and `ENABLE_TEST_ROUTES=true`. `SHARE_MODE=true` disables `/docs`, `/redoc`, and `/openapi.json` and warns on placeholder `SEED_DEFAULT_PASSWORD`. Exact guides live in `docs/FREE_DEPLOYMENT.md`, `docs/ENVIRONMENT_SETUP.md`, and `docs/JUDGE_READINESS.md`.

---

## Modules (M1–M9)

- **M1 — Auth, Roles, and Institutions:** Multi-institution tenancy, user registration/verification/approval lifecycle, JWT + refresh token authentication, and backend RBAC enforcement.
- **M2 — Incident Reporting, Management & Notifications:** Threat reporting workflows for students and faculty, attachment validation, incident lifecycle state transitions, and user/admin notifications.
- **M3 — AI Threat Detection:** `scikit-learn` classification/risk scoring combined with Gemini API natural-language threat explanations.
- **M4 — Threat Graph *(Complete)*:** Offline deterministic correlation (`app/services/threat_graph_service.py`), tenant-scoped `/api/admin/threat-graph*` endpoints (`app/api/threat_graph.py`), interactive `react-force-graph-2d` investigation UI (`/app/threat-graph`), cohesive potential campaign grouping, and accessible list view (see `docs/THREAT_GRAPH.md`).
- **M5 — AI Analyst & Approval Workflow *(Complete)*:** Administrator-only investigation intelligence (`app/services/ai_analyst_service.py`, `app/ai/analyst_llm.py`) generating versioned briefs (`INV-YYYY-NNNN`) with Mode A local analysis and sanitized Mode B Gemini fallback, strictly separated evidence categories, stale-evidence invalidation hooks, server-controlled defensive recommendation catalog, and transactional human approval queue (`app/services/approval_service.py`, `/app/ai-analyst`, `/app/approvals` — see `docs/AI_SECURITY_ANALYST.md` and `docs/APPROVAL_WORKFLOW.md`).
- **M6 — Security Analytics, Admin Dashboard, Audit Logs & Report Exports *(Complete)*:** Institution executive security dashboard (`/app`), comprehensive analytics system (`/app/analytics`) with synchronized `Today`/`7d`/`30d`/`90d`/`Custom` filters, `Asia/Kolkata` reporting timezone, period-vs-stock metrics, `Recharts` multi-series incident trends, heuristic population-aware department Security Attention Score, 7x24 submission-time heatmap, event-based resolution latencies & backlog aging, M4/M5 telemetry funnels, deterministic executive summaries, and multi-page PDF / formula-safe CSV exports (`/app/analytics/reports`, `docs/SECURITY_ANALYTICS.md`, `docs/REPORT_EXPORTS.md`) alongside tamper-evident `audit_log` inspection (`/app/audit-logs`).
- **M7 — Security Monitoring Simulator *(Complete)*:** Administrator-only educational security monitoring console (`/app/security-monitoring`, `docs/SECURITY_MONITORING.md`; legacy `/app/leak-scanner` and `/app/network` redirect via `?section=`) combining a predefined synthetic **Account Exposure Simulator** (`@demo-campus.example.test`), transparent 24h statistical `z`-score **Network & Velocity Anomaly Model** (`ml_claim=False`, RFC 5737 documentation subnets), predefined anomaly scenarios (`normal`, `after_hours`, `auth_burst`, `traffic_spike`), and filterable chronological event review labeled **Simulated Campus Telemetry**, with demo-only escalation into isolated M2/M4/M5/M6 workflows (`403` blocked on real institutions).
- **M8 — Campus Digital Twin & Security Resilience Simulator *(Complete)*:** Administrator-only educational resilience simulator (`/app/digital-twin`, `docs/DIGITAL_TWIN.md`; `/app/simulator` redirects cleanly) labeled **Campus Digital Twin — Simulated Environment**, featuring an interactive 9-building isometric SVG campus illustration (`zoom/pan/reset/fullscreen` + accessible list mode), 6 deterministic scenarios (`phishing_awareness`, `portal_unavailability`, `unusual_auth_activity`, `exam_disruption`, `comms_interruption`, `normal_baseline`), interactive timeline playback with speed controls and auto-pausing decision checkpoints, transparent cost/trade-off options, deterministic before-vs-after Recharts recovery comparisons, backend admin RBAC + tenant-scoped `/api/admin/digital-twin/context` and `/audit-event` endpoints, Guided Simulation mode, and M7/M4/M5/M2 cross-links. Zero real network probing or exploit modeling occurs.
- **M9 — Predictive Security Intelligence & Cybersecurity Awareness Centre *(Complete)*:** Institution-scoped statistical incident report volume forecasting (`/app/predictions`, `docs/PREDICTIONS_AND_AWARENESS.md`) evaluating 4 pure-Python methods via zero-leakage chronological walk-forward backtesting (`seasonal_naive_7d` parsimony baseline, moving average, prefix-tuned SES, damped OLS trend), justified `14d`/`28d` sufficiency thresholds, empirical residual dispersion bands, privacy-guarded departmental attention indicators (`GET /api/faculty/department-predictions` scoped for faculty), paired with the interactive **Cybersecurity Awareness Centre** (`/app/awareness`, `8` modules / `48` questions with `.example.test` illustrations, server-side quiz grading, 4 achievements, DPDP-respecting explainable recommendations, and Administrator Awareness Analytics with `<5` suppression; Alembic revision `9c2d4e8a1b07`).

---

## Phase Plan (P0–P6)

### P0 — Project Setup, Documentation & Rules *(Complete)*
- [x] Create base folder structure (`frontend/`, `backend/`, `data/`, `docs/`)
- [x] Author `docs/PROJECT_CONTEXT.md` with architecture, roles, statuses, modules, and phase plan
- [x] Create engineering & security rules (`AGENTS.md` and workspace rule)
- [x] Create root `README.md`
- [x] Prepare `.env.example` templates and transition to P1 scaffolding

### P1 — Auth, Roles, Institutions & Audit Foundation (M1, M6 baseline) *(Complete)*
- [x] Configure FastAPI + SQLAlchemy + Alembic (SQLite dev, PostgreSQL-ready) and foundation schema migration + dev seed
- [x] Implement password/token hashing helpers (`hash_password`, `verify_password`, `hash_token`)
- [x] Implement role-specific registration (`student`, `faculty`, `admin`), email verification, public institution lookups, rate limiting, and registration audit events
- [x] Implement mandatory `institution_id` query scoping helpers (`get_institution_scope`, `require_institution_record`) across protected APIs/services
- [x] Implement JWT + rotating refresh token login, logout, password change, login history, and brute-force lockout
- [x] Enforce backend RBAC (`get_current_user`, `require_roles`) and `audit_log` recording (dev `/api/_test/*` verified)
- [x] Implement admin and super-admin account approval endpoints (`pending_approval` -> `active` / `suspended`), admin invitations, and institution onboarding
- [x] Connect Next.js authentication flows and role-gated views to backend APIs

### P2 — Incident Reporting, Notifications, AI Threat Detection & Interactive Judge Demo (M2, M3) *(Complete)*
- [x] Create incident tables, atomic `INC-YYYY-NNNN` counter migration, magic-byte file uploads, and reporter incident APIs
- [x] Implement admin incident triage, assignment, strict status lifecycle, investigation notes, severity overrides, and resolution workflows
- [x] Build reporter and administrator notification feeds, announcements, dashboard statistics API, read-only audit log viewer/CSV export, and synthetic demo incident seeder
- [x] Connect frontend reporter portal, admin triage workspace, Recharts dashboard, live notifications bell, and audit log viewer to P2 backend APIs
- [x] Build offline dataset preparation, lexical URL feature extraction, `scikit-learn` threat scoring engine, and Gemini/template explainer with prompt-injection guards
- [x] Wire `analysis_service` and `explainer` into `/api/scan`, incident creation/reanalysis, and add login anomaly detection (`/api/admin/security/login-anomalies*`)
- [x] Replace mock `/app/scan`, incident AI panels, incidents list AI columns, and Security Signals (`/app/security`) views with real backend APIs
- [x] Implement isolated per-judge Interactive Demo Environment (`demo_workspaces`, `/demo` role cards, persistent role-switch/reset/exit toolbar, 5-step guided tour, sample scanner inputs, and demo safeguards `DEMO_MODE_ENABLED=false` by default — see `docs/JUDGE_DEMO.md`)
- [x] Implement persistent Hackathon Evaluation Registration (`CampusGuard Evaluation University`, `institution_type`/`is_evaluation` isolation, personal-email student registration gated by `EVALUATION_SIGNUP_ENABLED=false`, explicit `/verify-email` confirmation step, single-use `/forgot-password` & `/reset-password` with session revocation, and Brevo setup guide — see `docs/EVALUATION_SIGNUP.md` & `docs/BREVO_SETUP.md`)

### P3 — Threat Graph (M4 Complete) & AI Analyst Approval Workflow (M5 Complete)
- [x] Link related incidents by normalized URLs, hostnames, TF-IDF message patterns, and temporal proximity within each institution (`docs/THREAT_GRAPH.md`)
- [x] Render interactive threat graph using `react-force-graph-2d` with accessible list view, responsive investigation drawer, and 3 demo clusters
- [x] Implement AI Analyst investigation summaries and proposed response plans (`docs/AI_SECURITY_ANALYST.md`)
- [x] Enforce human-in-the-loop admin approval/rejection workflow with `audit_log` entries (`docs/APPROVAL_WORKFLOW.md`)

### P4 — Advanced Security Analytics, Reporting, Leak Detection & Network Anomaly (M6 Complete, M7 Complete)
- [x] Build institution admin dashboard (`/app`), synchronized analytics portal (`/app/analytics`), Recharts trends, heuristic department Security Attention Score, `7x24` `Asia/Kolkata` heatmap, event-based response analytics, M4/M5 governance funnel, and PDF/CSV export studio (`/app/analytics/reports`) (`docs/SECURITY_ANALYTICS.md`, `docs/REPORT_EXPORTS.md`)
- [x] Add filterable `audit_log` viewer and formula-safe CSV export for admins and super admins (`/app/audit-logs`)
- [x] Implement Module M7 Security Monitoring Simulator (`/app/security-monitoring`, legacy `/app/leak-scanner` and `/app/network` redirects, fictional `@demo-campus.example.test` exposure simulator, statistical `z`-score baseline visualizations, chronological timeline, and demo-only escalation into M2/M4/M5/M6 — `docs/SECURITY_MONITORING.md`)

### P5 — Campus Digital Twin (M8 Complete), Predictive Security Intelligence & Awareness (M9 Complete) *(Complete)*
- [x] Build interactive **Campus Digital Twin & Security Resilience Simulator** (`/app/digital-twin`, `/app/simulator` redirect, custom 9-node SVG isometric map, accessible list view, 6 deterministic resilience scenarios, interactive multi-choice checkpoints, before-vs-after Recharts comparison, M7 deep-linking, Guided Simulation mode, backend `/api/admin/digital-twin/*` RBAC/audit guards — `docs/DIGITAL_TWIN.md`)
- [x] Add predictive threat trend views (`GET /api/predictions/overview`, `/app/predictions`, clearly labeled statistical report-volume estimates with chronological backtesting, sufficiency thresholds & faculty-scoped departmental insights — `docs/PREDICTIONS_AND_AWARENESS.md`)
- [x] Build cybersecurity awareness center for students, faculty & admin analytics (`/app/awareness`, 8 modules / 48 questions, server grading, achievements, DPDP consent controls, and Alembic revision `9c2d4e8a1b07`)

### P6 — Security Hardening, Testing & Hackathon Demo Polish
- [x] Implement DPDP & Privacy Readiness controls (`docs/PRIVACY_AND_DPDP.md`: data minimization, collection notices, non-preselected granular consents, consent withdrawal, JSON export, account erasure/anonymization, retention enforcement, PII redaction before external AI, log/audit scrubbing, under-18 child protections, and accessible `/privacy` & `/grievance` pages)
- [ ] Verify multi-institution isolation, backend authorization, Pydantic validation, and LLM prompt-injection defenses
- [ ] Seed synthetic multi-institution demo datasets and end-to-end tests
- [ ] Finalize documentation, `.env.example` files, and demo walkthrough
