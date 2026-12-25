# AI-Powered Intelligent Cybersecurity Platform for Educational Institutions

Status: P5 + M9 Complete (M1–M10) — Authentication, incident reporting, ML threat detection, interactive Threat Correlation Graph (M4), AI Security Analyst & Human-in-the-Loop Approval Workflow (M5), Advanced Security Analytics & PDF/CSV Reports (M6), Security Monitoring Simulator (M7), Campus Digital Twin & Security Resilience Simulator (M8), Predictive Security Intelligence & Cybersecurity Awareness Centre (M9), and DPDP privacy readiness controls (M10) wired end-to-end.

A multi-institution cybersecurity web platform where students and faculty report threats, AI analyzes and links related incidents, and administrators investigate and approve response actions with full audit logging.

### Implemented Routes & Modules
- `/` — Security-operations landing page with primary **Explore Live Demo** (`/demo`) CTA alongside **Sign in** and **Create account**
- `/demo` — Interactive Judge Demo role selection (**Explore as Student**, **Explore as Faculty**, **Explore as Administrator**; isolated per-session synthetic `CampusGuard Demo University` workspaces with optional 10-step guided tour; disabled cleanly when `DEMO_MODE_ENABLED=false`)
- `/login` — Backend-verified login issuing in-memory JWT access token + `httpOnly` rotating refresh cookie, password visibility toggle, `/forgot-password` recovery link, and friendly handling for unverified email (plus resend button), pending approval, suspended, and rate-limited states
- `/register` — Dual-mode registration: **Institutional Account** (`Student`, `Faculty`, invited `Administrator` loading active standard institutions from `/api/institutions`) and **Personal Email — Explore CampusGuard** (`EVALUATION_SIGNUP_ENABLED`-gated student onboarding into `CampusGuard Evaluation University` with Gmail/Outlook), plus link to `/demo`
- `/verify-email` — Explicit button confirmation step (`Confirm email verification`) protecting single-use tokens from email preview scanners, transitioning verified students/evaluation accounts to `active` (`pending_approval` for faculty/admins), plus rate-limited resend with cooldown
- `/forgot-password` & `/reset-password` — Non-enumerating password reset request and single-use hashed token reset flow that revokes all active refresh sessions upon completion
- `/app` — Protected portal wrapped in `/app` auth guard and backend-verified role sidebar (`student`, `faculty`, `admin`, `super_admin`)
- `/app/users` — Role-guarded Admin / Super Admin governance workspace: pending approvals (`approve`/`reject`), institution-scoped user directory (`suspend`/`reactivate`), one-time admin invitations (code shown once with copy button + revoke), and super-admin institution/department onboarding
- `/app/profile` — User account summary, password update (`POST /api/auth/change-password`), and personal login history (`GET /api/auth/login-history`)
- `/app/report` — Multipart incident reporting (`POST /api/incidents`) with safe client previews (PNG/JPEG/WEBP up to 5 MB, max 3 files), Scan page query-param pre-fill, real `INC-YYYY-NNNN` references, and optional priority triage notice
- `/app/reports` & `/app/reports/[id]` — Paginated reporter history, status stepper, filtered public timeline, non-clickable plain-text URL display with copy button, authenticated attachment previews/downloads, priority notice banner (no AI scores or signals), and follow-up notes
- `/app/scan` — Live threat scanner (`POST /api/scan`, `20/hour/user` rate limit) with 10,000-char message & optional URL validation, risk score + colored progress bar, classification pill (`Safe`, `Suspicious`, `Likely phishing`), signals, recommendations, Gemini/template explanation, **Report this as an incident** pre-fill link, and paginated personal scan history (`GET /api/scan/history`)
- `/app/alerts` — Real notification feed with unread highlighting, individual/bulk mark-as-read, and live 30-second topbar bell polling
- `/app` — Role-aware portal overview: reporter stats & faculty department aggregate summary for students/faculty; Recharts incident timeseries, 30-day executive summary snapshot, department risk breakdown, announcement broadcaster, and recent activity feed for admins
- `/app/analytics` & `/app/analytics/reports` — Administrator-only **Security Analytics & Reporting System** (Module M6): synchronized global filters (`Today`, `7d`, `30d`, `90d`, `Custom`), `Asia/Kolkata` timezone reporting, period-vs-stock KPI comparisons, interactive multi-series incident trends, heuristic department Security Attention Score with **"Why this score?"** drawer, 7x24 submission-time heatmap, event-based triage/resolution latencies, M4 campaign & M5 approval funnels, deterministic executive summary, plus multi-page PDF and formula-safe anonymized CSV exports (`docs/SECURITY_ANALYTICS.md`, `docs/REPORT_EXPORTS.md`)
- `/app/incidents` & `/app/incidents/[id]` — Admin triage queue (filterable by status, severity, type, assignee, department, search, severity & AI score sorting, AI score & classification columns) and detail workspace (valid status transitions, assignment, severity override with reason, AI analysis card with signals table, summary auto-retry & **Re-run analysis**, internal vs. reporter-visible notes, resolution workflow, and full timeline)
- `/app/security` — Admin Security Signals view: 30-day login anomaly summary stats, filterable login anomaly table, **Run scan** batch trigger (rule detectors + Isolation Forest), interactive detail review/dismiss panel, and ML model metrics/confusion matrix/feature-set transparency panel (`/api/scan/model-info`)
- `/app/threat-graph` — Administrator-only Interactive Threat Correlation Graph (`react-force-graph-2d` + accessible list view): offline deterministic correlation linking shared URLs, normalized hostnames, TF-IDF message patterns, departments, and advisory potential campaigns within each institution, with direct **Analyze campaign** handoff to M5 (`docs/THREAT_GRAPH.md`)
- `/app/ai-analyst` — Administrator-only **AI Security Analyst** (Module M5): synthesizes versioned investigation briefs (`INV-YYYY-NNNN`) from incidents, M4 campaigns, or custom incident sets using deterministic `Local evidence analysis` or privacy-redacted Gemini fallback, separating observed facts, ML classifications, inferred relationships, impact, false positives, and uncertainty (`docs/AI_SECURITY_ANALYST.md`)
- `/app/approvals` — Administrator-only **Human Approval Queue** (Module M5): tabbed review queue (`Pending`, `Approved`, `Rejected`, `Revision requested`, `All decisions`) enforcing explicit modal confirmation, mandatory rejection/revision rationale, stale-evidence blocks, optimistic concurrency, and immutable audit logging without automatic enforcement (`docs/APPROVAL_WORKFLOW.md`)
- `/app/audit-logs` — Institution-scoped (or global for `super_admin`) read-only audit trail with multi-field filtering (including M5 `investigation` & `response_recommendation` entities) and formula-injection-hardened CSV export
- `/privacy` & `/grievance` — Public DPDP readiness privacy notice, retention schedule, under-18 protection disclosures, optional analytics preference controls, and Data Principal Grievance Officer desk (`docs/PRIVACY_AND_DPDP.md`)
- `/app/security-monitoring` — Administrator-only **Security Monitoring Simulator** (Module M7, labeled **Simulated Campus Telemetry**): predefined anomaly scenarios (`Normal`, `After-hours surge`, `Authentication failure burst`, `Aggregate traffic spike`), fictional `@demo-campus.example.test` **Account Exposure Simulator**, transparent statistical `z`-score network/velocity baselines (`ml_claim=False`), filterable chronological event timeline with review/dismiss state, demo-only escalation into M2/M4/M5/M6 incidents, and permanent redirects from `/app/leak-scanner` and `/app/network` (`docs/SECURITY_MONITORING.md`)
- `/app/digital-twin` — Administrator-only **Campus Digital Twin & Security Resilience Simulator** (Module M8, labeled **Campus Digital Twin — Simulated Environment**, with `/app/simulator` redirecting permanently): interactive 9-facility isometric SVG campus illustration, accessible list view, 6 deterministic resilience scenarios (`Campus Phishing Wave Awareness`, `Student Portal Unavailability`, `Unusual Sign-in Activity`, `Examination System Disruption`, `Department Communication Interruption`, `Normal Campus Baseline`), playback scrubber & speed controls, auto-paused human response decision checkpoints with cost/trade-off cards, transparent before-vs-after Recharts recovery comparison, Guided Simulation mode (~2 min), M7 scenario deep-linking, and isolated demo cross-links (`docs/DIGITAL_TWIN.md`)
- `/app/predictions` & `/app/awareness` — Module M9 **Predictive Security Intelligence** & **Cybersecurity Awareness Centre** (`docs/PREDICTIONS_AND_AWARENESS.md`): administrator statistical incident-volume forecasting (`seasonal_naive_7d` baseline vs. moving average, SES & damped OLS backtesting, sufficiency thresholds, illustrative residual dispersion band, and faculty-scoped department insights) plus an interactive 8-module / 48-question cybersecurity learning hub with server-side quiz grading, instant explanations, 4 milestones, DPDP consent-aware recommendations, and `<5`-suppressed administrator awareness analytics

