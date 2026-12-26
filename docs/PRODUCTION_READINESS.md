# CampusGuard — Phase 13 Production Readiness Report

**Report Date:** 26 December 2026 | **Budget:** **INR 0** | **Feature Freeze State:** Local verification complete (Supabase parity untouched at Alembic `9c2d4e8a1b07`)

---

## 1. Confirmed Target Infrastructure & Free-Tier Fit

| Layer | Provider (INR 0 Tier) | Deployed Configuration / Contract | Status |
| --- | --- | --- | --- |
| **Frontend & Edge Proxy** | Vercel Hobby | Next.js `16.5.1` (`frontend/`), dynamic same-origin `/api/:path*` proxy (`frontend/src/proxy.ts` via server-only `BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_API_URL` unset) | **Verified** (`next build` 36 routes clean; live Vercel routes HTTP `200`) |
| **Backend Web Service** | Render Free (`512 MiB` RAM) | FastAPI + single-worker Uvicorn (`--workers 1 --proxy-headers`), `OMP_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1`, build-stage SHA-256 ML provisioning | **Verified locally & probed live** (`/api/health`, `/api/ready`) |
| **Relational Database** | Supabase PostgreSQL (`17.12`) | Session Pooler IPv4 `port 5432`, `psycopg 3.3.10`, `sslmode=require`, `prepare_threshold=None`, conservative pooling (`5` + `5` overflow), RLS + Data API `anon`/`authenticated` lockout on `34` tables | **Verified live** (`9c2d4e8a1b07`, `33` app tables + `alembic_version`) |
| **Private Object Storage** | Supabase Private Storage | Private buckets `incident-attachments` & `ml-models` (`Public` OFF), authenticated `sb_secret_` / legacy `service_role` server-only proxy | **Verified read-only & tested** |
| **Transactional Email** | Brevo HTTPS API (`v3/smtp/email`) | `EMAIL_BACKEND=brevo` over port `443` (`300`/day free tier), FastAPI `BackgroundTasks`, token-safe error logging | **Implemented** (verified with mocked HTTP; live sending requires configured `BREVO_API_KEY` & verified sender) |
| **ML & Explanations** | `scikit-learn` `1.10.0` + Gemini fallback | `url_model.joblib` (`22.53 MiB`) & `message_model.joblib` (`1.12 MiB`) baked in Render build via SHA-256 verification; deterministic explainer templates default unless opt-in + `GEMINI_API_KEY` | **Verified** (`ml-models` artifact hashing & local inference passed) |

---

## 2. Exact Build, Migration & Startup Commands

### Backend (`render.yaml` / Render Web Service)
- **Root Directory:** `backend` (`Python 3.14.7`)
- **Build Command:**
  ```bash
  pip install -r requirements.txt && python -m scripts.provision_ml_models --require-models
  ```
- **Start Command:**
  ```bash
  uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1}"
  ```
- **Database Migration & Hardening (run manually against target PostgreSQL — never inside HTTP startup):**
  ```bash
  cd backend
  python -m alembic upgrade head
  python -m scripts.harden_supabase_exposure
  python -m scripts.seed_dev --institutions-only
  python -m scripts.seed_evaluation
  python -m scripts.check_db_connection --check-storage
  ```

### Frontend (`Vercel Hobby`)
- **Root Directory:** `frontend`
- **Build Command:** `npm run build`
- **Required Env Var:** `BACKEND_INTERNAL_URL=https://<render-service>.onrender.com` *(Leave `NEXT_PUBLIC_API_URL` unset)*

---

## 3. Measured Runtime, Memory & Bundle Benchmarks

### 3.1 Backend Startup & Memory (Windows Python `3.14.7`, local venv)
Measured directly via Windows `GetProcessMemoryInfo` cleanly against `app.main`:
- **`from app.main import app` import duration:** `3.149s`
- **FastAPI boot RSS working set (pre-ML load):** **`180.06 MiB`**
- **First ML inference + model bundle load (`analyze_content`):** `0.315s`
- **Peak steady-state RSS working set with both `.joblib` bundles cached:** **`225.82 MiB`** (`< 45%` of Render Free `512 MiB` RAM ceiling)
- **Production Warm API Latency (`verify_m9_e2e.mjs` against Uvicorn `--workers 1`):**
  - `GET /api/predictions/overview`: **`25.92 ms`** mean
  - `GET /api/awareness/admin/analytics`: **`12.19 ms`** mean

