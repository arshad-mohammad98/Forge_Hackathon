# CampusGuard — Render Free Backend Deployment Guide

> **Service Type:** Render Free Web Service (`512 MiB` RAM, spins down after 15 minutes of inactivity) running FastAPI + single-worker Uvicorn backed by Supabase PostgreSQL, Supabase Private Storage (`incident-attachments` & `ml-models`), and Brevo HTTPS transactional email.

---

## 1. Repository Configuration Files

- **[`render.yaml`](../render.yaml):** Render Blueprint defining `campusguard-api` without committing any secrets.
- **[`backend/.python-version`](../backend/.python-version):** Pins `3.14.7`.
- **[`backend/requirements.txt`](../backend/requirements.txt):** Exact reproducible package pins (`fastapi==0.168.0`, `uvicorn==0.56.0`, `sqlalchemy==2.1.10`, `psycopg==3.3.10`, `scikit-learn==1.10.0`, `joblib==1.6.0`, etc.).

---

## 2. Exact Render Web Service Settings

| Setting | Value |
| --- | --- |
| **Root Directory** | `backend` |
| **Runtime / Environment** | `Python 3` (`PYTHON_VERSION=3.14.7`) |
| **Instance Type** | `Free` (`INR 0`) |
| **Build Command** | `pip install -r requirements.txt && python -m scripts.provision_ml_models --require-models` |
| **Start Command** | `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1}"` |
| **Health Check Path** | `/api/health` |

### Why These Settings Matter on Render Free

- **Single Worker (`--workers 1`) & Thread Caps (`OMP_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1`):** Both `.joblib` artifacts (~`23.66 MiB` total) load once per worker into a thread-safe memory cache inside `analysis_service.py`, keeping total process working set comfortably under `512 MiB` (~`172 MiB` at boot / `/api/health`, ~`222–231 MiB` peak after ML model load). Multiple workers would multiply ML RAM usage and risk OOM kills.
- **ML Provisioning During Render Build Stage:** Running `python -m scripts.provision_ml_models --require-models` inside `Build Command` downloads pinned models from private `ml-models` storage once during deploy with trusted host checks, SHA-256 verification, and scikit-learn compatibility testing, baking the verified artifacts into the build slug. At runtime, Uvicorn binds `$PORT` immediately while FastAPI `lifespan` performs a fast (~`29 ms`) in-process presence + optional SHA-256 integrity check without blocking cold starts on network downloads or spawning a second Python process.
- **Bounded Proxy Header Trust (`FORWARDED_ALLOW_IPS`):** Restricts trusted proxy hops to loopback and private RFC-1918 proxy ranges instead of unsafe wildcard `*` spoofing (`ENV=production` rejects `FORWARDED_ALLOW_IPS=*`).
- **Lightweight Liveness (`/api/health`) vs. Cached Strict Readiness (`/api/ready`):** `/api/health` stays zero-dependency fast for Render platform health probes (`~8 ms`); `/api/ready` verifies PostgreSQL (`connect_timeout=5`, `SET LOCAL statement_timeout = 3000`, `SELECT 1` + `institutions` count) AND valid loaded ML artifacts (cached cleanly across repeated probes once verified, returning `503 not_ready` if DB is unavailable or required models fail checksum/compatibility checks), while redacting detailed topology fields (`database_backend`, `email_backend`, `storage_backend`, `gemini_configured`, `active_institutions`) when `ENV=production` or `SHARE_MODE=true`.

---

## 3. Environment Variables Reference

### Non-Secret Deployment Configuration (Pre-defined in `render.yaml`)

| Variable | Value | Purpose |
| --- | --- | --- |
| `PYTHON_VERSION` | `3.14.7` | Matches local scikit-learn / joblib runtime |
| `ENV` | `production` | Enables strict security checks & `/api/ready` fail-closed/redaction |
| `SHARE_MODE` | `true` | Disables `/docs`, `/redoc`, `/openapi.json` |
| `ENABLE_TEST_ROUTES` | `false` | Keeps `/api/_test/*` unmounted |
| `COOKIE_SECURE` | `true` | Forces `Secure` flag on refresh/demo cookies over HTTPS |
| `REQUIRE_ML_MODELS` | `true` | Disallows silent `rules-only` fallback if ML models fail to load |
| `OMP_NUM_THREADS` / `OPENBLAS_NUM_THREADS` | `1` / `1` | Bounds BLAS thread memory inside 512 MiB container |
| `DB_SSL_MODE` | `require` | Enforces TLS on PostgreSQL connections |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` / `DB_POOL_RECYCLE` | `5` / `5` / `300` | Safe SQLAlchemy pooling for Supabase Session Pooler |
| `STORAGE_BACKEND` | `supabase` | Streams incident attachments via private Supabase bucket |
| `SUPABASE_STORAGE_BUCKET` | `incident-attachments` | Private attachment bucket |
| `ML_MODELS_BUCKET` | `ml-models` | Private ML artifact bucket |
| `ML_MODELS_RELEASE_PREFIX` | `releases/20261214T161922Z-375b7b5a` | Immutable release directory |
| `ML_URL_MODEL_SHA256` | `375b7b5af26c055cbbed5ecfa95b3fdf035bff6d14dce7072a534b559015461a` | Expected URL model digest |
| `ML_MESSAGE_MODEL_SHA256` | `e9f53090eaaee155952ca032d458774a7c43bee11a6179817b72a25ec271478f` | Expected message model digest |
| `ML_METRICS_SHA256` | `9062cd74f801dd64de862fad0a3ff886a99b5c770d38a34504ce9dbd22bd7c3a` | Expected metrics metadata digest |
| `EMAIL_BACKEND` | `brevo` | HTTPS API delivery on port 443 |
| `DEMO_MODE_ENABLED` | `true` | Enables isolated synthetic judge demo workspaces |
| `EVALUATION_SIGNUP_ENABLED` | `true` | Enables persistent evaluation student signup (`CGEVAL`) |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1` | Trusted proxy IP/CIDR list |

