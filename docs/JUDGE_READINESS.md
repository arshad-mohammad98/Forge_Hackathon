# CampusGuard — Judge & Deployment Readiness Guide

> **Platform:** AI-Powered Intelligent Cybersecurity Platform for Educational Institutions  
> **Scope:** Current verified capabilities (`P0`–`P2` + `M3` Threat Analysis / Login Anomaly Signals + Single-Origin Proxy), plus Vercel + Railway + PostgreSQL readiness checklist.

---

## 1. Current Working Features

- **Landing & Public Pages (`/`):** 11-section institutional landing page, theme-tokenized light blue design (`CampusGuard`), keyboard-accessible tabs/accordion/mobile drawer, reduced-motion support, and SEO/Open Graph tags. Developer health pills are removed from public UI (infrastructure probes remain available on `/api/health` and `/api/ready`).
- **Role-Based Registration & Verification (`/register`, `/verify-email`):**
  - Role cards for **Student**, **Faculty**, and invitation-only **Administrator** loading active institutions (`GET /api/institutions`) and scoped departments (`GET /api/institutions/{id}/departments`), clearing departments cleanly on institution switch, with loading/empty/retry states and visible password rules (`>= 10` characters, at least 1 letter and 1 number).
  - Enforces matching institution `email_domain`, single-use `AdminInvitation` code verification, single-use hashed email verification tokens (`24h` TTL), and inline verification-link resend on both post-signup and expired/invalid link screens.
- **Session Management & RBAC (`/login`, `/app/*`):**
  - Short-lived HS256 JWT access token in React memory only + rotating opaque `httpOnly` `SameSite=lax` refresh cookie scoped to `/api/auth` (`COOKIE_SECURE=true` over HTTPS).
  - Reuse detection revoking all active sessions on token replay, per-IP and per-email brute-force lockout (`5` failures / `15` min -> `429`), real client IP tracking behind trusted loopback proxy headers (`--proxy-headers --forwarded-allow-ips 127.0.0.1`), concurrent refresh deduplication/epoch protection, role-gated sidebars (`student`, `faculty`, `admin`, `super_admin`), protected route redirects (`?next=/app/...`), and `404` cross-institution isolation.
- **Governance, Incident Triage & AI/ML Modules (`M1`–`M3`, `M6` baseline):**
  - `/app/users` admin faculty approvals, super-admin institution onboarding & admin invitations, suspensions, and audit logs.
  - Incident submission (`/app/report`) with magic-byte validated PNG/JPEG/WEBP uploads (`<= 5 MB`, max 3 files, UUID filenames), reporter tracking (`/app/reports`, `/app/reports/[id]`), admin triage workflow (`/app/incidents`, `/app/incidents/[id]`), notifications/announcements (`/app/alerts`), Recharts dashboard (`/app`), and formula-injection-safe CSV audit export (`/app/audit-logs`).
  - Threat scanner (`/app/scan`) and synchronous incident AI scoring using query-isolated `FEATURE_SET_E` Random Forest (URLs), calibrated TF-IDF + Logistic Regression (messages), documented scam rules, `rules-only` physical-threat/harassment detection, optional Gemini explanation (`x-goog-api-key` with `UNTRUSTED DATA` prompt delimiter + template fallback), and login anomaly detection (`/app/security`).

---

## 2. Remaining Blockers & Scope Boundaries

1. **Planned Feature Modules (`M4`–`M5`, `M7`–`M9`):** `/app/threat-graph`, `/app/ai-analyst`, `/app/approvals`, `/app/simulator`, `/app/leak-scanner`, `/app/network`, `/app/predictions`, and `/app/awareness` remain UI placeholders reserved for Phases 2+ (`P3`–`P6`).
2. **Ephemeral Container Filesystem on PaaS (Railway):**
   - Incident image attachments write to disk (`UPLOAD_DIR`, default `backend/uploads`) and trained ML `*.joblib` artifacts are gitignored (`ML_MODELS_DIR`, default `backend/app/ml/models`). Without mounting persistent volumes or regenerating models during image build/start, uploads disappear across container restarts and threat scans fall back to `rules-only` mode.
3. **Production Email Delivery:** `EMAIL_BACKEND=console` is disabled automatically when `ENV=production` so tokens never log in production. Configure `EMAIL_BACKEND=smtp` (e.g., Gmail App Password, Brevo, or Resend) before public signups in production.
4. **Process-Local Rate Limiter:** `backend/app/core/rate_limit.py` uses in-memory sliding windows (sufficient for single-worker Railway/demo instances; multi-worker horizontal scaling requires Redis later).
5. **External PostgreSQL Live Smoke & Desktop DevTools Inspection:** PostgreSQL SQLAlchemy/DDL compatibility, Alembic normalization, and UTC queries have been verified cleanly offline; before live judging on Railway PostgreSQL, run `alembic upgrade head` and `GET /api/ready` against the target Postgres instance. Chrome remote debugging (`DevToolsActivePort`) was inactive in this environment, so manual visual verification in Chrome across `1440px`, `1024px`, and `390px` is recommended after startup.

