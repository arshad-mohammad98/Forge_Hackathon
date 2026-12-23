# CampusGuard Privacy & DPDP Readiness Architecture

> **Compliance Notice:** CampusGuard implements technical privacy and Digital Personal Data Protection (DPDP) readiness safeguards within a prototype educational cybersecurity platform. It has **not** undergone formal statutory certification or independent legal audit and does **not** claim certified legal compliance.

## Summary of Implemented Safeguards

| Requirement | Implementation |
| --- | --- |
| **Data Minimization** | `/register` collects only verified institutional/academic or staff role identity fields and hashed credentials (unused `Profile Picture` and `Phone` fields removed from signup). `/api/scan` redacts PII before storing only a `200`-character preview plus SHA-256 hash—never full message text. |
| **Disclosed Purposes & Collection Notices** | `<CollectionPrivacyNotice />` appears directly on `/register`, `/app/report`, `/app/scan`, `/grievance`, and `/demo`, alongside `GET /api/privacy/policy` and `/privacy`. |
| **Valid, Unbundled, Non-Preselected Consent** | `ai_redacted_llm_consent` and `optional_analytics_consent` strictly default to `false` in DB schemas, Pydantic validation, React registration state, and the cookie/analytics preference banner. Every grant or withdrawal writes an append-only row in `consent_records`. |
| **Consent Withdrawal** | `/app/profile#privacy-controls` and `POST /api/privacy/withdraw-consent` clearly separate optional withdrawal (`scope="optional"`, keeping core reporting, local scans, and sessions active) from full core processing withdrawal (`scope="all"`, revoking refresh sessions and suspending account processing). |
| **Data Access & Erasure Requests** | `GET /api/privacy/export` delivers a JSON archive (`campusguard-my-data.json`) strictly scoped to caller-owned records without password hashes, internal admin notes, or M5 administrator investigations. `POST /api/privacy/erasure` verifies password + `DELETE MY DATA`, deletes profile/scan/login/notification/token/consent tables, clears prior audit IPs, scrubs user-identifying strings and PII in retained incidents, investigation notes, M5 `investigation_evidence`, login anomalies, and grievances, sets M5 `created_by`/`submitted_by`/`decided_by`/`reviewer_id` to `NULL` (`reviewer_name="Erased User"`), and either hard-deletes `users` or tombstone-anonymizes when `RESTRICT` security incident FKs apply. |
| **Documented Retention Schedule** | Configurable retention windows in `backend/app/core/config.py` enforced idempotently via `backend/app/services/retention_service.py` and `python -m scripts.apply_retention --dry-run` / apply on a documented daily `02:00 UTC` operational schedule. |
| **Log & Secret Hygiene** | `SecretAndPIIFilter` (`backend/app/core/logging_filters.py`) scrubs secrets, tokens, query parameters, DB credentials, phones, and emails from loggers; `_record_failed_login` hashes unregistered email identifiers in `audit_logs`, and free-text audit metadata fields (`reason`, notes, summaries) are sanitized before storage. |
| **Institution Isolation** | Every consent, export, erasure, retention, analytics, and grievance endpoint enforces `user_id` and `institution_id` scoping (`404` across tenants). Security analytics applies small-group suppression (`< 5` active members hides department headcount and falls back to report-based attention indicators), avoids student/staff personal ranking, and excludes raw incident text, URLs, emails, and reporter names from CSV/PDF report exports while auditing `analytics.report_exported` without exporting PII. |
| **PII Redaction Before External AI** | `redact_pii()` (`backend/app/core/privacy.py`) masks emails, phone numbers, Aadhaar/PAN/SSN/campus IDs, cards/UPIs, embedded URL credentials, query secrets, bearer/API tokens, and IPs inside `app/ai/explainer.py` before any Gemini call; disabled completely unless user consented and is 18+. |
| **No Optional Tracking Without Consent** | `PrivacyConsentProvider` keeps optional analytics `false` until explicit opt-in; no advertising or cross-site tracking scripts exist. |
| **Accessible Privacy & Grievance Links** | `/privacy` and `/grievance` links appear in `LandingFooter`, `SiteFooter`, desktop/mobile `AppShell` navigation, cookie preferences, and collection notices. Direct monitored grievance emails are configured via environment variables (never `.example.test` placeholders), alongside the database-backed Grievance Intake Portal (`/grievance`). Institution/super-admin review sits behind backend RBAC (`/api/admin/privacy/grievances`). |
| **Children's Personal Information (Under 18)** | Registration requires age confirmation. Selecting `Under 18` requires a self-attested parent/guardian declaration checkbox (`guardian_consent_confirmed`, explicitly disclosed as unverified self-attestation in this prototype rather than statutory KYC verification), blocks optional analytics and optional external AI transmission in schemas and runtime enforcement, and locks preference toggles off. |

