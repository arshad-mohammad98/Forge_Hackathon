# CampusGuard — Free Deployment Guide (INR 0 Stack)

> **Target Architecture:** Frontend on **Vercel Hobby** -> Backend on **Render Free Web Service** -> Database on **Supabase PostgreSQL** -> Attachments on **Supabase Private Storage** -> Transactional Email via **Brevo HTTPS API** -> Optional LLM explanations via **Gemini API** (deterministic template fallback) -> Source on **GitHub**.

---

## 1. Prerequisites & Account Preparation (INR 0 Tiers)

1. Push the repository to a **GitHub** repository (never commit `.env`, `.env.local`, `*.db`, or `*.joblib`).
2. Create free-tier accounts on:
   - **Supabase** (PostgreSQL database + Private Storage bucket)
   - **Brevo** (Transactional Email HTTPS API — free tier allows HTTPS port 443 delivery where Render Free blocks SMTP ports)
   - **Render** (Free Web Service for FastAPI backend)
   - **Vercel** (Hobby plan for Next.js frontend)
   - *(Optional)* **Google AI Studio** (`GEMINI_API_KEY`) for LLM threat explanations

---

## 2. Supabase Setup (PostgreSQL + Private Storage)

### 2.1 PostgreSQL Connection String
1. Open your Supabase project -> **Connect / Database settings**.
2. Copy the **Session Pooler** URI (`aws-0-<region>.pooler.supabase.com:5432`, IPv4-compatible for Render Free; avoid IPv6-only direct `db.<ref>.supabase.co:5432` unless your host supports IPv6):
   ```text
   postgresql://postgres.<project-ref>:<DB_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```
   *(CampusGuard automatically normalizes `postgresql://` -> `postgresql+psycopg://`, appends `sslmode=require` if omitted, sets `prepare_threshold=None` for PgBouncer safety, and pools conservatively with `pool_size=5, max_overflow=5`.)*

### 2.2 Private Attachment Bucket
1. Open **Storage** in Supabase and create a **Private** bucket named `incident-attachments` (**Public bucket MUST stay OFF**).
2. Copy your Project URL (`SUPABASE_URL`, e.g. `https://<project-ref>.supabase.co`) and **Service Role Key** (`SUPABASE_SERVICE_ROLE_KEY`) from **Project Settings -> API**.
3. Keep `STORAGE_BACKEND=supabase` on Render. FastAPI enforces user/admin RBAC and `institution_id` scoping (`404` across institutions) BEFORE streaming objects from Supabase's authenticated endpoint; no public bucket URL is ever exposed.

### 2.3 *(Optional)* Private ML Artifact Hosting
Trained `.joblib` models (`url_model.joblib` `22.53 MiB`, `message_model.joblib` `1.12 MiB`) are gitignored (`backend/app/ml/models/*.joblib`). To enable full ML scoring on Render instead of `rules-only` fallback:
1. Create a second **Private** Supabase bucket `ml-models` (or private HTTPS artifact host).
2. Upload local `backend/app/ml/models/url_model.joblib`, `message_model.joblib`, and `metrics.json`.
3. Generate authenticated/signed URLs or Supabase object URLs (`https://<project>.supabase.co/storage/v1/object/authenticated/ml-models/url_model.joblib`) together with SHA-256 digests printed locally via:
   ```powershell
   cd backend
   .\venv\Scripts\python.exe -m scripts.provision_ml_models --print-hashes
   ```
4. Set `ML_URL_MODEL_URL`, `ML_URL_MODEL_SHA256`, `ML_MESSAGE_MODEL_URL`, `ML_MESSAGE_MODEL_SHA256`, and optional `ML_METRICS_URL` on Render.
   - `python -m scripts.provision_ml_models` enforces HTTPS + exact 64-char SHA-256 verification before placing `.joblib` files into `ML_MODELS_DIR`.
   - If you skip ML provisioning, CampusGuard starts cleanly in **rules-only fallback mode** (`ml_models="rules_fallback"`, `/app/security` displays an honest `degraded_mode` banner, and scans still operate using deterministic scam and threat rules).

---

## 3. Brevo Transactional Email HTTPS Setup

1. Log into **Brevo** -> **SMTP & API -> API Keys** -> generate an API key (`BREVO_API_KEY`).
2. Add and verify your sender email / domain under **Senders, Domains & Dedicated IPs** -> use that verified email as `BREVO_SENDER_EMAIL`.
3. Set in Render:
   ```env
   EMAIL_BACKEND=brevo
   BREVO_API_KEY=<your-brevo-api-key>
   BREVO_SENDER_EMAIL=<verified-sender@your-domain.com>
   BREVO_SENDER_NAME=CampusGuard
   ```
