"use client";

import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { BackendWakeState } from "@/lib/api/readiness";

interface BackendStartupBannerProps {
  wakeState: BackendWakeState;
  onRetry: () => void;
  contextLabel?: string;
}

/**
 * Calm, non-technical status banner displayed only when the backend needs
 * cold-start wake-up time after inactivity on free hosting.
 */
export function BackendStartupBanner({
  wakeState,
  onRetry,
  contextLabel = "security service",
}: BackendStartupBannerProps) {
  if (wakeState.status === "idle" || wakeState.status === "ready") {
    return null;
  }

  const isWaking = wakeState.status === "waking";
  const progressPct = isWaking
    ? Math.min(100, Math.round((wakeState.attempt / wakeState.maxAttempts) * 100))
    : 100;

  return (
    <div
      role="status"
      aria-live="polite"
      className={
        isWaking
          ? "rounded-md border border-primary/25 bg-primary-tint p-3.5 text-sm text-foreground"
          : "rounded-md border border-warning/30 bg-warning-subtle p-3.5 text-sm text-foreground"
      }
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <p className="font-medium text-foreground">
            {isWaking
              ? `Starting ${contextLabel}`
              : `${contextLabel.charAt(0).toUpperCase() + contextLabel.slice(1)} is taking longer than expected`}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {isWaking
              ? `Free hosting puts inactive servers to sleep and can take 20 to 40 seconds to wake up. Checking readiness (attempt ${wakeState.attempt} of ${wakeState.maxAttempts})...`
              : "The server may still be initializing. Wait a few seconds and retry without refreshing the form."}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isWaking}
          onClick={onRetry}
          className="shrink-0"
        >
          <RefreshCw className="size-3.5" strokeWidth={1.5} />
          {isWaking ? "Checking..." : "Retry connection"}
        </Button>
      </div>

      {isWaking && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
    </div>
  );
}
