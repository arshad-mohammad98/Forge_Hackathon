# Supabase PostgreSQL & Private Storage Integration Guide

CampusGuard uses **FastAPI authentication** (`backend/app/api/auth.py`, JWT access tokens + `httpOnly` rotating refresh cookies + hashed verification/reset tokens) together with **Supabase PostgreSQL** (database persistence) and **Supabase Private Storage** (incident attachments). It does **not** use Supabase Auth or public PostgREST Data API access.

---

## 1. Exact Configuration Variable Names

### Database (Session Pooler, IPv4, Port 5432 + SSL)
- `DATABASE_URL` — Supabase **Session Pooler** URI (`port 5432`, `aws-0-<region>.pooler.supabase.com` or `aws-1-<region>.pooler.supabase.com`), e.g.:
  ```text
  postgresql://postgres.<project-ref>:<URL_ENCODED_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
  ```
  - URL-encode any special characters in the database password (`@` → `%40`, `#` → `%23`, `/` → `%2F`, `?` → `%3F`).
  - `normalize_database_url` automatically converts `postgres://` and `postgresql://` → `postgresql+psycopg://`, enforces `sslmode=require` for `.supabase.co` / `.supabase.com` hosts (and when `ENV=production`), and `database.py` / `alembic/env.py` configure `prepare_threshold=None` and `connect_timeout=10`.
- `DB_SSL_MODE` — optional override (`require` default in production / Supabase hosts)
- `DB_POOL_SIZE` — `5` (conservative pool base for free-tier connections)
- `DB_MAX_OVERFLOW` — `5`
- `DB_POOL_RECYCLE` — `300`

### Private Supabase Storage (`STORAGE_BACKEND=supabase`)
- `STORAGE_BACKEND=supabase`
- `SUPABASE_URL=https://<project-ref>.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` *(alias `SUPABASE_SECRET_KEY` also accepted)* — accepts either:
  - **Current Supabase secret keys (`sb_secret_...`)**: transmitted strictly via the `apikey` header (without `Authorization: Bearer`) to `/storage/v1/object/<bucket>/<key>`.
  - **Legacy `service_role` JWT keys (`eyJ...`)**: transmitted via `apikey` + `Authorization: Bearer` to `/storage/v1/object/authenticated/<bucket>/<key>`.
- `SUPABASE_STORAGE_BUCKET=incident-attachments` *(bucket must stay **Private**, Public OFF)*

### Preserved Auth, Brevo & Demo Settings
- `EMAIL_BACKEND=brevo`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`
- `DEMO_MODE_ENABLED=true` *(or `false` when disabled)*, `EVALUATION_SIGNUP_ENABLED=true`
- `FRONTEND_BASE_URL`, `CORS_ORIGINS`, `COOKIE_SECURE`, `SECRET_KEY`

---

## 2. Step-by-Step Procedure to Initialize an Empty Supabase Database

> **Important:** Run these commands only when targeting the empty Supabase PostgreSQL database (`DATABASE_URL` pointing to your Supabase Session Pooler URI on port `5432`). Never run `seed_dev` with test user accounts in production; use `--institutions-only`.

1. **Create the Supabase project & private bucket:**
   - In Supabase Dashboard → **Connect / Database**, copy the **Session Pooler** connection string (`port 5432`, IPv4). Avoid the direct IPv6-only `db.<ref>.supabase.co` host on IPv4-only PaaS hosts such as Render Free.
   - In Supabase Dashboard → **Storage**, create a **Private** bucket named `incident-attachments` (keep **Public bucket** OFF).
2. **Verify driver and run Alembic migrations (`backend/`):**
   ```powershell
   cd backend
   .\venv\Scripts\python.exe -m alembic upgrade head
   ```
   This creates all `20` application tables + `alembic_version` through revision `d4b2c8e19f03` (`TIMESTAMP WITH TIME ZONE`, `JSON`, foreign keys, constraints, indexes, demo workspaces, and evaluation/password-reset tables).
3. **Lock down anonymous Supabase Data API (`PostgREST`) exposure:**
   ```powershell
   .\venv\Scripts\python.exe -m scripts.harden_supabase_exposure
   ```
   *(Or run [backend/scripts/supabase_rls_hardening.sql](../backend/scripts/supabase_rls_hardening.sql) directly inside Supabase **SQL Editor**.)*  
   This enables `ROW LEVEL SECURITY` with zero permissive policies across every `public` table and revokes `anon` and `authenticated` schema/table/sequence/function privileges (plus default privileges), preventing direct anonymous REST Data API reads or writes while preserving FastAPI access through the `postgres` connection.
4. **Idempotently seed institutions & evaluation environment (zero admin passwords created):**
   ```powershell
   .\venv\Scripts\python.exe -m scripts.seed_dev --institutions-only
   .\venv\Scripts\python.exe -m scripts.seed_evaluation
   ```
   - `seed_dev --institutions-only` creates only standard institutions (`DIT`, `SU`) and departments with zero user accounts or admin invitations.
   - `seed_evaluation` creates `CampusGuard Evaluation University` (`CGEVAL`) and its 6 synthetic departments with zero admin accounts or passwords.
5. **Run the safe credential-free database diagnostic:**
   ```powershell
   .\venv\Scripts\python.exe -m scripts.check_db_connection
   ```
   Confirm exit code `0`, `connectivity: ok`, `sslmode: require`, `postgres_ssl_active: True`, `current_alembic_revision == expected_alembic_head`, `evaluation_institution_seeded: True`, `unprotected_public_tables: []`, and `exposed_anon_authenticated_grants: []`.

---

## 3. Cloud Demo & Evaluation Isolation Behavior

- **Isolated Judge Demo:** With `DEMO_MODE_ENABLED=true`, clicking **Explore Live Demo** (`POST /api/demo/start`) provisions an isolated synthetic `CampusGuard Demo University` workspace inside PostgreSQL on demand — no local SQLite development records need to be copied.
- **Persistent Evaluation Signup:** With `EVALUATION_SIGNUP_ENABLED=true`, judges registering at `/register?mode=evaluation` use FastAPI authentication (`POST /api/auth/register/evaluation`, `POST /api/auth/verify-email`, `POST /api/auth/login`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`) plus Brevo HTTPS email delivery.