### Private Secrets & Environment Origins (`sync: false` — Configure in Render Dashboard Only)

| Variable | Example / Format | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require` | **Required.** Supabase Session Pooler URI (IPv4 port `5432`) |
| `SECRET_KEY` | Render `generateValue: true` or `openssl rand -hex 32` | **Required.** Must be >= 32 chars non-placeholder |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | **Required.** Project root URL (no `/rest/v1` suffix) |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` (or legacy `service_role` JWT) | **Required.** Private storage key for attachments & ML bucket |
| `BREVO_API_KEY` | `xkeysib-...` | **Required.** Brevo v3 transactional key |
| `BREVO_SENDER_EMAIL` | `<verified-sender>@<domain>` | **Required.** Verified sender address in Brevo |
| `FRONTEND_BASE_URL` | `https://<your-vercel-domain>.vercel.app` | **Required.** Used for email verification & account links |
| `CORS_ORIGINS` | `https://<your-vercel-domain>.vercel.app` | **Required.** Exact Vercel HTTPS origin(s); never `*` |
| `PRIVACY_CONTACT_EMAIL` | `privacy@<your-domain>` | **Recommended.** Genuine monitored privacy desk mailbox (`sync: false`) |
| `GRIEVANCE_OFFICER_EMAIL` | `grievance@<your-domain>` | **Recommended.** Genuine monitored Grievance Officer mailbox (`sync: false`) |
| `GEMINI_API_KEY` | `AIza...` | Optional; omit or blank to use deterministic explanations |

---

## 4. Database Initialization Safety Note

No automatic database resets, schema drops, migrations, or demo seeders run during FastAPI HTTP startup. Our live Supabase PostgreSQL instance is already initialized at Alembic head `d4b2c8e19f03` with RLS hardening and 3 non-privileged seeded institutions (`DIT`, `SU`, `CGEVAL`).

For a brand-new database only, run these one-time commands manually via Render Shell (or locally against the target URL):

```bash
python -m alembic upgrade head
python -m scripts.harden_supabase_exposure
python -m scripts.seed_dev --institutions-only
python -m scripts.seed_evaluation
python -m scripts.check_db_connection --check-storage
```

---

## 5. Post-Deploy Verification & Failure Recovery

After Render reports the service live at `https://<render-service>.onrender.com`:

1. `GET https://<render-service>.onrender.com/api/health` -> HTTP `200` (`{"status":"ok","service":"cyber-platform-api"}`)
2. `GET https://<render-service>.onrender.com/api/ready` -> HTTP `200` (`{"status":"ready","service":"cyber-platform-api","database":"ok","ml_models":"loaded"}`, with internal backend diagnostics redacted)
3. `GET https://<render-service>.onrender.com/docs` -> HTTP `404`
4. `GET https://<render-service>.onrender.com/api/_test/ping` -> HTTP `404`
5. `GET https://<render-service>.onrender.com/api/institutions` -> HTTP `200` returning active institutions without secrets.

**Common Recovery Steps:**
- **Boot fails on `SECRET_KEY` or `FORWARDED_ALLOW_IPS`:** Confirm `SECRET_KEY` is at least 32 characters and `FORWARDED_ALLOW_IPS` is not `*`.
- **Database connection failure:** Ensure `DATABASE_URL` uses the IPv4 Session Pooler on port `5432` with `?sslmode=require` (direct IPv6 `db.<ref>.supabase.co` is unreachable from Render Free).
- **Email verification links point to `localhost`:** Set `FRONTEND_BASE_URL` and `CORS_ORIGINS` to your deployed `https://<app>.vercel.app` URL and redeploy/restart Render.
