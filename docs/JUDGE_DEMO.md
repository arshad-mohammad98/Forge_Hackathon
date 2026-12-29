# CampusGuard — Interactive Judge Demo Environment Guide

> **Scope:** Phase 2 Interactive Judge Demo Environment for hackathon evaluation without personal credentials, email OTPs, passwords, or manual approvals.  
> **Safety Default:** Disabled until explicitly enabled (`DEMO_MODE_ENABLED=false`). Real authentication, RBAC, and tenant data remain completely separate.

---

## 1. Architecture

1. **Per-Judge Server-Managed Isolation:**
   - Every independent browser session invoking `POST /api/demo/start` (without an existing active `demo_session` cookie) receives its own isolated `Institution` (`is_demo=True`, unique code `CGDEMO-<hex>`) named **CampusGuard Demo University**.
   - A `demo_workspaces` record binds that isolated `institution_id` to:
     - `session_hash` (SHA-256 hex digest of an unpredictable 48-byte `httpOnly` `demo_session` cookie scoped to `Path=/api`)
     - Three dedicated synthetic identities (`student_user_id`, `faculty_user_id`, `admin_user_id`, all `is_demo=True`, `@demo-campus.example.test`)
     - Monotonic `session_version` epoch and strict `expires_at` timestamp.
   - Standard backend institution scoping (`get_institution_scope`, `require_institution_record`, returning `404` across tenants) automatically isolates Judge A from Judge B and isolates every demo workspace from real registered institutions.

2. **Server-Enforced Role & Token Invalidation (`app/api/deps.py` + `app/core/security.py`):**
   - Demo JWTs carry `{"demo": true, "dver": <workspace.session_version>}` and stay strictly in React memory (`never localStorage` / `sessionStorage`).
   - Session restoration across page refreshes uses the existing `httpOnly` `refresh_token` (`Path=/api/auth`) paired with DB verification of `DemoWorkspace.is_active`, `expires_at > now`, and matching `current_role`.
   - Every `get_current_user` request reloads `User` from the DB and enforces `dver == workspace.session_version`, `workspace.is_active`, unexpired `expires_at`, and `user.role == workspace.current_role`.

3. **Zero External Side Effects by Default:**
   - **Real analysis pipeline:** Runs the exact local `scikit-learn` (`url_model`, `message_model`) + heuristic rule engine (`analysis_service`).
   - **External LLM disabled by default:** `DEMO_ALLOW_EXTERNAL_LLM=false` routes `explainer.explain(..., allow_llm=False)` directly to deterministic template explanations so judge inputs are never sent to Gemini externally unless explicitly enabled.
   - **File uploads disabled by default:** `DEMO_ALLOW_ATTACHMENTS=false` rejects file uploads (`403`) on `POST /api/incidents` and disables the file picker on `/app/report`.
   - **Email disabled:** `auth_service` and `user_service` force `NoopEmailService` for any demo entity.

---

## 2. Environment Variables (`backend/.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DEMO_MODE_ENABLED` | `false` | Master switch enabling `/api/demo/start`, `/switch-role`, `/reset`, `/exit`, `/session`, and `/demo` role launch |
| `DEMO_SESSION_TTL_MINUTES` | `120` | Temporary demo workspace lifetime in minutes (default 2 hours) |
| `DEMO_MAX_ACTIVE_WORKSPACES` | `50` | Global ceiling (`1..500`) of concurrent active demo workspaces (`503` if reached after expired cleanup) |
| `DEMO_START_RATE_LIMIT` | `30` | Maximum new demo workspaces created per client IP per window (`1..200`, cannot be disabled; accommodates shared campus Wi-Fi NATs) |
| `DEMO_START_RATE_WINDOW_SECONDS` | `3600` | Sliding window in seconds (`60..86400`; default `3600` = 1 hour) for `DEMO_START_RATE_LIMIT` |
| `DEMO_ALLOW_EXTERNAL_LLM` | `false` | Keep `false` so judge-entered content uses local deterministic explanation fallback instead of external Gemini |
| `DEMO_ALLOW_ATTACHMENTS` | `false` | Keep `false` to block file uploads in the public demo environment |

> **Frontend note:** No new browser env vars are required. The frontend queries `GET /api/demo/config` through the existing same-origin `/api/:path*` Next.js proxy (`BACKEND_INTERNAL_URL`).

