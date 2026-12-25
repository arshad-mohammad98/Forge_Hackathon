# CampusGuard Cloud Database Status

**Environment State:** Live Supabase PostgreSQL is migrated to Module M9 (`9c2d4e8a1b07`, `33` application tables + `alembic_version` = `34` tables, `Phase 12A` verified); local development SQLite (`./cyber_platform.db`) intentionally preserves prior M7 dev data (`7b4e9d2c1a05`, pre-M7 backup at `backend/backups/cyber_platform.pre_m7_20261223_221504.db`).
**Local Preservation:** `backend/.env` remains pointed at `DATABASE_URL=sqlite:///./cyber_platform.db` and `STORAGE_BACKEND=local`.

---

## 1. Database & Migration Status

- **Engine:** PostgreSQL `17.12` (`aarch64-unknown-linux-gnu`) via Supabase Session Pooler (`aws-*.pooler.supabase.com:5432`)
- **Driver & Transport:** `psycopg` (`3.3.10`), `sslmode=require`, `client_tls_ssl_in_use: True`, `prepare_threshold=None`, `connect_timeout=10`
- **Schema State (Live Remote Production Supabase):** `9c2d4e8a1b07` (`33` app tables + `alembic_version` = `34` tables, `schema_state: up_to_date`, `pending_migrations: 0`, RLS enabled & hardened).
- **Current Live Remote Revision (Supabase):** `9c2d4e8a1b07` | **Expected Local Repository Head:** `9c2d4e8a1b07`
- **Applied Production Migration Chain (12 revisions live on Supabase):**
  1. `294093a2ef56` — foundation auth, institutions, departments, profiles, audit logs
  2. `2cd1948134a4` — incidents, attachments, atomic `incident_counters`
  3. `8bc34ada87a4` — incident notes and event timeline
  4. `f2f2b604c263` — notifications
  5. `61a132d6b4c4` — `scan_results`, `login_anomalies`, incident AI JSON/model fields
  6. `a95b555c370e` — `category` and `threat_score` columns on `incidents` and `scan_results`
  7. `c3e1d9a48f21` — `demo_workspaces` and `is_demo` isolation flags
  8. `d4b2c8e19f03` — `institution_type`, `is_evaluation`, and `password_reset_tokens`
  9. `e7a4b9c21d08` — `consent_records`, `privacy_grievances`, and `users` DPDP privacy fields
  10. `f8c3d2a19e45` — `investigation_counters`, `investigations`, `investigation_evidence`, `response_recommendations`, and `approval_decisions`
  11. `7b4e9d2c1a05` — `monitoring_workspaces`, `monitoring_exposures`, and `monitoring_events`
  12. `9c2d4e8a1b07` — `awareness_module_progress`, `awareness_quiz_attempts`, and `awareness_preferences` *(live on Supabase)*

### Phase 12A Live M9 Migration Verification (`7b4e9d2c1a05` -> `9c2d4e8a1b07`)

- **Pre-Migration Backup (Git-Excluded & Restore-Tested):** Verified logical backup created before schema changes (`backend/backups/supabase_logical_pre_9c2d4e8a1b07_20261225_180214.json`, `366,239` bytes, SHA-256 `8b01ef9b8a9ec902cdc6212ce44b52b6dfebc2f57ca90ce93ba5ca88e3c4860e`, `31` tables, `473` total rows at `7b4e9d2c1a05`, restore-tested `1:1` across all `473` rows with `0` FK violations onto an isolated disposable schema).
- **Additive Tables Created (`3`):** `awareness_module_progress`, `awareness_quiz_attempts`, `awareness_preferences` (all verified at `0` rows; zero demo/test rows seeded into live Supabase).
- **Execution Sequence:** `harden_supabase_exposure --pre-migration` -> `alembic upgrade 9c2d4e8a1b07` -> `harden_supabase_exposure` -> `check_db_connection --target supabase --check-storage` (`missing_app_tables_count: 0`, `unprotected_public_tables: []`, `exposed_anon_authenticated_grants: []`, preserved all `473` pre-existing rows).
- **In-Transaction Protection:** `9c2d4e8a1b07` enabled `ROW LEVEL SECURITY` and revoked `ALL` privileges from `PUBLIC`, `anon`, and `authenticated` inside the PostgreSQL migration transaction itself, reinforced across all `34` public tables by [backend/scripts/supabase_rls_hardening.sql](../backend/scripts/supabase_rls_hardening.sql).

---

## 2. Application Table Inventory (`33` Application Tables + `alembic_version`)

All `33` CampusGuard application tables exist in `public` (`missing_app_tables_count: 0`), alongside `alembic_version` (`table_count: 34`):

