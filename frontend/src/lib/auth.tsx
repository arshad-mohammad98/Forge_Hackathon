"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { apiFetch, isTransientError, setApiAuthHandlers } from "@/lib/api";
import {
  exitDemoWorkspace,
  getDemoSessionInfo,
  resetDemoWorkspace,
  startDemoSession,
  switchDemoRole,
  type DemoWorkspaceSessionInfo,
} from "@/lib/api/demo";
import {
  ensureBackendReady,
  getReadinessSnapshot,
  getServerReadinessSnapshot,
  markBackendReady,
  retryBackendConnection,
  subscribeReadiness,
  type BackendWakeState,
} from "@/lib/api/readiness";

export type UserRole = "student" | "faculty" | "admin" | "super_admin";
export type AccountStatus =
  | "pending_verification"
  | "pending_approval"
  | "active"
  | "suspended";

export type AuthBootstrapStatus = "checking" | "waking" | "ready" | "unavailable";

export interface AuthUser {
  id: string;
  institution_id: string | null;
  department_id: string | null;
  role: UserRole;
  status: AccountStatus;
  full_name: string;
  email: string;
  email_verified: boolean;
  is_demo?: boolean;
  is_evaluation?: boolean;
  phone: string | null;
  consented_at?: string | null;
  ai_redacted_llm_consent?: boolean;
  optional_analytics_consent?: boolean;
  is_minor?: boolean;
  guardian_consent_confirmed?: boolean;
  consent_withdrawn_at?: string | null;
  last_login_at: string | null;
  created_at: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  isLoading: boolean;
  bootstrapStatus: AuthBootstrapStatus;
  wakeState: BackendWakeState;
  exitRedirectPending: boolean;
  demoWorkspace: DemoWorkspaceSessionInfo | null;
  demoSessionEpoch: number;
  demoTourOpen: boolean;
  demoTourStep: number;
  setDemoTourOpen: (open: boolean) => void;
  setDemoTourStep: (step: number) => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  retryBootstrap: () => Promise<void>;
  startDemo: (
    role: "student" | "faculty" | "admin",
    options?: { startTour?: boolean; idempotencyKey?: string },
  ) => Promise<AuthUser>;
  switchDemoRoleAction: (
    role: "student" | "faculty" | "admin",
  ) => Promise<AuthUser>;
  resetDemoAction: () => Promise<AuthUser>;
  exitDemoAction: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Security rule: keep tokens & demo session state strictly in memory (never localStorage/sessionStorage).
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [exitRedirectPending, setExitRedirectPending] = useState(false);
  const [demoWorkspace, setDemoWorkspace] =
    useState<DemoWorkspaceSessionInfo | null>(null);
  const [demoSessionEpoch, setDemoSessionEpoch] = useState(0);
  const [demoTourOpen, setDemoTourOpen] = useState(false);
  const [demoTourStep, setDemoTourStep] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [bootstrapStatus, setBootstrapStatus] =
    useState<AuthBootstrapStatus>("checking");
  const wakeState = useSyncExternalStore(
    subscribeReadiness,
    getReadinessSnapshot,
    getServerReadinessSnapshot,
  );

  const accessTokenRef = useRef<string | null>(null);
  const wasDemoRef = useRef(false);
  const refreshInFlightRef = useRef<Promise<{
    token: string | null;
    transientError: boolean;
  }> | null>(null);
  const bootstrapInFlightRef = useRef<Promise<void> | null>(null);
  const sessionEpochRef = useRef(0);
  const authRedirectingRef = useRef(false);

  const clearAuthState = useCallback(() => {
    accessTokenRef.current = null;
    setAccessToken(null);
    setUser(null);
    setDemoWorkspace(null);
    setDemoTourOpen(false);
  }, []);

  const syncDemoInfoIfNeeded = useCallback(async (activeUser: AuthUser | null) => {
    if (!activeUser?.is_demo) {
      wasDemoRef.current = false;
      setDemoWorkspace(null);
      return;
    }
    wasDemoRef.current = true;
    try {
      const info = await getDemoSessionInfo();
      setDemoWorkspace(info);
    } catch {
      // Non-fatal if session just ended; getCurrentUser handles expiry.
    }
  }, []);

