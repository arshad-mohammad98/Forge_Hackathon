# Persistent Hackathon Evaluation Signup (Phase 3)

CampusGuard isolates three separate account environments so hackathon judges can test real email onboarding, email verification, and persistent logins with personal email addresses (such as Gmail or Outlook) without compromising institutional tenant security or the temporary one-click demo.

## 1. Environment Separation Model

| Property | Normal Institutional Accounts | Temporary Interactive Demo | Persistent Evaluation Accounts |
| --- | --- | --- | --- |
| Classification (`institutions.institution_type`) | `standard` | `demo` | `evaluation` |
| Policy flags | `is_demo=false`, `is_evaluation=false` | `is_demo=true`, `is_evaluation=false` | `is_demo=false`, `is_evaluation=true` |
| Email domain policy | Strict institutional `email_domain` match | Synthetic `@demo-campus.invalid` | Personal emails allowed (Gmail, Outlook, etc.) |
| Public directory visibility (`GET /api/institutions`) | Included | Excluded | Excluded |
| Roles permitted via self-signup | Student, Faculty (pending approval), Admin (invite required) | Pre-seeded Student/Faculty/Admin inside workspace | **Student only** (`UserRole.STUDENT`) |
| Email verification | Required (24h default) | Pre-verified inside synthetic workspace | Required before sign-in |
| Account lifecycle | Persistent | Auto-expires (`DEMO_SESSION_TTL_MINUTES`) | Persistent |
| Role-switching toolbar | Never | Enabled in top bar | Never in portal (`Explore other roles` prompts sign-out before starting isolated demo) |
| File uploads / external LLM | Enabled (policy-controlled) | Disabled by default | Disabled by default (`403` on attachments) |

## 2. Provisioning `CampusGuard Evaluation University`

The evaluation institution (`code=CGEVAL`, `email_domain=evaluation.campusguard.invalid`) is provisioned idempotently by a dedicated seed script. No administrator passwords or default demo logins are created by this script.

```powershell
cd backend
.\venv\Scripts\python.exe -m scripts.seed_evaluation
```

Seeded departments:
- Computer Science & Engineering
- Information Technology
- Cybersecurity Operations
- Data Science & Analytics
- Electronics & Communication Engineering
- School of Management

## 3. Feature Flags & Security Controls

Configure these settings in `backend/.env` (or Render environment variables):

```env
EVALUATION_SIGNUP_ENABLED=false
EVALUATION_ALLOW_EXTERNAL_LLM=false
EVALUATION_ALLOW_ATTACHMENTS=false
EMAIL_VERIFICATION_TOKEN_TTL=24
PASSWORD_RESET_TOKEN_TTL=30
RESEND_VERIFICATION_COOLDOWN_SECONDS=60
```

- **Default off:** `EVALUATION_SIGNUP_ENABLED` defaults to `false`. Set it to `true` only when hackathon judges should register using personal email addresses.
- **Role enforcement:** `POST /api/auth/register/evaluation` ignores unknown fields (`extra="forbid"`), rejects any role/institution override, and always sets `role = student`, `is_evaluation = true`, and `status = pending_verification`.
- **Single-use hashed tokens:** Both email verification tokens (`EMAIL_VERIFICATION_TOKEN_TTL` in hours, default `24`) and password reset tokens (`PASSWORD_RESET_TOKEN_TTL` in minutes, default `30`) generate 32+ bytes of CSPRNG entropy and store only SHA-256 digests. Raw tokens are never persisted or returned by API responses.
- **Email link-scanner protection:** Opening `/verify-email?token=...` renders a confirmation card (`Confirm email verification`) rather than redeeming the token on `GET` page load, preventing automated email security scanners from consuming single-use verification links before the user clicks.
- **Password reset session revocation:** Completing `POST /api/auth/reset-password` revokes all active `refresh_tokens` for that user and clears prior lockouts.
- **Rate limits & non-enumeration:**
  - `POST /api/auth/resend-verification`: generic `200` response regardless of account existence; `10/min` per IP (`auth:resend`), `15/hour` per email (`auth:resend:email`), silent repeat suppression within `RESEND_VERIFICATION_COOLDOWN_SECONDS`, plus 60s frontend countdown.
  - `POST /api/auth/forgot-password`: generic `200` response; `15/15min` per IP (`auth:forgot:ip`), `5/15min` per email (`auth:forgot:email`).
  - `POST /api/auth/reset-password`: `10/15min` per IP (`auth:reset`).
- **Audit logging:** Dedicated audit log entries record `user.registered_evaluation`, `user.email_verified`, `auth.verification_resent`, `auth.password_reset_requested`, and `auth.password_reset_completed` without storing raw tokens or plaintext passwords.

## 4. Verification Status Notice

Automated pytest suites verify personal-email evaluation signup, email verification, tracked verification delivery status (`GET /api/auth/verification-status/{tracking_id}`), public catalog cache invalidation, resend throttling, forgot/reset password session revocation, cross-tenant/role isolation, and Brevo HTTP handling using `console` mode and a mocked HTTP transport. End-to-end live inbox delivery through Brevo depends on configuring a live `BREVO_API_KEY` and verified sender address (see [docs/BREVO_SETUP.md](./BREVO_SETUP.md)).

To allow evaluation testers with personal Student accounts to inspect Faculty and Campus Administrator tools without compromising institutional governance, `/register`, `/app`, and `/app/profile` highlight one-click [**Interactive Demo**](./JUDGE_DEMO.md) entry cards that require confirmation and revoke any active evaluation session before creating an isolated synthetic demo workspace.
