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
  cancelBackendReadiness,
  ensureBackendReady,
  getReadinessSnapshot,
  getServerReadinessSnapshot,
  markBackendReady,
  retryBackendConnection,
  subscribeReadiness,
  type BackendWakeState,
} from "@/lib/api/readiness";
import {
  LogoutController,
  type LogoutStatus,
} from "@/lib/logout-controller";
import {
  clearSessionReadCache,
  setSessionReadCacheScope,
} from "@/lib/api/session-cache";

export type { LogoutStatus } from "@/lib/logout-controller";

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
  logoutStatus: LogoutStatus;
  logoutError: string | null;
  demoWorkspace: DemoWorkspaceSessionInfo | null;
  demoSessionEpoch: number;
  demoTourOpen: boolean;
  demoTourStep: number;
  setDemoTourOpen: (open: boolean) => void;
  setDemoTourStep: (step: number) => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  retryLogout: () => Promise<void>;
  completeLocalSignOut: () => void;
  getSessionSignal: () => AbortSignal;
  refreshUser: () => Promise<AuthUser | null>;
  retryBootstrap: () => Promise<void>;
  startDemo: (
    role: "student" | "faculty" | "admin",
    options?: { startTour?: boolean; idempotencyKey?: string },
  ) => Promise<AuthUser>;
  switchToDemoFromAuthenticated: (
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

const AUTH_SYNC_CHANNEL = "campusguard_auth_sync";

function buildSessionScope(u: AuthUser, epoch: number): string {
  return `${u.id}:${u.role}:${u.institution_id ?? "none"}:${epoch}`;
}

async function runWithRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  if (
    typeof navigator !== "undefined" &&
    "locks" in navigator &&
    typeof navigator.locks?.request === "function"
  ) {
    return navigator.locks.request("campusguard_auth_refresh", task);
  }
  return task();
}

