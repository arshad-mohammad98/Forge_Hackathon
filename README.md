# AI-Powered Intelligent Cybersecurity Platform for Educational Institutions

Status: P0 complete — UI prototype ready (P1 next)

A multi-institution cybersecurity web platform where students and faculty report threats, AI analyzes and links related incidents, and administrators investigate and approve response actions with full audit logging.

### Implemented Prototype Routes
- `/` — Security-operations landing page (hero, 5-step loop, 8-module feature grid, live `/api/health` badge)
- `/login` — Client-validated login prototype
- `/register` — Role-card onboarding prototype (`Student`, `Faculty`, `Administrator`) with mock institution directory
- `/app` — Logged-in portal prototype with collapsible sidebar, topbar `Prototype role` switcher (`student`, `faculty`, `admin`), mock notifications, and role-based dashboards (including Recharts admin analytics)
- `/app/report`, `/app/scan`, `/app/reports`, `/app/reports/[id]` — Student/Faculty incident submission, mock scanner, and read-only report views
- `/app/incidents`, `/app/incidents/[id]` — Admin filterable incident queue and interactive investigation detail workspace
- `/app/alerts`, `/app/awareness`, `/app/threat-graph`, `/app/ai-analyst`, `/app/approvals`, `/app/simulator`, `/app/leak-scanner`, `/app/network`, `/app/predictions`, `/app/audit-logs` — Phase-labeled module placeholder pages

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

## Local Development Setup

### Backend (`backend/`)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload
```

- Health endpoint: `http://localhost:8000/api/health`
- Run tests:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
pytest
```

### Frontend (`frontend/`)

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

- App URL: `http://localhost:3000` (displays `Backend: connected` when the FastAPI server is reachable at `NEXT_PUBLIC_API_URL`, defaulting to `http://localhost:8000`)

## Documentation

- [Project Context & Phase Plan](docs/PROJECT_CONTEXT.md)
- [Agent & Engineering Rules](AGENTS.md)