---

## 3. Local Startup Commands (Windows PowerShell)

Run each service in a separate PowerShell terminal from the repository root.

### Terminal 1 — Backend (`http://127.0.0.1:8000`)

```powershell
cd backend
.\venv\Scripts\Activate.ps1
# First time or after pulls:
alembic upgrade head
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1
```

### Terminal 2 — Frontend (`http://localhost:3000`, proxying `/api/*`)

```powershell
cd frontend
npm run build
npm run start
```

*(For active frontend development with hot reload, run `npm run dev` instead of `npm run build; npm run start`.)*

### Optional Terminal 3 — Public HTTPS Sharing Tunnel

```powershell
cloudflared tunnel --url http://localhost:3000
# Alternative:
ngrok http 3000
```

Set `FRONTEND_BASE_URL`, `CORS_ORIGINS`, `COOKIE_SECURE=true`, `SHARE_MODE=true` in `backend/.env` and `ALLOWED_DEV_ORIGINS=<tunnel-host>` in `frontend/.env.local` (leave `NEXT_PUBLIC_API_URL` unset so all browser requests use same-origin `/api/*`), then restart Terminals 1 and 2.

---

## 4. Database Initialization & Seeding Instructions

From `backend/` with virtual environment activated:

1. **Apply Schema Migrations (SQLite or PostgreSQL):**
   ```powershell
   alembic upgrade head
   ```
   *(Both `postgres://` and `postgresql://` URLs automatically normalize to `postgresql+psycopg://` via `psycopg[binary]`.)*

2. **Seed Institutions & Departments:**
   - **Recommended for production / clean environments (no passworded test accounts created):**
     ```powershell
     .\venv\Scripts\python.exe -m scripts.seed_dev --institutions-only
     ```
   - **Local / Hackathon Demo Full Seed (requires non-placeholder `SEED_DEFAULT_PASSWORD` when `ENV=production`):**
     ```powershell
     .\venv\Scripts\python.exe -m scripts.seed_dev
     .\venv\Scripts\python.exe -m scripts.seed_demo_incidents
     .\venv\Scripts\python.exe -m scripts.seed_demo_logins
     ```
     `seed_dev` idempotently creates **Demo Institute of Technology (`DIT`, `@demo-it.edu`)**, **Sample University (`SU`, `@sample-uni.edu`)**, baseline accounts (`superadmin@cyberplatform.local`, `admin@demo-it.edu`, `faculty@demo-it.edu`, `student@demo-it.edu`), and prints a one-time `DIT` admin invitation code on first creation.

---

## 5. ML Model Provisioning Instructions

Trained `.joblib` model binaries are excluded from Git via `.gitignore`, so provision them on any fresh host/build before serving traffic:

```powershell
cd backend
# Option A (real datasets if placed under ../data/downloads/ as described in data/README.md):
.\venv\Scripts\python.exe -m scripts.prepare_datasets
.\venv\Scripts\python.exe -m app.ml.train

# Option B (fresh container / cloud build without raw CSVs — generates synthetic baseline + metrics.json):
.\venv\Scripts\python.exe -m app.ml.train
```

To persist models on a mounted volume (e.g. Railway), set `ML_MODELS_DIR=/data/ml-models` before running `python -m app.ml.train` and starting Uvicorn. If model files are absent at runtime, `analysis_service` degrades safely to `rules-only` scoring without crashing requests.

---

## 6. Registration & Login Guide

1. **Student Onboarding:**
   - Visit `/register`, choose **Student**, select an institution (e.g. `Demo Institute of Technology`), pick a department, enter an institutional email (`*@demo-it.edu`), enrollment ID, course/year/semester, password (`>= 10` chars with letter + number), and accept Terms.
   - Open the `/verify-email?token=...` link (delivered via SMTP inbox, or backend terminal when `EMAIL_BACKEND=console` in local dev). Verification moves the student directly to `active` -> sign in at `/login`.
2. **Faculty Onboarding:**
   - Choose **Faculty** on `/register`, verify email -> status becomes `pending_approval`.
   - An **active `admin` of the same institution** signs in -> opens `/app/users` -> approves the faculty account -> faculty signs in at `/login`.
3. **Administrator Onboarding (Invitation Only):**
   - A `super_admin` opens `/app/users` -> **Admin invitations** -> generates a single-use code for the target institution.
   - Register via `/register` -> **Administrator** with that invitation code, verify email (`pending_approval`), then have `super_admin` approve the administrator on `/app/users`.
