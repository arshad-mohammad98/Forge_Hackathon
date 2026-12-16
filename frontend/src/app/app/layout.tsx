"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { AppShell } from "@/components/app/app-shell";
import { useAuth } from "@/lib/auth";
import { BRAND_NAME } from "@/lib/brand";

/**
 * Route protection guard for /app/*.
 * Redirects unauthenticated sessions to /login after cookie/token bootstrap finishes.
 * The backend remains the authoritative source of truth for authorization.
 */
function AppAuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      const nextTarget =
        pathname && pathname.startsWith("/app") && !pathname.startsWith("//")
          ? `/login?next=${encodeURIComponent(pathname)}`
          : "/login";
      router.replace(nextTarget);
    }
  }, [isLoading, user, pathname, router]);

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
            Session required. Redirecting to sign in...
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
