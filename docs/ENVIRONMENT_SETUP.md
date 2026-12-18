# CampusGuard — Environment Setup Reference

> **Security Rule:** Real secrets live ONLY in `backend/.env`, `frontend/.env.local`, Render Environment Variables, or Vercel Project Settings. Never commit real credentials or print tokens/keys in logs. Always maintain placeholder values in `.env.example`.

---

## 1. Backend Environment Variables (`backend/.env` / Render)

### Core Runtime & Database
| Variable | Local Development | Production (Render + Supabase) | Notes |
| :--- | :--- | :--- | :--- |
| `ENV` | `development` | `production` | Controls strict `SECRET_KEY` check and disables console email tokens in production |
| `DATABASE_URL` | `sqlite:///./cyber_platform.db` | Supabase Session Pooler URI (`port 5432`) | Auto-normalizes `postgres://` & `postgresql://` -> `postgresql+psycopg://` |
| `DB_SSL_MODE` | *(empty)* | `require` | Automatically applied on `ENV=production` / `.supabase.*` hosts if omitted in URI |
| `DB_POOL_SIZE` | `5` | `5` | Base SQLAlchemy pool connections for non-SQLite databases |
| `DB_MAX_OVERFLOW` | `5` | `5` | Extra burst connections capped for free-tier Postgres limits |
| `DB_POOL_RECYCLE` | `300` | `300` | Recycle pooled Postgres connections every 5 minutes |

### Authentication & Seed Safety
| Variable | Local Development | Production (Render) | Notes |
| :--- | :--- | :--- | :--- |
| `SECRET_KEY` | Random dev secret | Strong random 32+ byte secret | Startup fails if empty or placeholder when `ENV=production` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `15` | `15` | Short-lived HS256 JWT lifetime |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `7` | `7` | Rotating `httpOnly` cookie lifetime |
| `SEED_DEFAULT_PASSWORD` | Custom local dev password | *(empty with `--institutions-only`)* | Never leave placeholder when running `seed_dev` in `production` or `SHARE_MODE=true` |

### Proxy, CORS, Cookies & Public Safeguards
| Variable | Local Development | Production (Render) | Notes |
| :--- | :--- | :--- | :--- |
| `CORS_ORIGINS` | `http://localhost:3000` | `https://<app>.vercel.app` | Comma-separated origins; `"*"` forbidden with credentials |
| `COOKIE_SECURE` | `false` | `true` | Requires `true` over HTTPS (`SameSite=Lax`, `HttpOnly`, `Path=/api/auth`) |
| `FRONTEND_BASE_URL` | `http://localhost:3000` | `https://<app>.vercel.app` | Base URL embedded in verification and approval emails |
| `ENABLE_TEST_ROUTES` | `false` | `false` | Gates dev-only `/api/_test/*` routes strictly |
| `SHARE_MODE` | `false` | `true` | Disables `/docs`, `/redoc`, `/openapi.json` publicly |

### Private Storage (Local Disk vs Supabase Private Bucket)
| Variable | Local Development | Production (Render + Supabase) | Notes |
| :--- | :--- | :--- | :--- |
| `STORAGE_BACKEND` | `local` | `supabase` | Selects `LocalAttachmentStorage` vs `SupabasePrivateStorage` |
| `SUPABASE_URL` | `https://your-project.supabase.co` *(placeholder)* | `https://<project-ref>.supabase.co` | Required when `STORAGE_BACKEND=supabase` |
| `SUPABASE_SERVICE_ROLE_KEY` | `your-supabase-service-role-key` *(placeholder)* | Modern `sb_secret_...` key or legacy `service_role` JWT (`SUPABASE_SECRET_KEY` alias accepted) | Backend-only secret; bucket must remain **private** |
| `SUPABASE_STORAGE_BUCKET` | `incident-attachments` | `incident-attachments` | Private bucket holding `incidents/<institution_id>/<uuid>.<ext>` |
| `UPLOAD_DIR` | *(empty -> `backend/uploads`)* | *(optional volume path)* | Used when `STORAGE_BACKEND=local` |