---

## 3. Setup Commands (Windows PowerShell)

### Enable Demo Mode Locally (`backend/.env`)
```powershell
# Ensure backend/.env contains:
# DEMO_MODE_ENABLED=true
# DEMO_SESSION_TTL_MINUTES=120
```

### Run Backend & Frontend
```powershell
# Terminal 1 — Backend
cd backend
.\venv\Scripts\python.exe -m alembic upgrade head
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips 127.0.0.1

# Terminal 2 — Frontend (Production Build & Start)
cd frontend
npm run build
npm run start
```

---

## 4. Database Migration Steps

Migration added in Phase 2:
- Revision: `c3e1d9a48f21` (`add demo_workspaces table and is_demo isolation flags`, down-revises `a95b555c370e`)
- Schema changes:
  - Adds `institutions.is_demo` (`Boolean`, default `false`, indexed)
  - Adds `users.is_demo` (`Boolean`, default `false`, indexed)
  - Creates `demo_workspaces` table with foreign keys to `institutions.id` and `users.id`, plus indexes on `(is_active, expires_at)`, `session_hash`, `institution_id`, and `expires_at`.

Commands (compatible with both SQLite and Supabase PostgreSQL):
```powershell
cd backend
.\venv\Scripts\python.exe -m alembic upgrade head
```

To verify downgrade cleanly on an isolated temporary SQLite file:
```powershell
.\venv\Scripts\python.exe -m alembic downgrade a95b555c370e
.\venv\Scripts\python.exe -m alembic upgrade head
```

---

## 5. Demo Lifecycle

1. **Discovery (`GET /api/demo/config`):** Publicly reports `{enabled, ttl_minutes, allow_attachments, allow_external_llm}` so `/demo` renders enabled role cards cleanly (or a clear disabled state when `DEMO_MODE_ENABLED=false`) plus cold-start wake-up recovery (`GET /api/ready`).
2. **Initialization (`POST /api/demo/start`):**
   - If the browser already carries an active, unexpired `demo_session` cookie, resumes that same workspace at the requested role without allocating duplicate rows.
   - Otherwise, enforces IP rate limits and `DEMO_MAX_ACTIVE_WORKSPACES` (after bounded cleanup of up to 10 expired/exited workspaces), creates an isolated `CampusGuard Demo University` institution with 5 departments (`Computer Science`, `Information Technology`, `Electronics and Communication`, `Mechanical Engineering`, `Business Administration`), 15 fictional students, 5 fictional faculty, 1 demo admin, 20 synthetic incidents across all statuses and 7 required scenario categories (plus M4 threat-graph correlations, M5 investigation briefs/approvals, and M6 resolution/reopen event history), notifications, notes, login anomalies, and audit logs in a single DB transaction.
3. **Active Usage (`/app/*`):** Reuses real M1–M3 & M6 endpoints, scoping queries automatically by `user.institution_id`. Historical seeded incidents carry `ai_model_version="demo-synthetic-fixture"` so newly generated scan/incident results stand out clearly.
4. **Reset (`POST /api/demo/reset`):** Requires explicit confirmation (`{"confirm": true}`), deletes transactional items only for that judge's `institution_id`, re-seeds fresh synthetic fixtures, increments `session_version`, and re-issues tokens.
5. **Exit (`POST /api/demo/exit`):** Revokes all workspace refresh tokens, marks `is_active=false`, increments `session_version`, logs `demo.session_exited`, clears both `demo_session` and `refresh_token` cookies, and returns to `/`.
6. **Expiration & Bounded Cleanup:** Workspaces past `expires_at` fail immediately with `401`. Calling `POST /api/demo/start` automatically cleans up up to `10` expired/exited workspaces per call in topological child-to-parent order without ever touching `is_demo=false` institutions.

---

## 6. Security Restrictions

