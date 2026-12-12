# AI-Powered Intelligent Cybersecurity Platform for Educational Institutions

Status: P1 complete — Full-stack authentication, RBAC, and admin approvals wired (P2 incident APIs next)

A multi-institution cybersecurity web platform where students and faculty report threats, AI analyzes and links related incidents, and administrators investigate and approve response actions with full audit logging.

### Implemented Routes & Modules
- `/` — Security-operations landing page (hero, 5-step loop, 8-module feature grid, live `/api/health` badge)
- `/login` — Backend-verified login issuing in-memory JWT access token + `httpOnly` rotating refresh cookie, with friendly handling for unverified email (plus resend button), pending approval, suspended, and rate-limited states
- `/register` — Role-card onboarding (`Student`, `Faculty`, `Administrator`) loading real active institutions and departments from `/api/institutions`, enforcing domain + password policies, and validating admin invitations
- `/verify-email` — Consumes `?token=...` against `POST /api/auth/verify-email` and transitions status (`active` for students, `pending_approval` for faculty/admins)
- `/app` — Protected portal wrapped in `/app` auth guard and backend-verified role sidebar (`student`, `faculty`, `admin`, `super_admin`)
- `/app/users` — Role-guarded Admin / Super Admin governance workspace: pending approvals (`approve`/`reject`), institution-scoped user directory (`suspend`/`reactivate`), one-time admin invitations (code shown once with copy button + revoke), and super-admin institution/department onboarding
- `/app/profile` — User account summary, password update (`POST /api/auth/change-password`), and personal login history (`GET /api/auth/login-history`)
- `/app/report`, `/app/scan`, `/app/reports`, `/app/reports/[id]`, `/app/incidents`, `/app/incidents/[id]`, and module previews (`/app/alerts`, `/app/awareness`, `/app/threat-graph`, `/app/ai-analyst`, `/app/approvals`, `/app/simulator`, `/app/leak-scanner`, `/app/network`, `/app/predictions`, `/app/audit-logs`) — Prototype incident/analyst UI views guarded by role (backend wiring starts in P2)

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
# Edit backend/.env to set strong SECRET_KEY and SEED_DEFAULT_PASSWORD values
alembic upgrade head
python -m scripts.seed_dev
uvicorn app.main:app --reload
```

- **Health endpoint:** `http://localhost:8000/api/health`
- **API Swagger docs:** `http://localhost:8000/docs`
- **Where to find verification links & seed invitation code:**
  - When `EMAIL_BACKEND=console` (default in `.env.example`), registering an account or clicking **Resend verification email** prints a `--- [DEV EMAIL] Account Verification ---` block containing `Verification Link: http://localhost:3000/verify-email?token=...` directly in the **backend terminal (`uvicorn`) output**.
  - Running `python -m scripts.seed_dev` creates `Demo Institute of Technology` (`DIT`, `demo-it.edu`) and `Sample University` (`SU`, `sample-uni.edu`), baseline users (`superadmin@cyberplatform.local`, `admin@demo-it.edu`, `faculty@demo-it.edu`, `student@demo-it.edu` using `SEED_DEFAULT_PASSWORD`), and prints a one-time unused admin invitation code once to the console on first seed.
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
