# AI-Powered Intelligent Cybersecurity Platform for Educational Institutions

## Overview

The **AI-Powered Intelligent Cybersecurity Platform for Educational Institutions** is a multi-institution web platform designed to help schools, colleges, and universities detect, investigate, and respond to cyber threats collaboratively. Students and faculty submit suspicious emails, messages, URLs, or security incidents; machine learning and LLM components analyze threat signals and link related incidents across the institution; and administrators review AI-generated investigations and proposed response plans before approving any action, with every consequential step recorded in an immutable audit log.

### Core Loop

```text
Report -> AI analysis -> Link related incidents -> AI-suggested response -> Admin approval -> Audit log
```

---

## Tech Stack

- **Frontend:** Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Recharts, `react-force-graph`
- **Backend:** FastAPI, SQLAlchemy, Alembic, Pydantic
- **Database:** SQLite for local development (PostgreSQL-ready schema and migrations)
- **Machine Learning:** `scikit-learn`
- **LLM Explanations:** Gemini API
- **Authentication & Password Hashing:** JWT access tokens with refresh tokens; Argon2 or bcrypt for password hashing

---

## Domain Model Reference

### User Roles

- `student` — Submits threat reports, views own report statuses, receives notifications, and accesses awareness resources.
- `faculty` — Submits threat reports, views own report statuses, receives notifications, and accesses awareness resources.
- `admin` — Institution-scoped security administrator; reviews incidents, investigates AI findings, approves or rejects proposed response plans, and inspects institution dashboards and audit logs.
- `super_admin` — Platform-level administrator managing institution onboarding, institution admin approvals, and cross-platform governance.

### Account Statuses

- `pending_verification`
- `pending_approval`
- `active`
- `suspended`

### Incident Statuses

- `new`
- `under_review`
- `investigating`
- `resolved`
- `closed`

---

## Modules (M1–M9)

- **M1 — Auth, Roles, and Institutions:** Multi-institution tenancy, user registration/verification/approval lifecycle, JWT + refresh token authentication, and backend RBAC enforcement.
- **M2 — Incident Reporting, Management & Notifications:** Threat reporting workflows for students and faculty, attachment validation, incident lifecycle state transitions, and user/admin notifications.
- **M3 — AI Threat Detection:** `scikit-learn` classification/risk scoring combined with Gemini API natural-language threat explanations.
- **M4 — Threat Graph:** Relationship extraction and interactive visualization (`react-force-graph`) linking related incidents, indicators, and campaigns within an institution.
- **M5 — AI Analyst:** AI-assisted investigation summaries, proposed response plans, and mandatory human-in-the-loop admin approval workflow.
- **M6 — Admin Dashboard & Audit Logs:** Institution security metrics (`Recharts`), incident triage queues, and tamper-evident `audit_log` inspection.
- **M7 — Leak Detection & Network Anomaly:** Synthetic/authorized credential exposure monitoring and network anomaly detection views.
- **M8 — Digital Twin & Attack Simulator:** Institutional infrastructure digital twin and simulated attack path modeling (labeled as simulations/estimates).
- **M9 — Predictions & Awareness:** Predictive threat trend forecasting (labeled as estimates) and tailored cybersecurity awareness guidance for students and faculty.

---

## Phase Plan (P0–P6)

### P0 — Project Setup, Documentation & Rules *(In Progress)*
- [x] Create base folder structure (`frontend/`, `backend/`, `data/`, `docs/`)
- [x] Author `docs/PROJECT_CONTEXT.md` with architecture, roles, statuses, modules, and phase plan
- [x] Create engineering & security rules (`AGENTS.md` and workspace rule)
- [x] Create root `README.md`
- [ ] Prepare `.env.example` templates and transition to P1 scaffolding

### P1 — Auth, Roles, Institutions & Audit Foundation (M1, M6 baseline)
- [ ] Configure FastAPI + SQLAlchemy + Alembic (SQLite dev, PostgreSQL-ready)
- [ ] Implement institution model and mandatory `institution_id` query scoping
- [ ] Implement Argon2/bcrypt password hashing, JWT + refresh tokens, and account statuses (`pending_verification`, `pending_approval`, `active`, `suspended`)
- [ ] Enforce backend RBAC (`student`, `faculty`, `admin`, `super_admin`) and `audit_log` recording
- [ ] Build Next.js App Router shell, authentication flows, and role-gated views

### P2 — Incident Reporting, Notifications & AI Threat Detection (M2, M3)
- [ ] Implement incident submission, attachment type/size validation, and status lifecycle (`new`, `under_review`, `investigating`, `resolved`, `closed`)
- [ ] Build reporter and administrator notification feeds
- [ ] Integrate `scikit-learn` threat scoring pipeline
- [ ] Integrate Gemini API threat explanation layer treating all user content as untrusted data

### P3 — Threat Graph & AI Analyst Approval Workflow (M4, M5)
- [ ] Link related incidents by indicators/patterns within each institution
- [ ] Render interactive threat graph using `react-force-graph`
- [ ] Implement AI Analyst investigation summaries and proposed response plans
- [ ] Enforce human-in-the-loop admin approval/rejection workflow with `audit_log` entries

### P4 — Admin Dashboard, Audit Logs, Leak Detection & Network Anomaly (M6, M7)
- [ ] Build institution admin dashboard and analytics charts with `Recharts`
- [ ] Add filterable `audit_log` viewer for admins and super admins
- [ ] Implement synthetic/authorized leak detection and network anomaly analysis

### P5 — Digital Twin, Attack Simulator, Predictions & Awareness (M8, M9)
- [ ] Build institutional digital twin and attack simulator (clearly labeled as simulations/estimates)
- [ ] Add predictive threat trend views (clearly labeled as estimates)
- [ ] Build cybersecurity awareness center for students and faculty

### P6 — Security Hardening, Testing & Hackathon Demo Polish
- [ ] Verify multi-institution isolation, backend authorization, Pydantic validation, and LLM prompt-injection defenses
- [ ] Seed synthetic multi-institution demo datasets and end-to-end tests
- [ ] Finalize documentation, `.env.example` files, and demo walkthrough
