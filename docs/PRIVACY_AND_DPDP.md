# CampusGuard Privacy & DPDP Readiness Architecture

> **Compliance Notice:** CampusGuard implements technical privacy and Digital Personal Data Protection (DPDP) readiness safeguards within a prototype educational cybersecurity platform. It has **not** undergone formal statutory certification or independent legal audit and does **not** claim certified legal compliance.

## Summary of Implemented Safeguards

| Requirement | Implementation |
| --- | --- |
| **Data Minimization** | `/register` collects only verified institutional/academic or staff role identity fields and hashed credentials (unused `Profile Picture` and `Phone` fields removed from signup). `/api/scan` stores only a `200`-character preview plus SHA-256 hash—never full message text. |
| **Disclosed Purposes & Collection Notices** | `<CollectionPrivacyNotice />` appears directly on `/register`, `/app/report`, `/app/scan`, `/grievance`, and `/demo`, alongside `GET /api/privacy/policy` and `/privacy`. |
| **Valid, Unbundled, Non-Preselected Consent** | `ai_redacted_llm_consent` and `optional_analytics_consent` strictly default to `false` in DB schemas, Pydantic validation, React registration state, and the cookie/analytics preference banner. Every grant or withdrawal writes an append-only row in `consent_records`. |
| **Consent Withdrawal** | `/app/profile#privacy-controls` and `POST /api/privacy/withdraw-consent` support immediate withdrawal of optional consents (`scope="optional"`) or full core processing consent (`scope="all"`, revoking refresh sessions and suspending account processing). |
| **Data Access & Erasure Requests** | `GET /api/privacy/export` delivers a JSON archive (`campusguard-my-data.json`) strictly scoped to the caller without password hashes or internal admin notes. `POST /api/privacy/erasure` verifies password + `DELETE MY DATA`, deletes profile/scan/login/notification/token tables, scrubs anomaly/grievance contacts, and either hard-deletes `users` or tombstone-anonymizes when `RESTRICT` security incident FKs apply. |
| **Documented Retention Schedule** | Configurable retention windows in `backend/app/core/config.py` enforced idempotently via `backend/app/services/retention_service.py` and `python -m scripts.apply_retention`. |
| **Log & Secret Hygiene** | `SecretAndPIIFilter` (`backend/app/core/logging_filters.py`) scrubs secrets, tokens, query parameters, DB credentials, phones, and emails from loggers; `_record_failed_login` hashes unregistered email identifiers in `audit_logs`. |
| **Institution Isolation** | Every consent, export, erasure, retention, and grievance endpoint enforces `user_id` and `institution_id` scoping (`404` across tenants). |
| **PII Redaction Before External AI** | `redact_pii()` (`backend/app/core/privacy.py`) masks emails, phone numbers, Aadhaar/PAN/SSN/campus IDs, cards/UPIs, embedded URL credentials, query secrets, bearer/API tokens, and IPs inside `app/ai/explainer.py` before any Gemini call; disabled completely unless user consented and is 18+. |
| **No Optional Tracking Without Consent** | `PrivacyConsentProvider` keeps optional analytics `false` until explicit opt-in; no advertising or cross-site tracking scripts exist. |
| **Accessible Privacy & Grievance Links** | `/privacy` and `/grievance` links appear in `LandingFooter`, `SiteFooter`, desktop/mobile `AppShell` navigation, cookie preferences, and collection notices. Institution/super-admin review sits behind backend RBAC (`/api/admin/privacy/grievances`). |
| **Children's Personal Information (Under 18)** | Registration requires age confirmation. Selecting `Under 18` requires verifiable guardian consent confirmation (`guardian_consent_confirmed`), blocks optional analytics and optional external AI transmission in both schemas and runtime enforcement, and locks preference toggles off. |

---

## Documented Data Retention Schedule

| Record Category | Configured Window | Enforcement Mechanism |
| --- | ---: | --- |
| Verification & password reset tokens (`email_verification_tokens`, `password_reset_tokens`) | 30 days (`RETENTION_REVOKED_TOKENS_DAYS`) | `retention_service.apply_retention_policies` |
| Revoked/expired refresh sessions (`refresh_tokens`) | 30 days (`RETENTION_REVOKED_TOKENS_DAYS`) | `retention_service.apply_retention_policies` |
| Login attempt history (`login_history`) | 90 days (`RETENTION_LOGIN_HISTORY_DAYS`) | `retention_service.apply_retention_policies` |
| Read notifications (`notifications`) | 90 days (`RETENTION_NOTIFICATIONS_DAYS`) | `retention_service.apply_retention_policies` |
| Scan previews & SHA-256 digests (`scan_results`) | 180 days (`RETENTION_SCAN_RESULTS_DAYS`) | `retention_service.apply_retention_policies` |
| Closed security incidents (`incidents`) | 365 days (`RETENTION_CLOSED_INCIDENTS_DAYS`) | Documented institutional audit retention window |
| Temporary demo workspaces (`demo_workspaces`) | 120 minutes (`DEMO_SESSION_TTL_MINUTES`) or immediate on `/api/demo/exit` | `demo_service.cleanup_expired_demo_workspaces` |

### Running Retention Cleanup Safely

```powershell
cd backend
.\venv\Scripts\python.exe -m scripts.apply_retention --dry-run
.\venv\Scripts\python.exe -m scripts.apply_retention
```

Or via `POST /api/admin/privacy/retention/apply` (`super_admin` only).