## Core Loop

`Report -> AI analysis -> Link related incidents -> AI-suggested response -> Admin approval -> Audit log`

## Repository Structure

```text
.
├── frontend/               # Next.js (App Router) + TypeScript + Tailwind + shadcn/ui
├── backend/                # FastAPI + SQLAlchemy + Alembic + Pydantic
├── data/                   # Synthetic and authorized datasets
├── docs/
│   └── PROJECT_CONTEXT.md  # Project architecture, modules M1–M9, and phase plan P0–P6
├── AGENTS.md               # Mandatory engineering and security rules
└── README.md               # Project overview and setup commands
```

## Complete Local Run Flow

### 1. Configure, Migrate, Seed, and Run Backend (`backend/`)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit backend/.env to set strong SECRET_KEY, SEED_DEFAULT_PASSWORD,
# and optionally GEMINI_API_KEY (leave placeholder to use deterministic template explanations)
alembic upgrade head
python -m scripts.seed_dev
python -m scripts.seed_evaluation
python -m scripts.seed_demo_incidents
python -m scripts.seed_demo_logins
python -m app.ml.train
uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1
```

- **Health endpoint:** `http://localhost:8000/api/health`
- **API Swagger docs:** `http://localhost:8000/docs`
- **Dataset Preparation & Model Training (`backend/`):**
  - If external datasets are placed under `data/downloads/` (see `data/README.md`), normalize and prepare `data/raw/urls.csv` and `data/raw/messages.csv`:
    ```powershell
    cd backend
    .\venv\Scripts\python.exe -m scripts.prepare_datasets
    ```
  - Train the URL Random Forest (`FEATURE_SET_E`) and SMS/message TF-IDF + Logistic Regression models (`app/ml/models/*.joblib` + `metrics.json`; automatically falls back to a small synthetic training set with a visible warning if `data/raw/` is missing):
    ```powershell
    cd backend
    .\venv\Scripts\python.exe -m app.ml.train
    ```
  - *(Optional)* Re-run the URL Set A–E feature ablation study: `python -m scripts.ablate_urls`.