  const attemptRefreshOnce = useCallback(async (): Promise<{
    token: string | null;
    transientError: boolean;
  }> => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const requestEpoch = sessionEpochRef.current;
    const promise = (async () => {
      try {
        const res = await apiFetch<LoginResponse>("/api/auth/refresh", {
          method: "POST",
          skipAuth: true,
          skipAuthRedirect: true,
        });
        if (sessionEpochRef.current !== requestEpoch) {
          return { token: accessTokenRef.current, transientError: false };
        }
        accessTokenRef.current = res.access_token;
        setAccessToken(res.access_token);
        setUser(res.user);
        wasDemoRef.current = Boolean(res.user.is_demo);
        authRedirectingRef.current = false;
        return { token: res.access_token, transientError: false };
      } catch (err) {
        const transient = isTransientError(err);
        if (!transient && sessionEpochRef.current === requestEpoch) {
          clearAuthState();
        }
        return { token: null, transientError: transient };
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = promise;
    return promise;
  }, [clearAuthState]);

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    const res = await attemptRefreshOnce();
    return res.token;
  }, [attemptRefreshOnce]);

  const handleAuthFailure = useCallback(() => {
    const wasDemo = wasDemoRef.current;
    sessionEpochRef.current += 1;
    clearAuthState();
    wasDemoRef.current = false;
    if (!authRedirectingRef.current) {
      authRedirectingRef.current = true;
      router.replace(wasDemo ? "/demo?expired=1" : "/login");
    }
  }, [clearAuthState, router]);

  const runBootstrapSession = useCallback(async (): Promise<void> => {
    const startEpoch = sessionEpochRef.current;
    setBootstrapStatus("checking");

    let result = await attemptRefreshOnce();
    const isPortalRoute =
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/app");

    if (
      result.transientError &&
      isPortalRoute &&
      sessionEpochRef.current === startEpoch
    ) {
      setBootstrapStatus("waking");
      const ready = await ensureBackendReady({ force: true });
      if (!ready) {
        if (sessionEpochRef.current === startEpoch) {
          setBootstrapStatus("unavailable");
        }
        return;
      }
      result = await attemptRefreshOnce();
      if (result.transientError) {
        if (sessionEpochRef.current === startEpoch) {
          setBootstrapStatus("unavailable");
        }
        return;
      }
    }

    if (result.token && sessionEpochRef.current === startEpoch) {
      markBackendReady();
      try {
        const me = await apiFetch<AuthUser>("/api/auth/me", {
          skipAuthRedirect: true,
        });
        if (sessionEpochRef.current === startEpoch) {
          setUser(me);
          await syncDemoInfoIfNeeded(me);
        }
      } catch (err) {
        if (sessionEpochRef.current === startEpoch) {
          if (!isTransientError(err)) {
            clearAuthState();
          } else if (isPortalRoute) {
            setBootstrapStatus("waking");
            const ready = await ensureBackendReady({ force: true });
            if (!ready && sessionEpochRef.current === startEpoch) {
              setBootstrapStatus("unavailable");
              return;
            }
          }
        }
      }
    }

    if (sessionEpochRef.current === startEpoch) {
      setBootstrapStatus("ready");
    }
  }, [attemptRefreshOnce, clearAuthState, syncDemoInfoIfNeeded]);

  const retryBootstrap = useCallback(async (): Promise<void> => {
    setBootstrapStatus("waking");
    setIsLoading(true);
    try {
      const ok = await retryBackendConnection();
      if (!ok) {
        setBootstrapStatus("unavailable");
        return;
      }
      await runBootstrapSession();
    } finally {
      setIsLoading(false);
    }
  }, [runBootstrapSession]);