---

## Documented Data Retention Schedule

| Record Category | Configured Window | Enforcement Mechanism |
| --- | ---: | --- |
| Verification & password reset tokens (`email_verification_tokens`, `password_reset_tokens`) | 30 days (`RETENTION_REVOKED_TOKENS_DAYS`) | Automated purge via `scripts.apply_retention` / `POST /api/admin/privacy/retention/apply` |
| Revoked/expired refresh sessions (`refresh_tokens`) | 30 days (`RETENTION_REVOKED_TOKENS_DAYS`) | Automated purge via `scripts.apply_retention` |
| Login attempt history (`login_history`) | 90 days (`RETENTION_LOGIN_HISTORY_DAYS`) | Automated purge via `scripts.apply_retention` |
| Read notifications (`notifications`) | 90 days (`RETENTION_NOTIFICATIONS_DAYS`) | Automated purge via `scripts.apply_retention` |
| PII-redacted scan previews & SHA-256 digests (`scan_results`) | 180 days (`RETENTION_SCAN_RESULTS_DAYS`) | Automated purge via `scripts.apply_retention` |
| Closed security incidents (`incidents`) | 365 days (`RETENTION_CLOSED_INCIDENTS_DAYS`) | Institutional audit retention guideline (requires manual admin archival/erasure review; never auto-deleted blindly) |
| Investigation briefs & approval decisions (`investigations`, `investigation_evidence`, `response_recommendations`, `approval_decisions`) | 365 days (`RETENTION_INVESTIGATIONS_DAYS`) | Institutional investigation traceability & decision audit retention guideline (demo workspace records purge automatically on exit/expiry) |
| Temporary demo workspaces (`demo_workspaces`) | 120 minutes (`DEMO_SESSION_TTL_MINUTES`) or immediate on `/api/demo/exit` | Automated cleanup via `cleanup_expired_demo_workspaces` and `scripts.apply_retention` |

### Documented Operational Schedule & Safe Dry-Run Procedure

On Render Free (`INR 0`), no background scheduler loop stays active inside the web service container so sleeping instances are never artificially kept alive. Execute retention cleanup cleanly on a **daily `02:00 UTC` schedule** (via Render Cron Job, GitHub Actions scheduled workflow hitting `POST /api/admin/privacy/retention/apply` as `super_admin`, or operator runbook against Supabase):

1. **Dry-Run Verification First (mandatory before deletes):**
   ```powershell
   cd backend
   .\venv\Scripts\python.exe -m scripts.apply_retention --dry-run
   ```
   *(Or `POST /api/admin/privacy/retention/apply` with `{"dry_run": true}`.)*
2. **Enforce Deletion After Reviewing Counts:**
   ```powershell
   .\venv\Scripts\python.exe -m scripts.apply_retention
   ```
   *(Or `POST /api/admin/privacy/retention/apply` with `{"dry_run": false}`, which records an immutable `privacy.retention_applied` entry in `audit_logs`.)*