function broadcastAuthEvent(event: "signed_out" | "session_changed"): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return;
  }
  try {
    const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
    channel.postMessage({ type: event, ts: Date.now() });
    channel.close();
  } catch {
    // Non-fatal in constrained browser contexts.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Security rule: keep tokens & demo session state strictly in memory (never localStorage/sessionStorage).
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [exitRedirectPending, setExitRedirectPending] = useState(false);
  const [logoutStatus, setLogoutStatus] = useState<LogoutStatus>("idle");
  const [logoutError, setLogoutError] = useState<string | null>(null);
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
  const [logoutController] = useState(() => new LogoutController());

  const getSessionSignal = useCallback((): AbortSignal => {
    return logoutController.getSessionSignal();
  }, [logoutController]);

  const clearAuthState = useCallback(() => {
    accessTokenRef.current = null;
    wasDemoRef.current = false;
    clearSessionReadCache();
    setSessionReadCacheScope("anon");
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
        const res = await runWithRefreshLock(() =>
          apiFetch<LoginResponse>("/api/auth/refresh", {
            method: "POST",
            skipAuth: true,
            skipAuthRedirect: true,
          }),
        );
        if (sessionEpochRef.current !== requestEpoch) {
          return { token: accessTokenRef.current, transientError: false };
        }
        logoutController.resetForNewSession();
        setLogoutStatus("idle");
        setLogoutError(null);
        setExitRedirectPending(false);
        accessTokenRef.current = res.access_token;
        setSessionReadCacheScope(buildSessionScope(res.user, requestEpoch));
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
  }, [clearAuthState, logoutController]);

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    const res = await attemptRefreshOnce();
    return res.token;
  }, [attemptRefreshOnce]);

  const handleAuthFailure = useCallback(() => {
    const wasDemo = wasDemoRef.current;
    sessionEpochRef.current += 1;
    logoutController.abortActiveRequests();
    cancelBackendReadiness();
    clearAuthState();
    wasDemoRef.current = false;
    if (!authRedirectingRef.current) {
      authRedirectingRef.current = true;
      router.replace(wasDemo ? "/demo?expired=1" : "/login");
    }
  }, [clearAuthState, logoutController, router]);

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
            if (!ready) {
              if (sessionEpochRef.current === startEpoch) {
                setBootstrapStatus("unavailable");
              }
              return;
            }
            try {
              const retriedMe = await apiFetch<AuthUser>("/api/auth/me", {
                skipAuthRedirect: true,
              });
              if (sessionEpochRef.current === startEpoch) {
                setSessionReadCacheScope(buildSessionScope(retriedMe, startEpoch));
                setUser(retriedMe);
                await syncDemoInfoIfNeeded(retriedMe);
              }
            } catch (retryErr) {
              if (sessionEpochRef.current === startEpoch) {
                if (!isTransientError(retryErr)) {
                  clearAuthState();
                } else {
                  setBootstrapStatus("unavailable");
                  return;
                }
              }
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
      getSessionSignal,
    });

    const onPageShow = (event: PageTransitionEvent) => {
      if (
        event.persisted &&
        typeof window !== "undefined" &&
        window.location.pathname.startsWith("/app") &&
        !accessTokenRef.current
      ) {
        sessionEpochRef.current += 1;
        void runBootstrapSession();
      }
    };
    let syncChannel: BroadcastChannel | null = null;
    if (typeof window !== "undefined") {
      window.addEventListener("pageshow", onPageShow);
      if (typeof BroadcastChannel !== "undefined") {
        try {
          syncChannel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
          syncChannel.onmessage = (msg) => {
            const eventType = msg?.data?.type;
            if (eventType === "signed_out") {
              sessionEpochRef.current += 1;
              logoutController.abortActiveRequests();
              clearAuthState();
            } else if (eventType === "session_changed") {
              clearSessionReadCache();
              if (window.location.pathname.startsWith("/app")) {
                sessionEpochRef.current += 1;
                void runBootstrapSession();
              }
            }
          };
        } catch {
          syncChannel = null;
        }
      }
    }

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
      if (typeof window !== "undefined") {
        window.removeEventListener("pageshow", onPageShow);
      }
      syncChannel?.close();
    };
  }, [
    clearAuthState,
    getSessionSignal,
    handleAuthFailure,
    logoutController,
    refreshAccessToken,
    runBootstrapSession,
  ]);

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
      logoutController.resetForNewSession();
      setLogoutStatus("idle");
      setLogoutError(null);
      setExitRedirectPending(false);
      wasDemoRef.current = false;
      accessTokenRef.current = res.access_token;
      setSessionReadCacheScope(buildSessionScope(res.user, sessionEpochRef.current));
      setAccessToken(res.access_token);
      setUser(res.user);
      setDemoWorkspace(null);
      setDemoTourOpen(false);
      setBootstrapStatus("ready");
      markBackendReady();
      broadcastAuthEvent("session_changed");
      return res.user;
    },
    [logoutController],
  );

  const navigateHomeAfterSignOut = useCallback(() => {
    setDemoSessionEpoch((prev) => prev + 1);
    authRedirectingRef.current = false;
    if (typeof window !== "undefined") {
      window.location.replace("/");
    } else {
      router.replace("/");
    }
  }, [router]);

  const exitDemoAction = useCallback(async (): Promise<void> => {
    sessionEpochRef.current += 1;
    setExitRedirectPending(true);
    await logoutController.execute({
      requestRevoke: async () => {
        try {
          await exitDemoWorkspace();
        } catch (err) {
          if (
            err &&
            typeof err === "object" &&
            "status" in err &&
            (err.status === 401 || err.status === 404)
          ) {
            return;
          }
          throw err;
        }
      },
      onCancelReadiness: cancelBackendReadiness,
      onClearClientState: () => {
        clearAuthState();
        broadcastAuthEvent("signed_out");
      },
      onRedirectHome: navigateHomeAfterSignOut,
      onStateChange: (snap) => {
        setLogoutStatus(snap.status);
        setLogoutError(snap.error);
        if (snap.status === "error") {
          setExitRedirectPending(false);
        }
      },
    });
  }, [clearAuthState, logoutController, navigateHomeAfterSignOut]);

  const logout = useCallback(async (): Promise<void> => {
    if (wasDemoRef.current) {
      await exitDemoAction();
      return;
    }
    sessionEpochRef.current += 1;
    setExitRedirectPending(true);
    await logoutController.execute({
      requestRevoke: async () => {
        await apiFetch<{ message: string }>("/api/auth/logout", {
          method: "POST",
          skipAuth: true,
          skipAuthRedirect: true,
          timeoutMs: 5_000,
        });
      },
      onCancelReadiness: cancelBackendReadiness,
      onClearClientState: () => {
        clearAuthState();
        broadcastAuthEvent("signed_out");
      },
      onRedirectHome: navigateHomeAfterSignOut,
      onStateChange: (snap) => {
        setLogoutStatus(snap.status);
        setLogoutError(snap.error);
        if (snap.status === "error") {
          setExitRedirectPending(false);
        }
      },
    });
  }, [clearAuthState, exitDemoAction, logoutController, navigateHomeAfterSignOut]);

  const retryLogout = useCallback(async (): Promise<void> => {
    await logout();
  }, [logout]);

  const completeLocalSignOut = useCallback((): void => {
    sessionEpochRef.current += 1;
    logoutController.forceLocalClear({
      onCancelReadiness: cancelBackendReadiness,
      onClearClientState: clearAuthState,
      onRedirectHome: navigateHomeAfterSignOut,
      onStateChange: (snap) => {
        setLogoutStatus(snap.status);
        setLogoutError(snap.error);
        setExitRedirectPending(false);
      },
    });
  }, [clearAuthState, logoutController, navigateHomeAfterSignOut]);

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
      logoutController.resetForNewSession();
      setLogoutStatus("idle");
      setLogoutError(null);
      setExitRedirectPending(false);
      wasDemoRef.current = true;
      accessTokenRef.current = res.access_token;
      setSessionReadCacheScope(buildSessionScope(res.user, sessionEpochRef.current));
      setAccessToken(res.access_token);
      setUser(res.user);
      setDemoWorkspace(res.workspace);
      setDemoSessionEpoch((prev) => prev + 1);
      setBootstrapStatus("ready");
      markBackendReady();
      broadcastAuthEvent("session_changed");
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
    [logoutController],
  );

  const switchToDemoFromAuthenticated = useCallback(
    async (
      role: "student" | "faculty" | "admin",
      options: { startTour?: boolean; idempotencyKey?: string } = {},
    ): Promise<AuthUser> => {
      sessionEpochRef.current += 1;
      logoutController.abortActiveRequests();
      cancelBackendReadiness();
      if (!wasDemoRef.current) {
        try {
          await apiFetch<{ message: string }>("/api/auth/logout", {
            method: "POST",
            skipAuth: true,
            skipAuthRedirect: true,
            timeoutMs: 8_000,
          });
        } catch {
          // Proceed carefully only after clearing memory state if server session was absent.
        }
      }
      clearAuthState();
      const started = await startDemo(role, options);
      router.replace("/app");
      return started;
    },
    [clearAuthState, logoutController, router, startDemo],
  );

  const switchDemoRoleAction = useCallback(
    async (role: "student" | "faculty" | "admin"): Promise<AuthUser> => {
      logoutController.abortActiveRequests();
      const res = await switchDemoRole(role);
      sessionEpochRef.current += 1;
      authRedirectingRef.current = false;
      logoutController.resetForNewSession();
      wasDemoRef.current = true;
      accessTokenRef.current = res.access_token;
      setSessionReadCacheScope(buildSessionScope(res.user, sessionEpochRef.current));
      setAccessToken(res.access_token);
      setUser(res.user);
      setDemoWorkspace(res.workspace);
      setDemoSessionEpoch((prev) => prev + 1);
      broadcastAuthEvent("session_changed");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("cybershield:notifications-updated"));
      }
      router.replace("/app");
      return res.user;
    },
    [logoutController, router],
  );

  const resetDemoAction = useCallback(async (): Promise<AuthUser> => {
    logoutController.abortActiveRequests();
    const res = await resetDemoWorkspace();
    sessionEpochRef.current += 1;
    authRedirectingRef.current = false;
    logoutController.resetForNewSession();
    accessTokenRef.current = res.access_token;
    setSessionReadCacheScope(buildSessionScope(res.user, sessionEpochRef.current));
    setAccessToken(res.access_token);
    setUser(res.user);
    setDemoWorkspace(res.workspace);
    setDemoSessionEpoch((prev) => prev + 1);
    broadcastAuthEvent("session_changed");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("cybershield:notifications-updated"));
    }
    router.replace("/app");
    return res.user;
  }, [logoutController, router]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      isLoading,
      bootstrapStatus,
      wakeState,
      exitRedirectPending,
      logoutStatus,
      logoutError,
      demoWorkspace,
      demoSessionEpoch,
      demoTourOpen,
      demoTourStep,
      setDemoTourOpen,
      setDemoTourStep,
      login,
      logout,
      retryLogout,
      completeLocalSignOut,
      getSessionSignal,
      refreshUser,
      retryBootstrap,
      startDemo,
      switchToDemoFromAuthenticated,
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
      logoutStatus,
      logoutError,
      demoWorkspace,
      demoSessionEpoch,
      demoTourOpen,
      demoTourStep,
      login,
      logout,
      retryLogout,
      completeLocalSignOut,
      getSessionSignal,
      refreshUser,
      retryBootstrap,
      startDemo,
      switchToDemoFromAuthenticated,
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