| Table | Category | Purpose | RLS & Grants |
| --- | --- | --- | --- |
| `institutions` | Tenancy | Multi-institution root (`standard`, `evaluation`, `demo`) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `departments` | Tenancy | Institution-scoped academic & security departments | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `users` | Auth & RBAC | User accounts, roles, account status, password hashes | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `student_profiles` | Auth & RBAC | 1:1 student enrollment metadata | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `staff_profiles` | Auth & RBAC | 1:1 faculty/admin staff metadata | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `admin_invitations` | Auth & RBAC | Single-use SHA-256 hashed administrator invite codes | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `email_verification_tokens` | Auth & Tokens | SHA-256 hashed single-use email verification tokens | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `password_reset_tokens` | Auth & Tokens | SHA-256 hashed single-use password reset tokens | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `refresh_tokens` | Auth & Sessions | SHA-256 hashed rotating refresh session records | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `login_history` | Security | Login attempt audit history (`ip_address`, timestamps) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `login_anomalies` | Security | Advisory brute-force/spray/novel-IP anomaly alerts | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `audit_logs` | Compliance | Immutable institution & platform audit records | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `incidents` | Incidents | Security reports, severity, workflow status, AI triage | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `incident_counters` | Incidents | Atomic per-institution yearly `INC-YYYY-NNNN` sequence | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `incident_attachments` | Incidents | Private screenshot metadata (`stored_filename` UUID) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `incident_notes` | Incidents | `internal` and `reporter_visible` investigation notes | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `incident_events` | Incidents | Per-incident timeline events | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `notifications` | Alerts | User-scoped & institution-scoped security notifications | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `scan_results` | AI Scanner | Truncated preview + SHA-256 scan results and signals | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `demo_workspaces` | Judge Demo | Temporary isolated judge demo workspace tracking | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `privacy_grievances` | Compliance | DPDP privacy rights & grievance desk requests (`GRV-YYYY-...`) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `consent_records` | Compliance | Append-only user consent grant/withdrawal ledger | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `investigation_counters` | M5 Analyst | Yearly atomic `INV-YYYY-NNNN` sequence per institution | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `investigations` | M5 Analyst | Versioned AI security analyst brief & priority snapshots | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `investigation_evidence` | M5 Analyst | Separated observed fact, ML signal & correlation evidence rows | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `response_recommendations` | M5 Approval | Catalogued advisory response proposals (`draft` -> `pending` -> decision) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `approval_decisions` | M5 Approval | Sequential human reviewer decision history with optimistic lock sequence | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `monitoring_workspaces` | M7 Simulator | Per-institution active M7 telemetry scenario state (`normal`..`traffic_spike`) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `monitoring_exposures` | M7 Simulator | Predefined fictional `@demo-campus.example.test` exposure simulation items | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `monitoring_events` | M7 Simulator | Synthetic timeline events, statistical `z`-scores, reviews & demo incident links | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `awareness_module_progress` | M9 Awareness | Learner module completion, best/latest scores, attempts & missed topics | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `awareness_quiz_attempts` | M9 Awareness | Graded quiz attempts with `submission_idempotency_key` deduplication | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `awareness_preferences` | M9 Awareness | Consent-gated optional learner awareness topic interests | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |
| `alembic_version` | Migrations | Schema version tracking table (`9c2d4e8a1b07` live on Supabase) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |

---

## 3. Database Security & Storage Status

- **Row Level Security:** Enabled on all `34` CampusGuard tables in `public` (`unprotected_public_tables: []`).
- **Default-Deny Policies:** `0` permissive RLS policies exist on CampusGuard tables, blocking Supabase Data API (`anon` and `authenticated`) row reads and writes.
- **Explicit Grant Revocations:** `REVOKE ALL ON TABLE ... FROM anon, authenticated, PUBLIC` applied across all `34` CampusGuard tables (`exposed_anon_authenticated_grants: []`).
- **Default Privilege Lockdown:** `ALTER DEFAULT PRIVILEGES IN SCHEMA public` revokes table and sequence grants from `anon`, `authenticated`, and `PUBLIC` (applied before migrations and verified after on the `postgres` migration role).
- **Direct PostgreSQL Role Verification:** `SET LOCAL ROLE anon` and `SET LOCAL ROLE authenticated` inside rolled-back transactions returned `DENIED (ProgrammingError)` across `awareness_module_progress`, `awareness_quiz_attempts`, `awareness_preferences`, and `users` during Phase 12A (alongside M1–M7 tables verified in prior phases).
- **Managed Services Preserved:** Broad schema-wide `REVOKE USAGE ON SCHEMA public` and `REVOKE ALL ON ALL FUNCTIONS` were avoided so Supabase managed helpers (`public.rls_auto_enable`) and system schemas (`auth`, `storage`, `realtime`, `vault`, `extensions`) remain intact.
- **Private Storage (`incident-attachments` & `ml-models`):** Both buckets verified read-only via `sb_secret_` key (`connected: True`, `http_status: 200`, `bucket_exists: True`, `bucket_private: True`).