4. Verification emails (`/verify-email?token=...`) and account approval/rejection notices run in FastAPI `BackgroundTasks` over HTTPS (`https://api.brevo.com/v3/smtp/email`), never exposing API keys or tokens in logs or responses.

---

## 4. Render Free Web Service (FastAPI Backend)

Create a **Web Service** on Render connected to your GitHub repo:

- **Root Directory:** `backend`
- **Runtime:** Python 3 (ensure `requirements.txt` includes `psycopg[binary]`; match Python `3.14.x` / `scikit-learn` `1.10.0` if loading pre-trained `.joblib` artifacts, or retrain during build if your host runs a different `scikit-learn` minor version — corrupt or version-mismatched pickles fall back safely to `rules-only` rather than crashing)
- **Instance Type:** Free (`512 MB` RAM limit, sleeps after 15 minutes of inactivity)
- **Build Command:**
  ```bash
  pip install -r requirements.txt && python -m scripts.provision_ml_models --require-models
  ```
  *(Bakes SHA-256 verified ML models into the Render build image so cold starts never download 23.66 MiB at runtime. Never train inside FastAPI startup.)*
- **Pre-Deploy / First-Time Release Commands (run once after setting env vars, or via Render Shell):**
  ```bash
  alembic upgrade head
  python -m scripts.harden_supabase_exposure
  python -m scripts.seed_dev --institutions-only
  python -m scripts.seed_evaluation
  python -m scripts.check_db_connection
  ```
  *(Use `--institutions-only` and `seed_evaluation` in production so no passworded dev test accounts are created, and `harden_supabase_exposure` so anonymous Supabase Data API access is blocked; see [docs/SUPABASE_SETUP.md](./SUPABASE_SETUP.md) for full Supabase details.)*
- **Start Command:**
  ```bash
  uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1}"
  ```
  > **Critical:** Keep `--workers 1` and set `OMP_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1` so the combined FastAPI + Scikit-learn process stays within `512 MiB` RAM (~`172 MiB` boot, ~`222–231 MiB` peak after loading ML models). Never specify `FORWARDED_ALLOW_IPS=*` in production and never train ML models on startup.
- **Health Check Path:** `/api/health` (lightweight liveness without initializing ML libraries)

---

## 5. Vercel Hobby (Next.js Frontend)

Create a **Project** on Vercel imported from your GitHub repo:

- **Framework Preset:** Next.js
- **Root Directory:** `frontend`
- **Environment Variables:**
  - `BACKEND_INTERNAL_URL` = `https://<your-render-service>.onrender.com` (server-side runtime proxy used by `src/proxy.ts`)
  - Leave `NEXT_PUBLIC_API_URL` **UNSET** so browser requests stay same-origin (`/api/*`), keeping `httpOnly` `refresh_token` cookies (`SameSite=Lax`, `Path=/api/auth`) working reliably without third-party cookie blocking.
- Deploy, copy your final Vercel HTTPS URL (`https://<your-app>.vercel.app`), and set it on Render in **both**:
  - `FRONTEND_BASE_URL=https://<your-app>.vercel.app`
  - `CORS_ORIGINS=https://<your-app>.vercel.app`

---

## 6. Post-Deploy Verification Checklist

1. Verify backend readiness directly: `GET https://<your-render-service>.onrender.com/api/ready` -> `200 ready`, `database="ok"`, `active_institutions >= 1`, `storage_backend="supabase"`, `email_backend="brevo"`.
2. Open `https://<your-app>.vercel.app/register` -> if Render was sleeping, verify the calm waking status banner recovers cleanly and populates institutions & departments.
3. Register a test student account -> verify confirmation email arrives via Brevo linking to `https://<your-app>.vercel.app/verify-email?token=...` -> complete verification -> log in at `/login` -> reload `/app` to verify `refresh_token` cookie persistence.
4. Submit an incident with a small PNG screenshot on `/app/report` -> confirm it appears in `/app/reports/[id]` and streams privately via `/api/incidents/{id}/attachments/{att_id}` (and returns `404` for a different institution/user).
5. Run a scan on `/app/scan` and inspect `/app/security` -> **Model information** to verify either active loaded ML metrics or honest `degraded_mode` fallback display.