  useEffect(() => {
    setApiAuthHandlers({
      getAccessToken: () => accessTokenRef.current,
      refreshAccessToken,
      onAuthFailure: handleAuthFailure,
    });

    if (!bootstrapInFlightRef.current) {
      bootstrapInFlightRef.current = runBootstrapSession();
    }

    let cancelled = false;
    bootstrapInFlightRef.current.finally(() => {
      if (!cancelled) {
        setIsLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [handleAuthFailure, refreshAccessToken, runBootstrapSession]);

  const login = useCallback(
    async (email: string, password: string): Promise<AuthUser> => {
      const res = await apiFetch<LoginResponse>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
        skipAuth: true,
        skipAuthRedirect: true,
      });
      sessionEpochRef.current += 1;
      authRedirectingRef.current = false;
      setExitRedirectPending(false);
      wasDemoRef.current = false;
      accessTokenRef.current = res.access_token;
      setAccessToken(res.access_token);
      setUser(res.user);
      setDemoWorkspace(null);
      setDemoTourOpen(false);
      setBootstrapStatus("ready");
      markBackendReady();
      return res.user;
    },
    [],
  );

  const exitDemoAction = useCallback(async (): Promise<void> => {
    sessionEpochRef.current += 1;
    setExitRedirectPending(true);
    try {
      await exitDemoWorkspace();
    } catch {
      // Clear local demo session cleanly even if the server workspace already expired.
    } finally {
      wasDemoRef.current = false;
      clearAuthState();
      setDemoSessionEpoch((prev) => prev + 1);
      authRedirectingRef.current = false;
      if (typeof window !== "undefined") {
        window.location.replace("/");
      } else {
        router.replace("/");
      }
    }
  }, [clearAuthState, router]);

  const logout = useCallback(async (): Promise<void> => {
    if (wasDemoRef.current) {
      await exitDemoAction();
      return;
    }
    sessionEpochRef.current += 1;
    setExitRedirectPending(true);
    try {
      await apiFetch<{ message: string }>("/api/auth/logout", {
        method: "POST",
        skipAuthRedirect: true,
      });
    } catch {
      // Clear local session even if the refresh cookie was already revoked or expired.
    } finally {
      clearAuthState();
      authRedirectingRef.current = false;
      router.replace("/login");
    }
  }, [clearAuthState, exitDemoAction, router]);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const me = await apiFetch<AuthUser>("/api/auth/me");
      setUser(me);
      await syncDemoInfoIfNeeded(me);
      return me;
    } catch {
      return null;
    }
  }, [syncDemoInfoIfNeeded]);

  const startDemo = useCallback(
    async (
      role: "student" | "faculty" | "admin",
      options: { startTour?: boolean; idempotencyKey?: string } = {},
    ): Promise<AuthUser> => {
      const res = await startDemoSession(role, options.idempotencyKey);
      sessionEpochRef.current += 1;
      authRedirectingRef.current = false;
      setExitRedirectPending(false);
      wasDemoRef.current = true;
      accessTokenRef.current = res.access_token;
      setAccessToken(res.access_token);
      setUser(res.user);
      setDemoWorkspace(res.workspace);
      setDemoSessionEpoch((prev) => prev + 1);
      setBootstrapStatus("ready");
      markBackendReady();
      if (options.startTour) {
        setDemoTourStep(0);
        setDemoTourOpen(true);
      } else {
        setDemoTourOpen(false);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("cybershield:notifications-updated"));
      }
      return res.user;
    },
    [],
  );

  const switchDemoRoleAction = useCallback(
    async (role: "student" | "faculty" | "admin"): Promise<AuthUser> => {
      const res = await switchDemoRole(role);
      sessionEpochRef.current += 1;
      authRedirectingRef.current = false;
      wasDemoRef.current = true;
      accessTokenRef.current = res.access_token;
      setAccessToken(res.access_token);
      setUser(res.user);
      setDemoWorkspace(res.workspace);
      setDemoSessionEpoch((prev) => prev + 1);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("cybershield:notifications-updated"));
      }
      router.replace("/app");
      return res.user;
    },
    [router],
  );

  const resetDemoAction = useCallback(async (): Promise<AuthUser> => {
    const res = await resetDemoWorkspace();
    sessionEpochRef.current += 1;
    authRedirectingRef.current = false;
    wasDemoRef.current = true;
    accessTokenRef.current = res.access_token;
    setAccessToken(res.access_token);
    setUser(res.user);
    setDemoWorkspace(res.workspace);
    setDemoSessionEpoch((prev) => prev + 1);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("cybershield:notifications-updated"));
    }
    router.replace("/app");
    return res.user;
  }, [router]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      isLoading,
      bootstrapStatus,
      wakeState,
      exitRedirectPending,
      demoWorkspace,
      demoSessionEpoch,
      demoTourOpen,
      demoTourStep,
      setDemoTourOpen,
      setDemoTourStep,
      login,
      logout,
      refreshUser,
      retryBootstrap,
      startDemo,
      switchDemoRoleAction,
      resetDemoAction,
      exitDemoAction,
    }),
    [
      user,
      accessToken,
      isLoading,
      bootstrapStatus,
      wakeState,
      exitRedirectPending,
      demoWorkspace,
      demoSessionEpoch,
      demoTourOpen,
      demoTourStep,
      login,
      logout,
      refreshUser,
      retryBootstrap,
      startDemo,
      switchDemoRoleAction,
      resetDemoAction,
      exitDemoAction,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return ctx;
}
