"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { MockIncidentsProvider } from "@/components/app/mock-incidents-context";
import { useAuth } from "@/lib/auth";

/**
 * Route protection guard for /app/*.
 * Redirects unauthenticated sessions to /login after cookie/token bootstrap finishes.
 * The backend remains the authoritative source of truth for authorization.
 */
function AppAuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/login");
    }
  }, [isLoading, user, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-4 text-center">
        <span className="flex size-11 items-center justify-center rounded-xl border border-primary/35 bg-primary/10 text-primary">
          <ShieldCheck className="size-6" aria-hidden="true" />
        </span>
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Loader2 className="size-4 animate-spin text-primary" />
          Restoring verified institutional session...
        </div>
        <p className="text-xs text-muted-foreground">
          Validating session cookie and loading RBAC profile.
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background px-4 text-center">
        <Loader2 className="size-5 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">
          Session required. Redirecting to login...
        </p>
      </div>
    );
  }

  return (
    <MockIncidentsProvider>
      <Suspense fallback={<div className="min-h-screen bg-background" />}>
        <AppShell>{children}</AppShell>
      </Suspense>
    </MockIncidentsProvider>
  );
}

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <AppAuthGuard>{children}</AppAuthGuard>;
}