- **Excluded from Public Discovery & Signup:** `GET /api/institutions` and `GET /api/institutions/{id}/departments` strictly exclude `is_demo=true`; `POST /api/auth/register/*` rejects demo institution IDs.
- **No Password Login or Password Changes:** `login_user` rejects `user.is_demo` with generic `"Invalid email or password."` and `change_password` returns `403`.
- **No Super Admin Option:** Both `/api/demo/start` and `/api/demo/switch-role` reject `super_admin` (`403`), and `/demo` presents only Student, Faculty, and Administrator.
- **Demo Admin Governance Guard (`require_non_demo`):** Blocks demo admins (`403`) from `/api/superadmin/*`, `/api/admin/invitations*`, `/api/admin/users/pending`, and `/api/admin/users/{id}/approve|reject|suspend|reactivate`.
- **Real User Separation:** Opening `/demo` while signed in as a real non-demo user warns and prevents overwriting the active real session until explicitly signed out. Inside personal-email **Student** evaluation portals (`is_evaluation=true`), the **Explore other roles** switcher (plus the direct demo cards on `/register`) requires explicit confirmation and revokes the active session on `/api/auth/logout` before initializing an isolated demo workspace (or guides the user to open `/demo` in a private window).
- **Production-Only Governance Guarded (`M7`–`M10` Active in Demo):** Isolated demo workspaces expose working workflows across `M1`–`M9` and `M10` notices while restricting production-only user invitation/erasure governance mutations (`require_non_demo`) and blocking demo telemetry escalation into real non-demo tenants.

---

## 7. Role-Switching Behavior (`POST /api/demo/switch-role`)

- Available strictly within an active workspace among `student`, `faculty`, and `admin` via the persistent **Demo Environment** topbar (`frontend/src/components/app/demo-toolbar.tsx`).
- On every role switch:
  1. Server revokes all existing refresh tokens in that workspace.
  2. Server increments `workspace.session_version` and updates `workspace.current_role`.
  3. Server writes a `demo.role_switched` entry in `audit_logs`.
  4. Any previously copied Bearer JWT for the old role immediately returns `401`.
  5. Frontend increments `demoSessionEpoch`, unmounts/remounts active route state to purge cached role tables, refreshes topbar notifications, and navigates cleanly to `/app`.

---

## 8. Cleanup Instructions

Expired or exited demo workspaces are pruned incrementally during workspace starts (`cleanup_expired_demo_workspaces(..., limit=10)`). To manually prune all expired or exited demo workspaces from CLI:

```powershell
cd backend
.\venv\Scripts\python.exe -c "from app.core.database import SessionLocal; from app.services.demo_service import cleanup_expired_demo_workspaces; db = SessionLocal(); print('Cleaned:', cleanup_expired_demo_workspaces(db, limit=100)); db.close()"
```

*Invariant:* `cleanup_expired_demo_workspaces` refuses to touch any institution where `Institution.is_demo` is not `True`.

---

## 9. Judge End-to-End Walkthrough

1. Open `/` and click **Explore Live Demo** (`/demo`), or launch any role directly from `/register` under **Want to explore Faculty or Administrator features?**.
2. Keep **Start with interactive 12-step guided tour** checked (or toggle anytime from the demo toolbar) and click **Explore as Student**.
3. Open **Scan link or message** (`/app/scan`), click **Try sample message** (or **Try sample URL** / **Try safe campus notice**), and click **Analyze** to view the ML + heuristic risk score, signals, recommendations, and local deterministic explanation.
4. Click **Report this as an incident** to open `/app/report` pre-filled (notice file uploads are disabled in public demo), then click **Submit incident report** and note the reference (`INC-YYYY-0021`).
5. Click **Administrator** in the topbar **Switch Role** control -> opens Security Dashboard -> click **Incidents** (`/app/incidents`) and select the new report.
6. Add a **Reporter visible** investigation note, transition status `New -> Under Review -> Investigating`, and verify **Audit logs** (`/app/audit-logs`) records `demo.role_switched`, `incident.created`, `incident.note_added`, and `incident.status_changed`.
7. Click **Approve** or **Reject** on queued recommendations in **Approvals** (`/app/approvals`) to verify human authorization updates analytics without auto-execution.
8. Open **Security monitoring** (`/app/security-monitoring`), switch scenario to **Authentication failure burst**, review a fictional account in **Account exposure simulator** and a simulated burst event in the **Interactive security event timeline**, then click **Create demonstration incident** to escalate safely into the demo M2/M4/M5/M6 pipeline.
9. Open **Digital twin** (`/app/digital-twin`, also reachable from Step 9 of the 12-step tour or via **Digital twin (M8)** inside Security Monitoring), launch **Start Guided Simulation**, pause at the human response decision checkpoints to weigh trade-offs, inspect individual synthetic buildings on the isometric SVG campus map, and review **Before vs. after resilience comparison** charts (`docs/DIGITAL_TWIN.md`).
10. Open **Predictions** (`/app/predictions`, or follow **Digital twin -> Predictive trends**) to review the **Synthetic Demo Observations** 7-day/30-day statistical incident volume forecast (`7-day seasonal naive baseline` vs. moving average / SES / damped trend backtest comparison) and privacy-guarded departmental attention cards, then follow **Awareness analytics** -> `/app/awareness?tab=analytics` (`< 5` department suppression & aggregate missed quiz topics).
11. Open **Analytics** (`/app/analytics`) to view updated incident counts, department Security Attention Scores (`Why this score?`), the `Asia/Kolkata` submission heatmap, and export a `"Demonstration report — synthetic data"` PDF or safe CSV from **Reports** (`/app/analytics/reports`).
12. Verify **Audit Logs** (`/app/audit-logs`) contains `demo.role_switched`, `incident.created`, `investigation.created`, `recommendation.approved`, `analytics.report_exported`, `security_monitoring.*`, `digital_twin.*`, and `awareness.*` actions, then click **Student** in **Switch Role** -> complete a knowledge check in **Awareness** (`/app/awareness`) and inspect **My reports** / notifications.
13. Optional: try **Restart Demo** (with confirmation dialog) or **Exit Demo** to return safely to `/`.