### Transactional Email (Console Dev vs Brevo HTTPS API)
| Variable | Local Development | Production (Render + Brevo) | Notes |
| :--- | :--- | :--- | :--- |
| `EMAIL_BACKEND` | `console` | `brevo` | `console` is auto-disabled (`noop`) if `ENV=production` |
| `BREVO_API_KEY` | `your-brevo-api-key` *(placeholder)* | Real Brevo v3 API key | Delivered over HTTPS port 443; never sent to frontend or logged |
| `BREVO_SENDER_EMAIL` | `noreply@your-verified-domain.example` | Verified sender email in Brevo | Required when `EMAIL_BACKEND=brevo` |
| `BREVO_SENDER_NAME` | `CampusGuard` | `CampusGuard` | Display sender name |
| `BREVO_API_URL` | `https://api.brevo.com/v3/smtp/email` | `https://api.brevo.com/v3/smtp/email` | Brevo transactional endpoint |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_STARTTLS` | Optional | Not recommended on Render Free | Outbound SMTP ports are often blocked on free PaaS instances |

### Machine Learning, Render Memory & Gemini AI
| Variable | Local Development | Production (Render) | Notes |
| :--- | :--- | :--- | :--- |
| `ML_MODELS_DIR` | *(empty -> `app/ml/models`)* | Optional path override | Missing models trigger honest `rules-only` degraded mode |
| `ML_URL_MODEL_URL`, `ML_URL_MODEL_SHA256` | *(empty locally)* | HTTPS URL + exact 64-char SHA-256 | Verified by `scripts.provision_ml_models` before loading |
| `ML_MESSAGE_MODEL_URL`, `ML_MESSAGE_MODEL_SHA256` | *(empty locally)* | HTTPS URL + exact 64-char SHA-256 | Verified by `scripts.provision_ml_models` before loading |
| `ML_METRICS_URL` | *(empty locally)* | Optional HTTPS URL | Optional synced `metrics.json` |
| `OMP_NUM_THREADS`, `OPENBLAS_NUM_THREADS` | Optional | `1` | Keeps thread pools compact within Render Free 512 MB RAM |
| `GEMINI_API_KEY` | `your-gemini-api-key` *(placeholder)* | Optional Gemini API key | Falls back cleanly to deterministic plain-language templates |
| `GEMINI_MODEL` | `gemini-2.5-flash` | `gemini-2.5-flash` | Gemini model ID when `GEMINI_API_KEY` is configured |

---

## 2. Frontend Environment Variables (`frontend/.env.local` / Vercel Hobby)

| Variable | Local Development | Production (Vercel Hobby) | Notes |
| :--- | :--- | :--- | :--- |
| `BACKEND_INTERNAL_URL` | `http://127.0.0.1:8000` | `https://<service>.onrender.com` | Resolved dynamically at runtime by [src/proxy.ts](file:///c:/Users/mdars/OneDrive/Desktop/Forge%20Hacktathon%202/Forge_Hackathon/frontend/src/proxy.ts) (`Never exposed to browser`) |
| `ALLOWED_DEV_ORIGINS` | *(empty, or tunnel host)* | *(unneeded on Vercel)* | Used only by `next dev` when accessed through tunnels |
| `NEXT_PUBLIC_API_URL` | **Leave unset** | **Leave unset** | Keeping unset routes all API/cookie requests through same-origin `/api/*` |

---

## 3. Exact Local Startup Commands (Windows PowerShell)

```powershell
# Terminal 1 — Backend
cd backend
.\venv\Scripts\Activate.ps1
Copy-Item .env.example .env   # First time only, then set local dev password & secret
alembic upgrade head
.\venv\Scripts\python.exe -m scripts.seed_dev
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1

# Terminal 2 — Frontend
cd frontend
Copy-Item .env.example .env.local   # First time only
npm run build
npm run start
```
*(Or `npm run dev` during active UI editing.)*
