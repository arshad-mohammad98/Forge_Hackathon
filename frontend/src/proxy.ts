import { NextRequest, NextResponse } from "next/server";

/**
 * Runtime same-origin reverse proxy for all `/api/:path*` browser calls.
 *
 * Implemented in `src/proxy.ts` instead of `next.config.ts` `rewrites()` so
 * `BACKEND_INTERNAL_URL` is resolved at request/runtime rather than baked into
 * `.next/routes-manifest.json` during `next build` (critical for Vercel/PaaS
 * environment separation).
 */
export function proxy(request: NextRequest) {
  const configuredBackend = process.env.BACKEND_INTERNAL_URL?.trim();

  if (!configuredBackend && process.env.VERCEL === "1") {
    return NextResponse.json(
      { detail: "Frontend API proxy is not configured (BACKEND_INTERNAL_URL missing)." },
      { status: 503 }
    );
  }

  const backendBase = (configuredBackend || "http://127.0.0.1:8000").replace(
    /\/+$/,
    ""
  );

  let target: URL;
  try {
    const parsedBase = new URL(backendBase);
    if (
      process.env.VERCEL === "1" &&
      (parsedBase.protocol !== "https:" ||
        ["localhost", "127.0.0.1", "0.0.0.0"].includes(
          parsedBase.hostname.toLowerCase()
        ))
    ) {
      return NextResponse.json(
        { detail: "Frontend API proxy requires a public HTTPS BACKEND_INTERNAL_URL on Vercel." },
        { status: 503 }
      );
    }
    target = new URL(
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
      parsedBase.origin
    );
  } catch {
    return NextResponse.json(
      { detail: "Invalid BACKEND_INTERNAL_URL configuration." },
      { status: 500 }
    );
  }

  return NextResponse.rewrite(target);
}

export const config = {
  matcher: ["/api/:path*"],
};