- **Optional `GEMINI_API_KEY`:** Set `GEMINI_API_KEY` (and optional `GEMINI_MODEL=gemini-2.5-flash`) in `backend/.env` to generate 2–4 sentence natural-language explanations via Gemini REST API (`x-goog-api-key` header, prompt-injection delimiter isolation, `8s` timeout + 1 retry). Leaving `GEMINI_API_KEY=your-gemini-api-key` or blank falls back safely to deterministic plain-language templates without breaking scans or incidents.
- **Demo Seeding & Accounts:**
  - `python -m scripts.seed_dev` creates `Demo Institute of Technology` (`DIT`, `demo-it.edu`) and `Sample University` (`SU`, `sample-uni.edu`), baseline users (`superadmin@cyberplatform.local`, `admin@demo-it.edu`, `faculty@demo-it.edu`, `student@demo-it.edu` using `SEED_DEFAULT_PASSWORD`), and prints a one-time unused admin invitation code once to the console on first seed.
  - `python -m scripts.seed_demo_incidents` adds ~60 idempotent **synthetic** demo incidents across 90 days (plus extra synthetic reporter/admin accounts for `demo-it.edu`).
  - `python -m scripts.seed_demo_logins` idempotently seeds 60 days of **synthetic** baseline login telemetry for DIT users (`198.51.100.x`) plus a brute-force burst, password spray (`203.0.113.45`), and odd-hour login (`192.0.2.88`). Never runs when `ENV=production`.
