# AI-Powered Intelligent Cybersecurity Platform for Educational Institutions

Status: P2 & M3 AI Threat Detection complete — Live threat scanner, incident AI triage/explanations, and login anomaly detection wired end-to-end (M4 Threat Graph & M5 AI Analyst next)

A multi-institution cybersecurity web platform where students and faculty report threats, AI analyzes and links related incidents, and administrators investigate and approve response actions with full audit logging.

### Implemented Routes & Modules
- `/` — Security-operations landing page (hero, 5-step loop, 8-module feature grid, live `/api/health` badge)
- `/login` — Backend-verified login issuing in-memory JWT access token + `httpOnly` rotating refresh cookie, with friendly handling for unverified email (plus resend button), pending approval, suspended, and rate-limited states
- `/register` — Role-card onboarding (`Student`, `Faculty`, `Administrator`) loading real active institutions and departments from `/api/institutions`, enforcing domain + password policies, and validating admin invitations
- `/verify-email` — Consumes `?token=...` against `POST /api/auth/verify-email` and transitions status (`active` for students, `pending_approval` for faculty/admins)
- `/app` — Protected portal wrapped in `/app` auth guard and backend-verified role sidebar (`student`, `faculty`, `admin`, `super_admin`)
- `/app/users` — Role-guarded Admin / Super Admin governance workspace: pending approvals (`approve`/`reject`), institution-scoped user directory (`suspend`/`reactivate`), one-time admin invitations (code shown once with copy button + revoke), and super-admin institution/department onboarding
- `/app/profile` — User account summary, password update (`POST /api/auth/change-password`), and personal login history (`GET /api/auth/login-history`)
- `/app/report` — Multipart incident reporting (`POST /api/incidents`) with safe client previews (PNG/JPEG/WEBP up to 5 MB, max 3 files), Scan page query-param pre-fill, real `INC-YYYY-NNNN` references, and optional priority triage notice
- `/app/reports` & `/app/reports/[id]` — Paginated reporter history, status stepper, filtered public timeline, non-clickable plain-text URL display with copy button, authenticated attachment previews/downloads, priority notice banner (no AI scores or signals), and follow-up notes
- `/app/scan` — Live threat scanner (`POST /api/scan`, `20/hour/user` rate limit) with 10,000-char message & optional URL validation, risk score + colored progress bar, classification pill (`Safe`, `Suspicious`, `Likely phishing`), signals, recommendations, Gemini/template explanation, **Report this as an incident** pre-fill link, and paginated personal scan history (`GET /api/scan/history`)
- `/app/alerts` — Real notification feed with unread highlighting, individual/bulk mark-as-read, and live 30-second topbar bell polling
- `/app` — Role-aware portal overview: reporter stats & faculty department aggregate summary for students/faculty; Recharts incident timeseries, department risk breakdown, announcement broadcaster, and recent activity feed for admins
- `/app/incidents` & `/app/incidents/[id]` — Admin triage queue (filterable by status, severity, type, assignee, department, search, severity & AI score sorting, AI score & classification columns) and detail workspace (valid status transitions, assignment, severity override with reason, AI analysis card with signals table, summary auto-retry & **Re-run analysis**, internal vs. reporter-visible notes, resolution workflow, and full timeline)
- `/app/security` — Admin Security Signals view: 30-day login anomaly summary stats, filterable login anomaly table, **Run scan** batch trigger (rule detectors + Isolation Forest), interactive detail review/dismiss panel, and ML model metrics/confusion matrix/feature-set transparency panel (`/api/scan/model-info`)
- `/app/audit-logs` — Institution-scoped (or global for `super_admin`) read-only audit trail with multi-field filtering and formula-injection-hardened CSV export
- `/app/awareness`, `/app/threat-graph`, `/app/ai-analyst`, `/app/approvals`, `/app/simulator`, `/app/leak-scanner`, `/app/network`, `/app/predictions` — Planned module placeholders reserved for later milestones (M4–M9)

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
python -m scripts.seed_demo_incidents
python -m scripts.seed_demo_logins
python -m app.ml.train
uvicorn app.main:app --reload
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

- **App URL:** `http://localhost:3000` (use `http://localhost:3000` so CORS and `httpOnly` cookies match `http://localhost:8000`).
- **Build & lint verification:**

```powershell
cd frontend
npm run lint
npm run build
```

## Documentation

- [Project Context & Phase Plan](docs/PROJECT_CONTEXT.md)
- [Agent & Engineering Rules](AGENTS.md)
