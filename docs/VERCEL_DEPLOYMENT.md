# CampusGuard — Vercel Hobby Frontend Deployment Guide

> **Proxy Architecture:** All browser API requests go same-origin (`/api/*`). [`frontend/src/proxy.ts`](../frontend/src/proxy.ts) forwards them server-side at runtime to Render (`BACKEND_INTERNAL_URL`), preserving cookies, auth tokens, query parameters, multipart uploads, and binary downloads.

---

## 1. Vercel Project Settings (INR 0 Hobby Plan)

| Setting | Value |
| --- | --- |
| **Root Directory** | `frontend` |
| **Framework Preset** | `Next.js` (`16.5.1`) |
| **Install Command** | `npm install` (or `npm ci`) |
| **Build Command** | `npm run build` |
| **Output Directory** | `.next` (default) |
| **Node.js Version** | `20.x` or `22.x` |

---

## 2. Environment Variables (Vercel Dashboard)

| Variable | Environments | Value / Format | Notes |
| --- | --- | --- | --- |
| `BACKEND_INTERNAL_URL` | Production, Preview | `https://<your-render-service>.onrender.com` | **Server-side only.** Never prefix with `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_API_URL` | *(Do NOT set)* | Leave unset / empty | Keeps browser traffic same-origin via `/api/*`. |

When `VERCEL=1`, [`frontend/src/proxy.ts`](../frontend/src/proxy.ts) fails fast with HTTP `503` if `BACKEND_INTERNAL_URL` is missing, non-HTTPS, or points to `localhost`/`127.0.0.1` — ensuring local development defaults can never be used silently in production.

---

## 3. Same-Origin Proxy & Cookie Verification

1. **Runtime Rewrite Without Build Coupling:** [`frontend/src/proxy.ts`](../frontend/src/proxy.ts) matches `/api/:path*` and calls `NextResponse.rewrite(target)` at request time, so pointing Preview vs. Production to different backends requires zero Next.js rebuilds.
2. **Cookies & Refresh Rotation:** FastAPI sets `HttpOnly`, `SameSite=Lax`, `Secure` (when `COOKIE_SECURE=true`) cookies **without** a `Domain` attribute, scoped to `Path=/api/auth` (refresh token) and `Path=/api` (demo session). Because the browser receives `Set-Cookie` on the same Vercel origin, host-only cookies persist across refreshes, and [`frontend/src/lib/auth.tsx`](../frontend/src/lib/auth.tsx) deduplicates concurrent `401 -> /api/auth/refresh` retries through a single in-flight promise.
3. **Multipart Uploads & Downloads:** [`frontend/src/lib/api.ts`](../frontend/src/lib/api.ts) omits `Content-Type: application/json` whenever `body instanceof FormData` so the browser preserves multipart boundaries; `NextResponse.rewrite()` streams attachment uploads (capped at 5 MiB by FastAPI validation, within Next.js's 10 MiB default proxy limit) and binary attachment downloads (`apiFetchBlob`) intact.
4. **Query Strings & Auth Headers:** Target construction (`${request.nextUrl.pathname}${request.nextUrl.search}`) preserves pagination, sort/filter query parameters, and `Authorization: Bearer ...` headers.

---

## 4. Render Cold-Start & Vercel Proxy Timeout Behavior

- Vercel Hobby imposes roughly a **25-second initial-response window** on Next.js proxy/middleware rewrites (`504: MIDDLEWARE_INVOCATION_TIMEOUT` if an upstream socket hangs without response headers), while Render Free cold starts typically take 30–50 seconds.
- CampusGuard handles this cleanly without keeping Render artificially awake:
  - [`getBackendHealth`](../frontend/src/lib/api.ts) and [`getBackendReadiness`](../frontend/src/lib/api.ts) abort cleanly at **`12,000 ms`**, and default requests abort at **`20,000 ms`** — always returning control to the client before Vercel hits its 25s edge threshold.
  - On transient startup failures (`502`/`503`/`504` or network abort), [`waitForBackendReady`](../frontend/src/lib/api/readiness.ts) polls `GET /api/ready` with bounded exponential backoff (up to 5 attempts, `1.5s` to `6s` delays) and shows a calm startup/retry panel instead of raw server HTML or stack traces.
  - State-changing `POST`/`PUT`/`PATCH`/`DELETE` requests are **never** retried automatically, preventing duplicate incidents, duplicate scans, or duplicate registrations.

---

## 5. Cross-Origin Alignment Checklist (Vercel <-> Render)

After deploying Vercel and obtaining `https://<app>.vercel.app`:

1. Set `BACKEND_INTERNAL_URL=https://<render-service>.onrender.com` in Vercel **Environment Variables** -> redeploy if newly added.
2. Set in Render Dashboard -> **Environment**:
   - `FRONTEND_BASE_URL=https://<app>.vercel.app`
   - `CORS_ORIGINS=https://<app>.vercel.app`
   - `COOKIE_SECURE=true`
3. Verify end-to-end in a fresh browser window:
   - Open `https://<app>.vercel.app` -> **Explore Live Demo** works immediately with isolated temporary workspace and refreshes cleanly.
   - Sign up on `/register` (`CampusGuard Evaluation University`), click the Brevo email verification link (`/verify-email?token=...`), confirm redirect lands on `https://<app>.vercel.app`, and log in cleanly.
   - Test `/app/scan` (real ML predictions), `/app/report` + attachment upload/download, and `/app/admin` investigation flow.