4. **Expired Verification Links:**
   - Opening an expired token on `/verify-email` shows an error banner and an inline **"Resend link"** form (`POST /api/auth/resend-verification`) to request a fresh 24-hour token.

---

## 7. Required Environment Variable Names (No Secret Values Stored)

### Backend (`backend/.env` / Railway Variables)

| Variable | Purpose | Production Requirement |
| :--- | :--- | :--- |
| `ENV` | `development` or `production` | Set `production` publicly |
| `DATABASE_URL` | SQLite path or PostgreSQL URI (`psycopg[binary]`) | Railway PostgreSQL URL |
| `SECRET_KEY` | HS256 JWT signing secret | Required random string (startup fails if empty/placeholder in `production`) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | JWT access TTL (default `15`) | Recommended `15` |
| `REFRESH_TOKEN_EXPIRE_DAYS` | Refresh session TTL (default `7`) | Recommended `7` |
| `SEED_DEFAULT_PASSWORD` | Password for dev seed accounts | Never leave placeholder; use `--institutions-only` in prod if dev users aren't needed |
| `CORS_ORIGINS` | Comma-separated allowed browser origins (`*` forbidden) | Exact Vercel/frontend HTTPS URL(s) |
| `COOKIE_SECURE` | Sets `Secure` attribute on `refresh_token` cookie | `true` on HTTPS (`false` on local `http://localhost:3000`) |
| `FRONTEND_BASE_URL` | Base URL for verification and approval email links | Exact public HTTPS frontend URL |
| `UPLOAD_DIR` | Persistent root directory for incident image uploads | Mount persistent Railway volume (optional locally) |
| `ML_MODELS_DIR` | Directory for `.joblib` artifacts & `metrics.json` | Set if storing models on persistent volume |
| `EMAIL_BACKEND` | `console` (dev only), `smtp`, or `noop` | Set `smtp` (`console` auto-disabled in `production`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_STARTTLS` | SMTP server credentials and sender identity | Required when `EMAIL_BACKEND=smtp` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional Gemini API key and model name | Optional (falls back cleanly to templates) |
| `ENABLE_TEST_ROUTES` | Enables `/api/_test/*` when `ENV=development` | `false` |
| `SHARE_MODE` | Disables `/docs`, `/redoc`, `/openapi.json` | `true` when publicly shared |

### Frontend (`frontend/.env.local` / Vercel Variables)

| Variable | Purpose | Production Requirement |
| :--- | :--- | :--- |
| `BACKEND_INTERNAL_URL` | Runtime Next.js proxy rewrite target (`src/proxy.ts`) for `/api/:path*` (never exposed client-side) | Railway backend internal/public HTTPS URL |
| `ALLOWED_DEV_ORIGINS` | Comma-separated hostnames allowed in `next dev` | Unneeded for `next start` / Vercel; set tunnel host in `dev` |
| `NEXT_PUBLIC_API_URL` | Optional browser direct-API override | Leave **unset** so all browser traffic uses same-origin `/api/*` proxy |

---

## 8. Vercel + Railway + PostgreSQL Deployment Readiness Checklist

- [ ] Provision **PostgreSQL** on Railway (`DATABASE_URL`) and confirm `psycopg[binary]` installs from `backend/requirements.txt`.
- [ ] Mount persistent **Railway Volumes** (or object storage in later phases) for `UPLOAD_DIR` and `ML_MODELS_DIR`.
- [ ] Set all required Railway backend env vars (`ENV=production`, strong `SECRET_KEY`, `COOKIE_SECURE=true`, `SHARE_MODE=true`, `ENABLE_TEST_ROUTES=false`, `CORS_ORIGINS=https://<vercel-app>`, `FRONTEND_BASE_URL=https://<vercel-app>`, `EMAIL_BACKEND=smtp` + SMTP credentials).
- [ ] Run backend release/bootstrap commands on Railway: `alembic upgrade head`, `python -m app.ml.train`, and `python -m scripts.seed_dev --institutions-only` (plus manually invite/seed initial admin cleanly without default passwords).
- [ ] Verify Railway `GET /api/health` (`200 ok`) and `GET /api/ready` (`200 ready`, `database="ok"`, `active_institutions >= 1`, `ml_models="loaded"`).
- [ ] Deploy `frontend/` on **Vercel** with `BACKEND_INTERNAL_URL=https://<railway-backend-domain>` and `NEXT_PUBLIC_API_URL` **unset** so `src/proxy.ts` rewrites `/api/:path*` at runtime cleanly over same origin (note: changing `BACKEND_INTERNAL_URL` takes effect at runtime without rebuilding `.next`).
- [ ] Smoke-test end-to-end on the deployed Vercel URL: `/register` (institutions + departments dropdowns, student registration & verification, faculty pending flow), `/login`, page reload session persistence (`/api/auth/refresh`), role redirect guards, and `/app/scan`.
