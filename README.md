# AI-Powered Intelligent Cybersecurity Platform for Educational Institutions

Status: P0 in progress

A multi-institution cybersecurity web platform where students and faculty report threats, AI analyzes and links related incidents, and administrators investigate and approve response actions with full audit logging.

## Core Loop

`Report -> AI analysis -> Link related incidents -> AI-suggested response -> Admin approval -> Audit log`

## Repository Structure

```text
.
├── frontend/               # Next.js (App Router) + TypeScript + Tailwind + shadcn/ui (pending scaffold)
├── backend/                # FastAPI + SQLAlchemy + Alembic + Pydantic (pending scaffold)
├── data/                   # Synthetic and authorized datasets (pending)
├── docs/
│   └── PROJECT_CONTEXT.md  # Project architecture, modules M1–M9, and phase plan P0–P6
├── AGENTS.md               # Mandatory engineering and security rules
└── README.md               # Project overview and current phase status
```

## Documentation

- [Project Context & Phase Plan](docs/PROJECT_CONTEXT.md)
- [Agent & Engineering Rules](AGENTS.md)
