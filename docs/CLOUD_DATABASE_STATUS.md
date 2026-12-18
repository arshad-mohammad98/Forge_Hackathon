# CampusGuard Cloud Database Status

**Environment State:** Supabase PostgreSQL initialized, security-hardened, and cleanly seeded (`Phase 4C–4F` complete).  
**Local Preservation:** Local SQLite (`./cyber_platform.db`) remains active and unchanged for local development; `backend/.env` still points `DATABASE_URL` to SQLite and `STORAGE_BACKEND=local`.

---

## 1. Database & Migration Status

- **Engine:** PostgreSQL `17.12` (`aarch64-unknown-linux-gnu`) via Supabase Session Pooler (`aws-*.pooler.supabase.com:5432`)
- **Driver & Transport:** `psycopg` (`3.3.10`), `sslmode=require`, `client_tls_ssl_in_use: True`, `prepare_threshold=None`, `connect_timeout=10`
- **Schema State:** `up_to_date`
- **Current / Expected Alembic Revision:** `d4b2c8e19f03`
- **Applied Migration Chain (8 revisions):**
  1. `294093a2ef56` — foundation auth, institutions, departments, profiles, audit logs
  2. `2cd1948134a4` — incidents, attachments, atomic `incident_counters`
  3. `8bc34ada87a4` — incident notes and event timeline
  4. `f2f2b604c263` — notifications
  5. `61a132d6b4c4` — `scan_results`, `login_anomalies`, incident AI JSON/model fields
  6. `a95b555c370e` — `category` and `threat_score` columns on `incidents` and `scan_results`
  7. `c3e1d9a48f21` — `demo_workspaces` and `is_demo` isolation flags
  8. `d4b2c8e19f03` — `institution_type`, `is_evaluation`, and `password_reset_tokens`

---

## 2. Application Table Inventory (`20` Application Tables + `alembic_version`)

All `20` CampusGuard application tables exist in `public` (`missing_app_tables_count: 0`), alongside `alembic_version` (`table_count: 21`):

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
| `alembic_version` | Migrations | Schema version tracking table (`d4b2c8e19f03`) | RLS ON, `anon`/`authenticated`/`PUBLIC` revoked |

---

## 3. Database Security & Storage Status

- **Row Level Security:** Enabled on all `21` CampusGuard tables in `public` (`unprotected_public_tables: []`).
- **Default-Deny Policies:** `0` permissive RLS policies exist on CampusGuard tables, blocking Supabase Data API (`anon` and `authenticated`) row reads and writes.
- **Explicit Grant Revocations:** `REVOKE ALL ON TABLE ... FROM anon, authenticated, PUBLIC` applied across all `21` CampusGuard tables (`exposed_anon_authenticated_grants: []`, `effective_anon_or_auth_table_privs: []`).
- **Default Privilege Lockdown:** `ALTER DEFAULT PRIVILEGES IN SCHEMA public` revokes table and sequence grants from `anon`, `authenticated`, and `PUBLIC` (applied before migrations and verified after).
- **Direct PostgreSQL Role Verification:** `SET LOCAL ROLE anon` and `SET LOCAL ROLE authenticated` inside rolled-back transactions returned `DENIED (ProgrammingError)` on `institutions`, `users`, `email_verification_tokens`, `password_reset_tokens`, `refresh_tokens`, `audit_logs`, `incidents`, and `alembic_version`.
- **Managed Services Preserved:** Broad schema-wide `REVOKE USAGE ON SCHEMA public` and `REVOKE ALL ON ALL FUNCTIONS` were avoided so Supabase managed helpers (`public.rls_auto_enable`) and system schemas (`auth`, `storage`, `realtime`, `vault`, `extensions`) remain intact.
- **Private Storage (`incident-attachments`):** Verified read-only via `sb_secret_` key (`connected: True`, `http_status: 200`, `bucket_exists: True`, `bucket_private: True`, `storage.buckets.public = False`).

---

## 4. Clean Cloud Seed Counts & Isolation

- **Institutions Seeded (`3` total, `0` demo workspaces pre-seeded):**
  - `Demo Institute of Technology` (`DIT`, `standard`, active) — `5` departments
  - `Sample University` (`SU`, `standard`, active) — `4` departments
  - `CampusGuard Evaluation University` (`CGEVAL`, `evaluation`, active) — `6` departments
- **Total Departments:** `15` (`9` standard + `6` evaluation)
- **Zero Private/Local Data Imported:**
  - `users`: `0`
  - `admin_invitations`: `0`
  - `incidents`: `0`
  - `audit_logs`: `0`
  - `demo_workspaces`: `0`
  - `email_verification_tokens`: `0`
  - `password_reset_tokens`: `0`
  - `refresh_tokens`: `0`
  - `login_history`: `0`
  - `scan_results`: `0`
- **Public API Resolution Verified (Read-Only):**
  - `GET /api/institutions` returned `DIT` (`5` departments) and `SU` (`4` departments)
  - `GET /api/auth/evaluation/config` returned `enabled: true`, `institution_name: "CampusGuard Evaluation University"`, and `6` departments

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

- **Local SQLite Backup Preserved:** `backend/backups/cyber_platform.backup_phase4c_20261218_211233.db` (`1,241,088` bytes, `PRAGMA integrity_check = ok`, revision `d4b2c8e19f03`, `60` local users, `96` synthetic incidents).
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
