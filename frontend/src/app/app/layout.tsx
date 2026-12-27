"use client";

import Link from "next/link";
import { Suspense, useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { AppShell } from "@/components/app/app-shell";
import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { BRAND_NAME } from "@/lib/brand";

/**
 * Route protection guard for /app/*.
 * Redirects unauthenticated sessions to /login after cookie/token bootstrap finishes.
 * Preserves session view when backend is only waking from free-tier sleep.
 * The backend remains the authoritative source of truth for authorization.
 */
function AppAuthGuard({ children }: { children: ReactNode }) {
  useBackendReadiness();
  const router = useRouter();
  const pathname = usePathname();
  const {
    user,
    isLoading,
    bootstrapStatus,
    wakeState,
    exitRedirectPending,
    retryBootstrap,
  } = useAuth();

  useEffect(() => {
    if (
      !isLoading &&
      bootstrapStatus === "ready" &&
      !user &&
      !exitRedirectPending
    ) {
      const nextTarget =
        pathname && pathname.startsWith("/app") && !pathname.startsWith("//")
          ? `/login?next=${encodeURIComponent(pathname)}`
          : "/login";
      router.replace(nextTarget);
    }
  }, [isLoading, bootstrapStatus, user, exitRedirectPending, pathname, router]);

  if (
    bootstrapStatus === "waking" ||
    bootstrapStatus === "unavailable" ||
    (!user && wakeState.status === "offline")
  ) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4">
        <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <div className="space-y-1 text-center">
            <p className="font-serif text-lg font-semibold text-foreground">
              {BRAND_NAME}
            </p>
            <p className="text-xs text-muted-foreground">
              Preparing your institutional portal session
            </p>
          </div>
          <BackendStartupBanner
            wakeState={wakeState}
            onRetry={() => void retryBootstrap()}
          />
          {bootstrapStatus === "unavailable" && (
            <div className="flex justify-center pt-1">
              <Link
                href="/login"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                Go to sign in
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <div className="w-full max-w-sm rounded-lg border border-border bg-surface p-6">
          <p className="font-serif text-lg font-semibold text-foreground">
            {BRAND_NAME}
          </p>
          <p className="mt-2 text-sm text-foreground">
            Restoring institutional session...
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Validating session cookie and loading profile permissions.
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <div className="w-full max-w-sm rounded-lg border border-border bg-surface p-6">
          <p className="text-sm text-muted-foreground">
            {exitRedirectPending
              ? "Ending session..."
              : "Session required. Redirecting to sign in..."}
          </p>
        </div>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}

export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <AppAuthGuard>{children}</AppAuthGuard>
    </Suspense>
  );
}