---

## 4. Clean Cloud Seed Baseline & Live Read-Only Verification

- **Initial Clean Seed Baseline (`3` standard/eval institutions, `15` departments, `0` pre-seeded users/incidents/demos):**
  - `Demo Institute of Technology` (`DIT`, `standard`, active) — `5` departments
  - `Sample University` (`SU`, `standard`, active) — `4` departments
  - `CampusGuard Evaluation University` (`CGEVAL`, `evaluation`, active) — `6` departments
- **Live Production Data Preserved Through Phase 10A Migration:** Pre- and post-migration table counts matched `1:1` across all `28` existing tables (`469` total rows including `5` institutions, `25` departments, `49` users, `35` incidents, `65` audit logs, `5` scan results, `2` demo workspaces, `21` notifications, `59` login history rows, `10` login anomalies, `0` investigation/consent/grievance records), while all `3` new M7 tables started cleanly at `0` rows.
- **Public API Resolution Verified (Read-Only):**
  - `GET /api/health` -> `200`, `status: "ok"`
  - `GET /api/ready` -> `200`, `status: "ready"`, `ml_models: "loaded"`
  - `GET /api/institutions` returned `2` active standard institutions (`DIT` and `SU`)
  - `GET /api/auth/evaluation/config` returned `enabled: true`, `institution_name: "CampusGuard Evaluation University"`, and `6` departments
  - `GET /api/privacy/policy` returned `policy_version: "dpdp-readiness-v1"`
  - `GET /api/demo/config` returned `200`, `enabled: true`

---

## 5. Required Environment Configuration Names (No Secrets)

### Database & Connection Pooling
- `DATABASE_URL` (active FastAPI runtime database URI; kept on SQLite locally until cutover)
- `SUPABASE_DATABASE_URL` (remote Supabase Session Pooler URI on port `5432` for diagnostics and controlled overrides)
- `DB_SSL_MODE` (`require` for Supabase / production)
- `DB_POOL_SIZE` (`5`)
- `DB_MAX_OVERFLOW` (`5`)
- `DB_POOL_RECYCLE` (`300`)

### Supabase Private Storage
- `STORAGE_BACKEND` (`local` locally; `supabase` for cloud attachment storage)
- `SUPABASE_URL` (`https://<project-ref>.supabase.co`, root origin only)
- `SUPABASE_SERVICE_ROLE_KEY` (or alias `SUPABASE_SECRET_KEY`, supports `sb_secret_...` and legacy JWT)
- `SUPABASE_STORAGE_BUCKET` (`incident-attachments`)

### Auth, Email, Demo & URL Settings
- `ENV`, `SECRET_KEY`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`
- `EMAIL_BACKEND` (`brevo`), `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`
- `EVALUATION_SIGNUP_ENABLED`, `DEMO_MODE_ENABLED`
- `FRONTEND_BASE_URL`, `CORS_ORIGINS`, `COOKIE_SECURE`, `SHARE_MODE`

---

## 6. Safe Repeatable Migration & Verification Procedure

When applying new Alembic migrations against Supabase PostgreSQL (from `backend/` with process-scoped `DATABASE_URL` set to the Session Pooler URI):

```powershell
# 1. Pre-migration check & default privilege protection
.\venv\Scripts\python.exe -m scripts.check_db_connection --target supabase --check-storage
.\venv\Scripts\python.exe -m scripts.harden_supabase_exposure --pre-migration

# 2. Apply pending schema revisions
.\venv\Scripts\python.exe -m alembic upgrade head

# 3. Enable RLS & revoke anon/authenticated/PUBLIC grants on any new CampusGuard tables
.\venv\Scripts\python.exe -m scripts.harden_supabase_exposure

# 4. Run idempotent seeders (safe to repeat; never creates passworded admin/dev accounts)
.\venv\Scripts\python.exe -m scripts.seed_dev --institutions-only
.\venv\Scripts\python.exe -m scripts.seed_evaluation