---

## 10. Troubleshooting

- **`Live demo is currently disabled` on `/demo`:** Ensure `DEMO_MODE_ENABLED=true` is set in `backend/.env` and restart `uvicorn`.
- **`Demo session creation limit reached` (`429`):** Per-IP creation cap (`DEMO_START_RATE_LIMIT=30` / hour by default) triggered on a busy shared network. Wait a few minutes, reuse any existing tab's `demo_session` cookie (which resumes without consuming a slot), or raise `DEMO_START_RATE_LIMIT` within safe bounds (`<= 200`) for large judging halls.
- **Role switch shows stale data or fails `401`:** Verify `COOKIE_SECURE=false` for plain `http://localhost:3000` (set `COOKIE_SECURE=true` only under HTTPS tunnels or Vercel/Render deployments) so browser `demo_session` and `refresh_token` cookies are stored by the browser.
- **Audit logs or Incidents missing department dropdown items:** Ensure migration `c3e1d9a48f21` ran (`alembic upgrade head`).

---

## 11. Known Limitations

- **Shared NAT IP Rate Limiting:** In-memory IP rate limiting (`DEMO_START_RATE_LIMIT=30` per `3600`s) balances shared hackathon campus Wi-Fi egress NATs against workspace exhaustion; browsers holding an active `demo_session` cookie resume without consuming new creation slots, and admins can tune `DEMO_START_RATE_LIMIT` up to `200` if needed. Client IP is read exclusively via `request.client.host` after Uvicorn `--proxy-headers --forwarded-allow-ips` so untrusted clients cannot spoof `X-Forwarded-For`.
- **Process-Local Lock & Rate Limiter:** Consistent with Render Free (`--workers 1`), `_DEMO_START_LOCK` and `rate_limiter` are process-local. Multi-worker deployments later require Redis.
- **Attachments Disabled in Public Demo:** Uploading binary screenshots requires `DEMO_ALLOW_ATTACHMENTS=true` (disabled by default to avoid untrusted public file storage growth on INR 0 hosting).
- **Full M1–M10 Coverage in Isolated Demo:** M4 Threat Graph, M5 AI Analyst & Approvals, M6 Security Analytics & Report Exports, M7 Security Monitoring Simulator (`/app/security-monitoring`, labeled `Simulated Campus Telemetry`), M8 Campus Digital Twin & Resilience Simulator (`/app/digital-twin`, labeled `Campus Digital Twin — Simulated Environment`), and M9 Predictive Security Intelligence & Awareness Centre (`/app/predictions` labeled `Synthetic Demo Observations`, faculty scoped **Department insights**, and `/app/awareness`) operate cleanly inside isolated per-judge demo workspaces without contaminating real institutional analytics.
