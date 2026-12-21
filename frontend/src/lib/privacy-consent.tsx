"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { updateMyConsents } from "@/lib/api/privacy";
import { useAuth } from "@/lib/auth";

export type TrackingConsentDecision = "unset" | "essential_only" | "custom";

interface StoredConsentPreference {
  decision: TrackingConsentDecision;
  optionalAnalytics: boolean;
  updatedAt: string;
}

const PREF_COOKIE_NAME = "cg_privacy_pref";

interface PrivacyConsentContextValue {
  decision: TrackingConsentDecision;
  optionalAnalyticsEnabled: boolean;
  bannerOpen: boolean;
  isMinorProtected: boolean;
  openPreferences: () => void;
  closePreferences: () => void;
  savePreferences: (optionalAnalytics: boolean) => Promise<void>;
  acceptEssentialOnly: () => Promise<void>;
}

const PrivacyConsentContext = createContext<PrivacyConsentContextValue | null>(
  null,
);

function readConsentCookie(): StoredConsentPreference | null {
  if (typeof document === "undefined") return null;
  const pairs = document.cookie ? document.cookie.split(";") : [];
  for (const raw of pairs) {
    const [key, ...rest] = raw.trim().split("=");
    if (key === PREF_COOKIE_NAME) {
      try {
        const parsed = JSON.parse(decodeURIComponent(rest.join("="))) as Partial<
          StoredConsentPreference
        >;
        if (
          parsed.decision === "essential_only" ||
          parsed.decision === "custom"
        ) {
          return {
            decision: parsed.decision,
            optionalAnalytics: Boolean(parsed.optionalAnalytics),
            updatedAt: parsed.updatedAt || new Date().toISOString(),
          };
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function writeConsentCookie(pref: StoredConsentPreference): void {
  if (typeof document === "undefined") return;
  const encoded = encodeURIComponent(JSON.stringify(pref));
  const maxAgeSeconds = 180 * 24 * 60 * 60;
  const secureFlag =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${PREF_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secureFlag}`;
}

export function PrivacyConsentProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isMinorProtected = Boolean(user?.is_minor);

  const [decision, setDecision] = useState<TrackingConsentDecision>("unset");
  const [optionalAnalytics, setOptionalAnalytics] = useState(false);
  const [bannerOpen, setBannerOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const stored = readConsentCookie();
      if (stored) {
        setDecision(stored.decision);
        setOptionalAnalytics(isMinorProtected ? false : stored.optionalAnalytics);
        setBannerOpen(false);
      } else {
        setDecision("unset");
        setOptionalAnalytics(false);
        setBannerOpen(true);
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [isMinorProtected]);

  // Synchronize authenticated server consent truth cleanly so under-18 or
  // withdrawn accounts never keep optional tracking enabled locally.
  const serverOptionalAnalytics = user?.optional_analytics_consent;
  const effectiveOptionalAnalytics = useMemo(() => {
    if (!hydrated || isMinorProtected) {
      return false;
    }
    if (user && typeof serverOptionalAnalytics === "boolean") {
      return serverOptionalAnalytics;
    }
    return optionalAnalytics;
  }, [hydrated, isMinorProtected, user, serverOptionalAnalytics, optionalAnalytics]);

  const persistPreference = useCallback(
    async (nextOptionalAnalytics: boolean, nextDecision: TrackingConsentDecision) => {
      const clampedAnalytics = isMinorProtected ? false : nextOptionalAnalytics;
      const payload: StoredConsentPreference = {
        decision: nextDecision,
        optionalAnalytics: clampedAnalytics,
        updatedAt: new Date().toISOString(),
      };
      setDecision(nextDecision);
      setOptionalAnalytics(clampedAnalytics);
      setBannerOpen(false);
      writeConsentCookie(payload);

      if (user && !isMinorProtected) {
        try {
          await updateMyConsents({
            optional_analytics_consent: clampedAnalytics,
            source: "consent_banner",
          });
        } catch {
          // Non-fatal if session expired mid-request; cookie holds local choice.
        }
      }
    },
    [isMinorProtected, user],
  );

  const acceptEssentialOnly = useCallback(async () => {
    await persistPreference(false, "essential_only");
  }, [persistPreference]);

  const savePreferences = useCallback(
    async (nextOptionalAnalytics: boolean) => {
      await persistPreference(nextOptionalAnalytics, "custom");
    },
    [persistPreference],
  );

  const openPreferences = useCallback(() => {
    setBannerOpen(true);
  }, []);

  const closePreferences = useCallback(() => {
    if (decision !== "unset") {
      setBannerOpen(false);
    }
  }, [decision]);

  const value = useMemo<PrivacyConsentContextValue>(
    () => ({
      decision,
      optionalAnalyticsEnabled: effectiveOptionalAnalytics,
      bannerOpen: hydrated && bannerOpen,
      isMinorProtected,
      openPreferences,
      closePreferences,
      savePreferences,
      acceptEssentialOnly,
    }),
    [
      decision,
      effectiveOptionalAnalytics,
      hydrated,
      bannerOpen,
      isMinorProtected,
      openPreferences,
      closePreferences,
      savePreferences,
      acceptEssentialOnly,
    ],
  );

  return (
    <PrivacyConsentContext.Provider value={value}>
      {children}
    </PrivacyConsentContext.Provider>
  );
}

export function usePrivacyConsent(): PrivacyConsentContextValue {
  const ctx = useContext(PrivacyConsentContext);
  if (!ctx) {
    throw new Error(
      "usePrivacyConsent must be used inside a PrivacyConsentProvider",
    );
  }
  return ctx;
}