# 5. Final read-only verification
.\venv\Scripts\python.exe -m scripts.check_db_connection --target supabase --check-storage
```

---

## 7. Recovery & Rollback Guidance

- **Local SQLite Backups Preserved (Git-Excluded):** `backend/backups/cyber_platform.backup_phase4c_20261218_211233.db` (`1,241,088` bytes at `d4b2c8e19f03`) and `backend/backups/cyber_platform.pre_m7_20261223_221504.db` (`1,376,256` bytes prior to local M7 migration).
- **Pre-M9 Supabase Logical Backup (Git-Excluded & Restore-Tested):** `backend/backups/supabase_logical_pre_9c2d4e8a1b07_20261225_180214.json` (`366,239` bytes, `31` tables, `473` rows at `7b4e9d2c1a05`; SHA-256 `8b01ef9b8a9ec902cdc6212ce44b52b6dfebc2f57ca90ce93ba5ca88e3c4860e`; verified restorable `1:1` across all `473` rows with `0` FK violations onto an isolated disposable schema). Prior Pre-M7 (`supabase_logical_pre_7b4e9d2c1a05_20261223_182037.json`, `361,962` bytes, `469` rows) and Pre-M5 backups remain preserved.
- **Logical Restoration Procedure:**
  1. Target a clean or pre-reset database and run `python -m alembic upgrade f8c3d2a19e45` (matching the backup's `backup_metadata.alembic_revision`).
  2. In topological `Base.metadata.sorted_tables` order (or with session constraints deferred inside a transaction), parse `data[table]` ISO-8601 timestamps to timezone-aware `datetime` objects and insert rows into each table, skipping `alembic_version`.
  3. Verify restored row counts against `backup_metadata.row_counts` (`469` rows total), apply `python -m alembic upgrade 7b4e9d2c1a05` if upgrading forward to M7, and finish with `python -m scripts.harden_supabase_exposure`.
- **Schema Rollback Without Dropping Databases:** Never drop schemas or run destructive resets on live Supabase. Use targeted `alembic downgrade <prior_revision>` only after verifying impact, followed by `python -m scripts.harden_supabase_exposure`.
- **Re-applying Exposure Lock:** If any future table is added manually or via migration, run `python -m scripts.harden_supabase_exposure` (or [backend/scripts/supabase_rls_hardening.sql](../backend/scripts/supabase_rls_hardening.sql) in the SQL Editor) and confirm `unprotected_public_tables: []` and `exposed_anon_authenticated_grants: []` via `scripts.check_db_connection`.
- **Local Fallback:** Because `backend/.env` retains `DATABASE_URL=sqlite:///./cyber_platform.db`, local backend development and regression testing continue unaffected until intentional cloud cutover.

---

## 8. Local SQLite vs. Cloud Testing Launch Commands (Windows PowerShell)

Normal `backend/.env` remains pointed at local SQLite (`DATABASE_URL=sqlite:///./cyber_platform.db`, `STORAGE_BACKEND=local`) so everyday local development continues unaffected. Use [backend/scripts/run_backend.py](../backend/scripts/run_backend.py) for process-scoped runtime switching without printing credentials or relying on nested `.env` variable expansion:

```powershell
# Cloud Testing Mode (process-scoped SUPABASE_DATABASE_URL -> DATABASE_URL + STORAGE_BACKEND=supabase)
cd backend
.\venv\Scripts\python.exe -m scripts.run_backend --mode cloud

# Normal Local SQLite Mode (uses backend/.env defaults)
cd backend
.\venv\Scripts\python.exe -m scripts.run_backend --mode local

# Frontend (runs in second terminal using same-origin /api/* proxy -> http://127.0.0.1:8000)
cd frontend
npm run start
```

---

## 9. Remaining Deployment Requirements Before Production Cutover

1. **Application Connection Cutover (when ready to connect FastAPI to Supabase):** Switch `DATABASE_URL` to the Supabase Session Pooler URI and `STORAGE_BACKEND=supabase`, then verify attachment upload/download and registration/login end-to-end against PostgreSQL + Storage.
2. **Backend Hosting (Render Free Web Service):** Configure `ENV=production`, strong `SECRET_KEY`, `DATABASE_URL`, `STORAGE_BACKEND=supabase`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `BREVO_*`, `FRONTEND_BASE_URL`, `CORS_ORIGINS`, `COOKIE_SECURE=true`, `SHARE_MODE=true`, `DEMO_MODE_ENABLED=true`, `EVALUATION_SIGNUP_ENABLED=true`, and optional ML artifact provisioning (`ML_*`) or accept `rules-only` fallback.
3. **Frontend Hosting (Vercel Hobby):** Deploy `frontend/` with `BACKEND_INTERNAL_URL` pointing to the Render service URL (and keep `NEXT_PUBLIC_API_URL` unset so `src/proxy.ts` preserves same-origin `httpOnly` refresh cookies).
4. **Post-Deploy Live Smoke Verification:** Confirm `GET /api/ready`, personal-email signup + Brevo verification link, private screenshot attachment upload/download across institutions (`404` across tenants), and interactive judge demo isolation over HTTPS.