- **End-to-End Verification Flow:**
  1. Sign in as `student@demo-it.edu` -> open **Scan link or message** (`/app/scan`), scan suspicious text + an `example.test` URL vs. a harmless campus notice, inspect signals/recommendations/history, and click **Report this as an incident** to pre-fill `/app/report` and submit.
  2. Sign in as `admin@demo-it.edu` -> inspect **Incidents** (`/app/incidents`) AI score & classification columns, open the submitted incident detail (`/app/incidents/[id]`) to verify the AI panel and click **Re-run analysis**, then open **Security signals** (`/app/security`) and click **Run scan** to populate and review the synthetic login anomaly findings plus inspect ML **Model information**.
- **Where to find verification links & seed invitation code:**
  - When `EMAIL_BACKEND=console` (default in `.env.example`), registering an account or clicking **Resend verification email** prints a `--- [DEV EMAIL] Account Verification ---` block containing `Verification Link: http://localhost:3000/verify-email?token=...` directly in the **backend terminal (`uvicorn`) output**.
- **Run backend tests:**

```powershell
cd backend
.\venv\Scripts\Activate.ps1
pytest
```

### 2. Run Frontend (`frontend/`)

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

- **App URL:** `http://localhost:3000` (all browser requests target same-origin `/api/*` and are proxied to `BACKEND_INTERNAL_URL`, so port `8000` never needs public exposure; set `NEXT_PUBLIC_API_URL` only if you want a custom override).
- **Build & lint verification:**

```powershell
cd frontend
npm run lint
npm run build
```

## Sharing via Public Tunnel (Cloudflare / ngrok) & SMTP

### 1. Architecture (Single Public URL, Loopback Backend)
The browser always sends `/api/*` requests (including JSON calls, cookies, multipart uploads, and binary downloads) to the Next.js server, which rewrites `/api/:path*` to `BACKEND_INTERNAL_URL` (`http://127.0.0.1:8000`). **Do not expose port `8000` directly.**

1. **Start the backend bound only to `127.0.0.1` with trusted proxy headers:**
   ```powershell
   cd backend
   .\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1
   ```
   Using `--proxy-headers --forwarded-allow-ips 127.0.0.1` lets `login_history`, rate limiters, and lockouts record each teammate's real client IP from `X-Forwarded-For` (never locking out everyone together as `127.0.0.1`) while rejecting spoofed headers from untrusted peers.

2. **Start a public HTTPS tunnel targeting port `3000` only:**
   - **Cloudflare quick tunnel (recommended):**
     ```powershell
     cloudflared tunnel --url http://localhost:3000
     ```
   - **Alternative (`ngrok`):**
     ```powershell
     ngrok http 3000
     ```
   Copy the generated HTTPS URL, e.g. `https://campus-security-demo.trycloudflare.com` (hostname `campus-security-demo.trycloudflare.com`).

