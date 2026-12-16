# CampusGuard — Judge & Free Deployment Readiness Guide

> **Platform:** AI-Powered Intelligent Cybersecurity Platform for Educational Institutions (`CampusGuard`)  
> **Confirmed Budget & Milestones:** **INR 0** total hosting budget | Feature target **28 December 2026** | Hackathon deadline **31 December 2026**  
> **Target Stack:** GitHub · Vercel Hobby (Next.js) · Render Free Web Service (FastAPI) · Supabase PostgreSQL · Supabase Private Storage · Brevo Transactional Email HTTPS API · Scikit-learn + Gemini fallback

---

## 1. Current Verified Working Features (`P0`–`P2` + `M3`)

- **Public Institutional Landing & Navigation (`/`):** Light-blue institutional design (`src/app/globals.css`), keyboard-accessible tabs/accordion/drawer, reduced-motion support, zero developer health pills leaked on the public hero, and runtime same-origin `/api/:path*` proxying via [src/proxy.ts](file:///c:/Users/mdars/OneDrive/Desktop/Forge%20Hacktathon%202/Forge_Hackathon/frontend/src/proxy.ts).
- **Role-Gated Registration & Email Verification (`/register`, `/verify-email`):**
  - **Student**, **Faculty**, and invitation-only **Administrator** cards reading live active institutions (`GET /api/institutions`) and scoped departments (`GET /api/institutions/{id}/departments`), clearing departments cleanly on institution switch, displaying visible password rules (`>= 10` characters, at least 1 letter and 1 number), enforcing institutional `email_domain` + single-use `AdminInvitation` codes, and providing inline verification resend (including on expired links).
- **Session Reliability, Cold-Start Recovery & RBAC (`/login`, `/app/*`):**
  - In-memory short-lived HS256 JWT access token + rotating opaque `httpOnly` `SameSite=Lax` refresh cookie (`/api/auth`, `COOKIE_SECURE=true` on HTTPS), token replay detection, brute-force lockout (`5` failures / `15` min -> `429`), real client IP resolution behind trusted reverse-proxy headers, epoch-protected session restore, separate `SUPER_ADMIN_NAV` vs `ADMIN_NAV`, and `404` cross-institution isolation.
  - **Render Free Cold-Start Handling:** Frontend `/app` session bootstrap, `/login`, `/register`, and `/verify-email` distinguish `401` session expiration from `502`/`503`/`504`/network wake-up states, show a calm startup notice with bounded exponential backoff (`GET /api/ready`, max 5 attempts) plus a manual **Retry connection** button, sanitize HTML gateway pages, emit zero idle keep-alive traffic, and never auto-repeat `POST` mutations so duplicate records cannot occur.
- **Email & Private File Storage Portability:**
  - **Email (`EMAIL_BACKEND`):** Supports local `console` (automatically disabled when `ENV=production`), `brevo` (**Brevo HTTPS Transactional Email API** over port 443), `smtp`, and `noop`, executing delivery without logging API keys, tokens, or verification links.
  - **Attachments (`STORAGE_BACKEND`):** Supports `local` (`UPLOAD_DIR`) and `supabase` (**Supabase Private Storage**, zero public URLs), enforcing FastAPI RBAC + `institution_id` scoping (`404` across institutions) on every upload and download.
- **Incident Workflows & AI/ML (`M2`, `M3`, `M6` baseline):**
  - Magic-byte validated image uploads (`PNG`/`JPEG`/`WEBP <= 5 MB`, max 3 files), atomic `INC-YYYY-NNNN` counters, strict admin lifecycle workflow, notifications, Recharts metrics, CSV-injection-hardened audit export, login anomaly detection (`/app/security`), Gemini/template explanations, and honest ML `degraded_mode` reporting when `.joblib` artifacts are missing.

---

## 2. Remaining Scope, Constraints & Blockers

1. **Planned Modules (`M4`–`M5`, `M7`–`M9`):** `/app/threat-graph`, `/app/ai-analyst`, `/app/approvals`, `/app/simulator`, `/app/leak-scanner`, `/app/network`, `/app/predictions`, and `/app/awareness` remain intentional UI placeholders for Phases 2+ (feature completion target **28 December 2026**).
2. **External PostgreSQL & Private Bucket Provisioning:** PostgreSQL URL normalization (`sslmode=require`, `prepare_threshold=None`), conservative connection pooling, DDL compilation, and Supabase Storage HTTPS client logic are tested offline; final `alembic upgrade head`, live `Supabase` connection, `Brevo` live email delivery, and `Render` + `Vercel` end-to-end checks require creating the free accounts and configuring environment variables manually.
3. **Render Free Operational Bounds (`512 MB` RAM / 15-min Sleep):**
   - Run strictly single worker (`--workers 1`) with `OMP_NUM_THREADS=1` and `OPENBLAS_NUM_THREADS=1` so ML runtime stays ~`217–227 MB` (within `512 MB` RAM).
   - Trained `*.joblib` files are excluded from Git (`.gitignore`). Without running `scripts/provision_ml_models.py` (with SHA-256 verification) or training at build time, the backend boots in honest deterministic `rules-only` fallback mode (`degraded_mode=true`) rather than faking ML scores.
4. **In-Memory Rate Limiting:** `backend/app/core/rate_limit.py` is process-local (sufficient for single-worker `--workers 1` free demo hosting; horizontal multi-worker scaling later requires Redis).
5. **Browser Visual Inspection:** Chrome remote debugging (`DevToolsActivePort`) was inactive in this environment; verify desktop (`1440px`), tablet (`1024px`), and mobile (`390px`) layouts manually in Chrome after starting locally.

---

## 3. Measured ML Artifact Sizes & Runtime Memory Footprint

Measured directly on Windows inside `backend/venv`:

- **`url_model.joblib`** (gitignored): `23,620,126` bytes (`22.53 MiB`)  
  `sha256`: `375b7b5af26c055cbbed5ecfa95b3fdf035bff6d14dce7072a534b559015461a`
- **`message_model.joblib`** (gitignored): `1,179,568` bytes (`1.12 MiB`)  
  `sha256`: `e9f53090eaaee155952ca032d458774a7c43bee11a6179817b72a25ec271478f`
- **`metrics.json`** (tracked in Git): `4,050` bytes  
  `sha256`: `9062cd74f801dd64de862fad0a3ff886a99b5c770d38a34504ce9dbd22bd7c3a`
- **Process Working Set (RAM) Measurements:**
  - Base Python interpreter: `14.66 MB`
  - Eager `import app.main` *(before optimization)*: `180.66 MB` working set in `4.94s`
  - Lazy `import app.main` *(after moving `joblib`/`numpy`/`IsolationForest` imports off startup)*: **`93.77 MB`** working set in `3.43s`
  - After loading both `.joblib` models once (`@lru_cache`) + first scan inference: **`217.09 MB`** working set (**`226.98 MB`** peak)

---

## 4. Exact Free-Stack Documentation Map

- Full step-by-step free deployment walkthrough (GitHub, Supabase DB + Private Storage, Brevo HTTPS, Render Free, Vercel Hobby): [docs/FREE_DEPLOYMENT.md](file:///c:/Users/mdars/OneDrive/Desktop/Forge%20Hacktathon%202/Forge_Hackathon/docs/FREE_DEPLOYMENT.md)
- Complete environment variable reference (without secret values): [docs/ENVIRONMENT_SETUP.md](file:///c:/Users/mdars/OneDrive/Desktop/Forge%20Hacktathon%202/Forge_Hackathon/docs/ENVIRONMENT_SETUP.md)
- Project architecture, rule weights, and module plan: [docs/PROJECT_CONTEXT.md](file:///c:/Users/mdars/OneDrive/Desktop/Forge%20Hacktathon%202/Forge_Hackathon/docs/PROJECT_CONTEXT.md)