### 3.2 ML Artifact Sizes & SHA-256 Hashes (`backend/app/ml/models/`)
- `url_model.joblib` (gitignored, private `ml-models` bucket): `23,620,126 B` (`22.53 MiB`)
- `message_model.joblib` (gitignored, private `ml-models` bucket): `1,179,568 B` (`1.12 MiB`)
- `metrics.json` (tracked): `4,050 B`

### 3.3 Next.js `16.5.1` Production Chunk Telemetry (`npm run build`)
Total compiled client chunks across `.next/static/chunks`: **`3.11 MiB`** (largest shared chunk `384.3 KiB`). Representative route entry sizes parsed from compiled `.next/server/app/*.html`:

| Route | Loaded Script Files | Raw Client JS (`KiB`) | Gzipped Client JS (`KiB`) |
| --- | :---: | ---: | ---: |
| `/` (Landing) | `13` | `824.5` | `265.9` |
| `/demo` | `12` | `786.9` | `257.8` |
| `/app` (Security dashboard) | `18` | `1326.8` | `412.3` |
| `/app/scan` | `14` | `843.0` | `274.1` |
| `/app/threat-graph` | `17` | `1008.4` | `324.4` |
| `/app/ai-analyst` | `16` | `985.1` | `320.1` |
| `/app/analytics` | `19` | `1491.1` | `464.2` |
| `/app/security-monitoring` | `19` | `1453.8` | `454.1` |
| `/app/digital-twin` | `14` | `819.3` | `266.6` |
| `/app/predictions` | `14` | `822.1` | `267.5` |
| `/app/awareness` | `14` | `822.2` | `267.5` |
| `/app/profile` | `15` | `959.7` | `313.2` |

### 3.4 Live Production Cold-Start Check (`https://forge-hackathon-nine.vercel.app`)
Observed during a single read-only verification pass before local Phase 13 documentation:
- Public SSR routes (`/`, `/demo`, `/login`, `/register`, `/privacy`, `/grievance`): HTTP **`200`** (`690.9–1880.3 ms`).
- Sleeping Render Free backend cold start: initial probes timed out at `35s` client timeout while waking; `/api/demo/config` (`738.1 ms`), `/api/auth/evaluation/config` (`2805.0 ms`), `/api/health` (`{"status":"ok","service":"cyber-platform-api"}`, `43,250 ms` wake probe), and `/api/ready` (`{"status":"ready","database":"ok","ml_models":"loaded"}`, `7,319.5 ms`) all succeeded cleanly within the frontend `120s` bounded recovery coordinator (`frontend/src/lib/api/readiness-core.ts`).

---

## 4. Production Deployment & Operational Checklist

1. **Secrets Hygiene:** Verify `.env`, `.env.local`, `*.db`, `*.joblib`, and `backend/backups/` stay untracked (`git status` verified clean of secrets). Set `SECRET_KEY` (>= 32 chars), `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `FRONTEND_BASE_URL`, `CORS_ORIGINS`, `COOKIE_SECURE=true`, `SHARE_MODE=true`, `ENV=production`, and `REQUIRE_ML_MODELS=true` strictly inside Render/Vercel dashboards.
2. **Privacy Grievance Contacts:** Configure genuine monitored addresses for `PRIVACY_CONTACT_EMAIL` and `GRIEVANCE_OFFICER_EMAIL` in Render if direct mailbox display is desired alongside `/grievance`.
3. **Retention Schedule:** Schedule daily `02:00 UTC` execution of `POST /api/admin/privacy/retention/apply` (`{"dry_run": false}`) as `super_admin` or via external worker (`python -m scripts.apply_retention --dry-run` first) rather than enabling background threads inside Render Free web service.
4. **Release Candidate State:** Phase 13 and Phase 14A fixes (`common.py` UUID audit preservation, Faculty RBAC verification, responsive/Digital Twin/copy/guided tour/cold-start single-POST onboarding, DPDP retention dry-run verification, and `RELEASE_CANDIDATE.md`) are verified locally (**`158`** pytest, **`18`** Node frontend tests, **`36`** built routes, **`38`** Phase 13 + **`25`** Phase 14A responsive viewport checks) without requiring any database schema migration (`9c2d4e8a1b07` remains unchanged).
