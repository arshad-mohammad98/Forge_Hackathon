# Brevo Transactional Email Setup (INR 0 Free Tier)

CampusGuard supports multiple transactional email providers through `app/services/email_service.py`:
- `console` — local development only (blocked automatically when `ENV=production`)
- `brevo` — recommended for hosted deployments such as Render Free Web Service
- `smtp` — optional SMTP relay (often blocked on free-tier PaaS hosts)
- `noop` — silent fallback

## 1. Why Brevo HTTPS API on Free Hosting

Free hosting plans such as Render Free often restrict outbound SMTP ports (`25`, `465`, `587`). `BrevoEmailService` calls Brevo's HTTPS transactional API (`POST https://api.brevo.com/v3/smtp/email` on port `443`), which requires no custom infrastructure and stays within Brevo's INR 0 free tier (`300` emails/day).

## 2. Step-by-Step Brevo Configuration

1. Create a free account at Brevo and navigate to **Senders, Domains & Dedicated IPs -> Senders**.
2. Add and verify the sender email address you plan to use (for example `noreply@yourdomain.example` or a verified mailbox you control).
   - If you use a custom domain, configure the DNS **SPF** and **DKIM** records shown in Brevo so Gmail and Outlook do not route verification messages into spam.
3. Open **SMTP & API -> API Keys** and generate a new v3 API key (`xkeysib-...`).
   - Treat this key as a secret. Never commit it to Git or print it in logs.
4. Set the backend environment variables:

```env
EMAIL_BACKEND=brevo
BREVO_API_KEY=your-real-brevo-api-key
BREVO_SENDER_EMAIL=verified-sender@yourdomain.example
BREVO_SENDER_NAME=CampusGuard
BREVO_API_URL=https://api.brevo.com/v3/smtp/email

# Must match the public Vercel/app origin so email links open the hosted UI:
FRONTEND_BASE_URL=https://your-campusguard-app.vercel.app

# Token lifetimes (hours for email verification, minutes for password reset):
EMAIL_VERIFICATION_TOKEN_TTL=24
PASSWORD_RESET_TOKEN_TTL=30
```

5. Ensure `ENV=production`, `COOKIE_SECURE=true`, and `EVALUATION_SIGNUP_ENABLED=true` (when personal-email judge evaluation is active) on your backend service.

## 3. Verification & Password Reset Email Flows

Brevo delivers three transactional email types:
- **Account verification** (`/verify-email?token=...`) for institutional and evaluation accounts
- **Password reset** (`/reset-password?token=...`) for verified active institutional and evaluation accounts
- **Account status notifications** (approved / rejected) for institutional faculty and administrators

## 4. Failure & Security Behavior

- Email dispatch runs in FastAPI `BackgroundTasks` inside safe exception handlers.
- If Brevo returns an HTTP error (`>= 400`) or times out, CampusGuard logs ONLY the `email_kind`, recipient domain, HTTP status code, or exception type — **never** the API key, raw verification/reset token, full email link, or provider error payload.
- A provider failure never crashes the registration/reset endpoint and **never** bypasses email verification (`status` stays `pending_verification`).

## 5. Troubleshooting

| Symptom | Likely Cause | Action |
| --- | --- | --- |
| `RuntimeError` on startup when `EMAIL_BACKEND=brevo` | Missing or placeholder `BREVO_API_KEY` or blank `BREVO_SENDER_EMAIL` | Set real API key and verified sender in environment variables |
| Logs show `HTTP 400` or `401` on Brevo send | Revoked API key or unverified `BREVO_SENDER_EMAIL` | Verify sender identity in Brevo dashboard and regenerate v3 API key |
| Verification link opens `localhost:3000` instead of public URL | `FRONTEND_BASE_URL` still set to local URL | Update `FRONTEND_BASE_URL` to the public Vercel or tunnel URL and restart backend |
| Gmail/Outlook places emails in Spam | Missing SPF/DKIM DNS records on sender domain | Add Brevo SPF/DKIM DNS entries for custom domain or inspect Spam folder |

> **Current live-delivery status note:** Automated backend tests validate Brevo request serialization and HTTP failure handling via a mocked `httpx` transport, while local browser runs use `EMAIL_BACKEND=console`. Live inbox delivery to external Gmail/Outlook mailboxes remains unverified until configured with a live `BREVO_API_KEY` and verified sender.
