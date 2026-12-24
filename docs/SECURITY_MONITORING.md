# CampusGuard Module M7 — Security Monitoring Simulator (Simulated Campus Telemetry)

> **Module Status:** Phase 10A hardened & schema-migrated (`7b4e9d2c1a05` active on both local SQLite and live Supabase PostgreSQL; `monitoring_*` production tables initialized cleanly at `0` rows until M7 application deployment).  
> **Safety Boundary:** Strictly educational simulation over predefined synthetic fixtures and statistical `z`-score rules (`ml_claim=False`). **Zero live packet capture, port scanning, device discovery, external breach lookups, or real credential monitoring occur.**

---

## 1. Original Scope vs. Phase 10 Reconciled Design

Before implementation, earlier repository placeholders and architecture notes were reconciled against the Phase 10 requirements:

| Topic | Earlier Placeholder / Context Note | Implemented Phase 10 Architecture |
| --- | --- | --- |
| Route layout | Separate `ComingSoon` stubs at `/app/leak-scanner` and `/app/network` | Unified administrator console at `/app/security-monitoring`; `/app/leak-scanner` and `/app/network` permanently redirect via `?section=exposures` and `?section=anomalies`. |
| Telemetry & exposure feeds | Referenced authorized exposure feeds and campus subnet telemetry | Strictly limited to synthetic `@demo-campus.example.test` identities, `.example.test` lure hosts, and RFC 5737 documentation subnets (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`), visibly tagged **"Simulated Campus Telemetry"**. |
| Anomaly engine label | Grouped under broader anomaly exploration | Explicit transparent 24-hour baseline + statistical `z`-score rules (`ml_claim: false`) with zero network sniffing or ML overclaiming. |
| Production analytics integrity | Needed link to M2/M4/M5/M6 workflow | Escalation via `POST .../create-incident` is permitted **only inside isolated Judge Demo workspaces** (`institution.is_demo == True` and `actor.is_demo == True`); non-demo institutions return `403` so simulated events never contaminate real campus M6 analytics or exports. |

---

## 2. Database Schema & Privacy Protections

Migration: `backend/alembic/versions/7b4e9d2c1a05_add_m7_security_monitoring_tables.py` (`revises = "f8c3d2a19e45"`):

1. **`monitoring_workspaces`** — One per institution (`institution_id` unique FK `CASCADE`), persisting `active_scenario` (`normal | after_hours | auth_burst | traffic_spike`), scenario seed version, and `last_updated_at`.
2. **`monitoring_exposures`** — Predefined fictional persona records (`account_label`, `fictional_email`, `exposure_status` [`exposed | no_exposure`], `severity`, `affected_data_categories` JSON, `recommended_actions` JSON, `review_status` [`unresolved | reviewed`], nullable `reviewed_by` FK `SET NULL`, `review_note`).
3. **`monitoring_events`** — Predefined scenario timeline events (`reference` `MON-{NRM|AFT|AUT|TRF}-NNN`, `event_type` [`exposure | after_hours | auth_velocity | network_anomaly`], `severity`, `statistical_basis`, `observed_value`, `baseline_value`, `z_score`, `review_status` [`open | reviewed | dismissed`], `dismiss_reason`, `linked_incident_id` FK `SET NULL`).

### Defense & Privacy Guarantees
- **Supabase Data API Lockdown:** `7b4e9d2c1a05` enables `ROW LEVEL SECURITY` and executes `REVOKE ALL ON TABLE ... FROM anon, authenticated, PUBLIC` inside the PostgreSQL migration transaction itself, reinforced across all `31` public tables (`30` app tables + `alembic_version`) in `backend/scripts/supabase_rls_hardening.sql`.
- **Demo Workspace Lifecycle & DPDP Erasure:** `demo_service.py` seeds M7 fixtures during demo start/reset and deletes child M7 rows cleanly before workspace/institution cleanup; `privacy_service.py` clears `reviewed_by` references (`None`) on user erasure.

---

## 3. API Endpoints & Authorization (`app/api/security_monitoring.py`)

All endpoints require an active `admin` (`require_roles(UserRole.ADMIN)`) scoped by server-verified `get_institution_scope` (`401` anonymous, `403` for `student`, `faculty`, `evaluation` student, and `super_admin`, `404` across institutions):

| Method & Path | Purpose |
| --- | --- |
| `GET /api/admin/security-monitoring/overview` | Returns KPI metrics (derived strictly from active scenario events & exposures matching filters), severity bar distribution, department deviation breakdown, 24h expected-vs-observed curve & anomaly indicators, fictional exposure records, paginated filtered event timeline, and `linked_investigation_id` / `linked_investigation_reference` lookup. |
| `POST /api/admin/security-monitoring/scenario` | Switches active scenario (`normal`, `after_hours`, `auth_burst`, `traffic_spike`), regenerates synthetic fixtures idempotently for that workspace, and writes `security_monitoring.scenario_selected` to `audit_logs`. |
| `POST /api/admin/security-monitoring/reset` | Restores workspace to `normal` baseline, clearing simulated review/link state (`security_monitoring.simulation_reset`). |
| `POST /api/admin/security-monitoring/exposures/{id}/review` | Toggles fictional exposure finding between `reviewed` and `unresolved` with optional administrator review note (`security_monitoring.exposure_reviewed`). |
| `POST /api/admin/security-monitoring/events/{id}/review` | Marks event `reviewed` or `dismissed` (requires >= 5-char `dismiss_reason`; rejects `dismiss` if already linked to a demo incident with `409`). |
| `POST /api/admin/security-monitoring/events/{id}/create-incident` | **Demo workspaces only (`403` otherwise):** Requires `review_status == "reviewed"` (`409` if open/dismissed) and prevents duplicate escalation via atomic CAS update (`409`), creating a real synthetic `[Simulated M7 Monitoring Follow-up: MON-...]` incident, running M3 triage (`analysis_service`), invalidating M4 Threat Graph & M6 Analytics caches, notifying demo admins, and logging `security_monitoring.incident_created`. |

---

## 4. Scenarios & Statistical Anomaly Baseline (`ml_claim=False`)

- **`normal`** — Baseline daytime traffic curve (`z` within `+/- 1.5 sigma`), `1` low historic club-list fictional exposure alongside `3` zero-exposure fictional personas.
- **`after_hours`** — Simulated `01:00–04:00` surge targeting Computer Science & ECE lab personas (`peak_z = +4.63 sigma`), referencing synthetic lure `tuition-pay-desk.example.test`.
- **`auth_burst`** — Simulated `148 failures/hr` vs `18 +/- 6 failures/hr` baseline (`peak_z = +21.67 sigma`) from RFC 5737 `203.0.113.45` correlated with `sso-verify-scholarship.example.test` (links directly into M4 Threat Graph & M5 AI Security Analyst investigations).
- **`traffic_spike`** — Simulated outbound volume spike (`420 MB/hr` vs `115 +/- 22 MB/hr`, `peak_z = +13.86 sigma`).

*Digital Twin Linkage (M8):* Every scenario inside `/app/security-monitoring` includes a contextual **Digital twin (M8)** navigation link (`/app/digital-twin?m7_scenario=<active_scenario>`) that maps `normal`, `after_hours`, `auth_burst`, and `traffic_spike` to the corresponding educational resilience exercise inside Module M8 (`docs/DIGITAL_TWIN.md`).

---

## 5. Verification Commands & Hardening Summary

- **Runtime & Warning Cleanliness:** Single-sample URL inference normalizes loaded joblib tree ensembles (`estimator.n_jobs = 1` in `analysis_service._load_joblib_bundle`) to eliminate cross-thread `sklearn.utils.parallel.delayed` `ContextVar` warnings and redundant worker pool overhead (`151 -> 1` third-party `StarletteDeprecationWarning`), and test fixtures explicitly `engine.dispose()` to eliminate `ResourceWarning: unclosed sqlite3.Connection`.
- **Backend Guards & Consistency:** Dismissing an event already linked to a demonstration incident returns `409 Conflict` at the API boundary, transactional demo incident creation rolls back atomically on failure, and parallel escalations enforce CAS exclusivity (`201` / `409`).

```powershell
# Backend M7 tests + full regression suite
cd Forge_Hackathon\backend
.\venv\Scripts\python.exe -m pytest tests\test_security_monitoring.py tests\test_supabase_readiness.py -v
.\venv\Scripts\python.exe -m pytest -v

# Frontend readiness, lint, type-check & production build
cd ..\frontend
node --test tests\readiness.test.mjs
npm run lint
npx tsc --noEmit
npm run build
```
