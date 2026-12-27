"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import {
  getReadinessSnapshot,
  getServerReadinessSnapshot,
  initiateInitialReadinessCheck,
  retainReadinessConsumer,
  retryBackendConnection,
  subscribeReadiness,
  type BackendWakeState,
} from "@/lib/api/readiness";

export function formatElapsedTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) {
    return `${secs}s`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export interface UseBackendReadinessOptions {
  /** Trigger one deduplicated session-initial check when the page mounts cleanly. */
  autoCheckOnMount?: boolean;
}

/**
 * Subscribe to the shared backend readiness coordinator without duplicate polling loops.
 */
export function useBackendReadiness(
  options: UseBackendReadinessOptions = {},
): BackendWakeState {
  const autoCheckOnMount = Boolean(options.autoCheckOnMount);
  const snapshot = useSyncExternalStore(
    subscribeReadiness,
    getReadinessSnapshot,
    getServerReadinessSnapshot,
  );

  useEffect(() => {
    const release = retainReadinessConsumer();
    if (autoCheckOnMount) {
      void initiateInitialReadinessCheck();
    }
    return () => {
      release();
    };
  }, [autoCheckOnMount]);

  return snapshot;
}

interface BackendStartupBannerProps {
  /** Optional explicit snapshot override; omit to read the shared readiness coordinator directly. */
  wakeState?: BackendWakeState;
  /** Optional callback triggered after a manual retry connection attempt completes or begins. */
  onRetry?: () => void;
  /** When false (e.g. landing page initial check), stay hidden until wake takes >=1s or hits a transient error. */
  showImmediately?: boolean;
  /** Optional primary headline while connecting (e.g. "Preparing your campus workspace..."). */
  connectingTitle?: string;
  /** Optional secondary guidance while connecting. */
  connectingDescription?: string;
  /** Optional secondary guidance when temporarily unavailable after retries. */
  unavailableDescription?: string;
  /** Optional contextual footer link/action shown when unavailable or connecting during cold start. */
  fallbackAction?: { href: string; label: string };
  /** Optional contextual wording suffix; copy always maintains calm CampusGuard identity. */
  contextLabel?: string;
  className?: string;
}

/**
 * Single unified cold-start connection status component displayed across CampusGuard.
 * Replaces duplicate warning banners, updates elapsed recovery time cleanly up to two
 * minutes, removes itself automatically once ready, and offers manual retry after timeout.
 */
export function BackendStartupBanner({
  wakeState: overrideState,
  onRetry,
  showImmediately = true,
  connectingTitle = "Connecting to CampusGuard",
  connectingDescription = "Our security service is starting. Your first visit may take around a minute.",
  unavailableDescription = "The security service did not finish starting within two minutes. Your entered values remain intact — check your connection and try again.",
  fallbackAction,
  className,
}: BackendStartupBannerProps) {
  const sharedState = useBackendReadiness();
  const wakeState = overrideState ?? sharedState;

  if (wakeState.status === "idle" || wakeState.status === "ready") {
    return null;
  }

  const isConnecting = wakeState.status === "connecting";
  const isOffline = wakeState.status === "offline";

  if (
    !showImmediately &&
    isConnecting &&
    wakeState.attempt <= 1 &&
    wakeState.elapsedSeconds < 1 &&
    wakeState.lastErrorStatus === null
  ) {
    return null;
  }

  const handleManualRetry = () => {
    if (onRetry) {
      onRetry();
      return;
    }
    void retryBackendConnection();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="backend-connection-status"
      data-status={wakeState.status}
      className={cn(
        isConnecting
          ? "rounded-lg border border-primary/25 bg-primary-tint p-4 text-sm text-foreground shadow-sm"
          : "rounded-lg border border-warning/35 bg-warning-subtle p-4 text-sm text-foreground shadow-sm",
        className,
      )}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          {isConnecting ? (
            <Loader2
              className="mt-0.5 size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <RefreshCw
              className="mt-0.5 size-4 shrink-0 text-warning"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-foreground">
                {isConnecting
                  ? connectingTitle
                  : isOffline
                    ? "You appear to be offline"
                    : "Unable to connect to CampusGuard"}
              </p>
              {!isOffline && (
                <span
                  className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
                  data-testid="backend-connection-elapsed"
                >
                  {formatElapsedTime(wakeState.elapsedSeconds)} elapsed
                </span>
              )}
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground">
              {isConnecting
                ? connectingDescription
                : isOffline
                  ? "Internet connectivity is unavailable. Your entered details will be preserved — reconnect and retry."
                  : unavailableDescription}
            </p>

            {fallbackAction && (
              <p className="pt-0.5 text-xs">
                <Link
                  href={fallbackAction.href}
                  className="font-medium text-primary hover:underline"
                >
                  {fallbackAction.label}
                </Link>
              </p>
            )}
          </div>
        </div>

        {!isConnecting && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleManualRetry}
            className="shrink-0"
          >
            <RefreshCw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            Retry connection
          </Button>
        )}
      </div>

      {isConnecting && (
        <div
          aria-hidden="true"
          className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface"
        >
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/75 motion-reduce:w-full motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}