3. **Set tunnel environment values and restart servers:**
   - In `backend/.env`:
     ```env
     FRONTEND_BASE_URL=https://campus-security-demo.trycloudflare.com
     CORS_ORIGINS=https://campus-security-demo.trycloudflare.com
     COOKIE_SECURE=true
     SHARE_MODE=true
     ENABLE_TEST_ROUTES=false
     SEED_DEFAULT_PASSWORD=<non-placeholder-password>
     ```
     *Note:* `SHARE_MODE=true` disables `/docs`, `/redoc`, and `/openapi.json` and emits a startup warning if `SEED_DEFAULT_PASSWORD` is left as the placeholder.
   - In `frontend/.env.local`:
     ```env
     BACKEND_INTERNAL_URL=http://127.0.0.1:8000
     ALLOWED_DEV_ORIGINS=campus-security-demo.trycloudflare.com
     # Leave NEXT_PUBLIC_API_URL unset so requests stay same-origin (/api/*)
     ```
   - Start frontend (`npm run start` after `npm run build`, or `npm run dev`).

### 2. Optional Real SMTP Email (`EMAIL_BACKEND=smtp`)
Verification and account approval emails run in FastAPI `BackgroundTasks` so slow SMTP connections never block HTTP responses, and passwords/tokens are never logged.

Configure `backend/.env` with `EMAIL_BACKEND=smtp`:
- **Gmail App Password:** create a Google Account App Password (requires 2-Step Verification), then set:
  ```env
  EMAIL_BACKEND=smtp
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=587
  SMTP_USER=your-address@gmail.com
  SMTP_PASSWORD=<16-char-app-password>
  SMTP_FROM=your-address@gmail.com
  SMTP_STARTTLS=true
  ```
- **Brevo:** set `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_STARTTLS=true`, your Brevo SMTP login/key, and verified `SMTP_FROM`.
- **Resend:** set `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_USER=resend`, `SMTP_PASSWORD=<resend-api-key>`, `SMTP_STARTTLS=true`, and your verified `SMTP_FROM` domain.

### Teammate Guide
1. Open the shared HTTPS tunnel URL in your browser (port `8000` is never needed).
2. Click **Create account** (`/register`) and pick **Student** or **Faculty**.
3. Select an active institution from the dropdown (for example **Demo Institute of Technology** `DIT`) and enter an email whose domain matches (`@demo-it.edu` or `@sample-uni.edu`).
4. Check your inbox (if SMTP is enabled) or ask the host for the verification link printed in the backend terminal (`EMAIL_BACKEND=console`), and open it to verify your email.
   - **Students** become `active` immediately after verification.
   - **Faculty** move to `pending_approval` and await an institution admin's approval on `/app/users`.
5. Sign in on `/login` using your verified email and password.

## Documentation

- [Predictive Security Intelligence & Cybersecurity Awareness Centre (Module M9)](docs/PREDICTIONS_AND_AWARENESS.md)
- [Campus Digital Twin & Resilience Simulator (Module M8)](docs/DIGITAL_TWIN.md)
- [Security Monitoring Simulator (Module M7)](docs/SECURITY_MONITORING.md)
- [Security Analytics Architecture (Module M6)](docs/SECURITY_ANALYTICS.md)
- [PDF & CSV Report Exports (Module M6)](docs/REPORT_EXPORTS.md)
- [AI Security Analyst (Module M5)](docs/AI_SECURITY_ANALYST.md)
- [Human Approval Workflow (Module M5)](docs/APPROVAL_WORKFLOW.md)
- [Interactive Threat Correlation Graph (Module M4)](docs/THREAT_GRAPH.md)
- [Privacy & DPDP Readiness Controls](docs/PRIVACY_AND_DPDP.md)
- [Supabase PostgreSQL & Private Storage Integration](docs/SUPABASE_SETUP.md)
- [Evaluation Signup & Account Separation Guide](docs/EVALUATION_SIGNUP.md)
- [Brevo Transactional Email Setup](docs/BREVO_SETUP.md)
- [Interactive Judge Demo Guide](docs/JUDGE_DEMO.md)
- [Free Hosting Deployment Plan](docs/FREE_DEPLOYMENT.md)
- [Project Context & Phase Plan](docs/PROJECT_CONTEXT.md)
- [Agent & Engineering Rules](AGENTS.md)
