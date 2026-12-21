"use client";

import Link from "next/link";
import { useState } from "react";
import { ShieldCheck, SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { usePrivacyConsent } from "@/lib/privacy-consent";

export function PrivacyConsentBanner() {
  const {
    decision,
    optionalAnalyticsEnabled,
    bannerOpen,
    isMinorProtected,
    closePreferences,
    acceptEssentialOnly,
    savePreferences,
  } = usePrivacyConsent();

  const [expanded, setExpanded] = useState(false);
  // Never preselect optional consent checkboxes.
  const [analyticsChecked, setAnalyticsChecked] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!bannerOpen) {
    return null;
  }

  const handleToggleCustomize = () => {
    setAnalyticsChecked(optionalAnalyticsEnabled);
    setExpanded((prev) => !prev);
  };

  const handleEssentialOnly = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await acceptEssentialOnly();
      setExpanded(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCustom = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await savePreferences(isMinorProtected ? false : analyticsChecked);
      setExpanded(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      role="region"
      aria-label="Cookie and privacy preferences"
      className="fixed right-3 bottom-3 left-3 z-50 mx-auto max-w-4xl rounded-lg border border-border bg-surface p-4 shadow-lg sm:right-6 sm:bottom-5 sm:left-6 sm:p-5"
    >
      <div className="flex flex-col gap-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-tint text-primary">
              <ShieldCheck className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Privacy and cookie choices
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                CampusGuard uses strictly necessary HTTP-only cookies for authentication
                and isolated demo sessions. Optional usability tracking stays off unless
                you choose to allow it.{" "}
                <Link href="/privacy" className="font-medium text-primary hover:underline">
                  Privacy notice
                </Link>{" "}
                ·{" "}
                <Link href="/grievance" className="font-medium text-primary hover:underline">
                  Grievance officer
                </Link>
              </p>
            </div>
          </div>

          {decision !== "unset" && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Close privacy choices"
              onClick={closePreferences}
            >
              <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          )}
        </div>

        {expanded && (
          <div className="space-y-2.5 rounded-md border border-border bg-background p-3.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium text-foreground">
                  Strictly necessary security cookies
                </p>
                <p className="text-muted-foreground">
                  Required for rotating sign-in sessions, CSRF/replay safety, and
                  remembering this privacy choice. Always active.
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-primary-tint px-2 py-0.5 font-medium text-primary">
                Always active
              </span>
            </div>

            <div className="border-t border-border pt-2.5">
              {isMinorProtected ? (
                <p className="text-muted-foreground">
                  <span className="font-medium text-foreground">
                    Under-18 protection active:
                  </span>{" "}
                  optional tracking and usability analytics remain disabled automatically.
                </p>
              ) : (
                <label className="flex cursor-pointer items-start gap-2.5 text-muted-foreground">
                  <input
                    id="banner-optional-analytics"
                    type="checkbox"
                    checked={analyticsChecked}
                    onChange={(e) => setAnalyticsChecked(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-border accent-primary"
                  />
                  <span>
                    <span className="font-medium text-foreground">
                      Allow optional usability analytics
                    </span>{" "}
                    (unchecked by default; no third-party advertising trackers are used).
                  </span>
                </label>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={handleToggleCustomize}
          >
            <SlidersHorizontal className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            {expanded ? "Hide options" : "Manage options"}
          </Button>
          {expanded && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => void handleSaveCustom()}
            >
              Save preferences
            </Button>
          )}
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={saving}
            onClick={() => void handleEssentialOnly()}
          >
            Use essential only
          </Button>
        </div>
      </div>
    </aside>
  );
}
