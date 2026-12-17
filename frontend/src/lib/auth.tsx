"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { apiFetch, isTransientError, setApiAuthHandlers } from "@/lib/api";
import {
  INITIAL_WAKE_STATE,
  waitForBackendReady,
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
  phone: string | null;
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
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  retryBootstrap: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Security rule: keep the access token strictly in memory (never localStorage or sessionStorage).
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [bootstrapStatus, setBootstrapStatus] =
    useState<AuthBootstrapStatus>("checking");
  const [wakeState, setWakeState] =
    useState<BackendWakeState>(INITIAL_WAKE_STATE);

  const accessTokenRef = useRef<string | null>(null);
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
    sessionEpochRef.current += 1;
    clearAuthState();
    if (!authRedirectingRef.current) {
      authRedirectingRef.current = true;
      router.replace("/login");
    }
  }, [clearAuthState, router]);

  const runBootstrapSession = useCallback(async (): Promise<void> => {
    const startEpoch = sessionEpochRef.current;
    setBootstrapStatus("checking");
    setWakeState(INITIAL_WAKE_STATE);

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
      const ready = await waitForBackendReady({
        onProgress: (state) => {
          if (sessionEpochRef.current === startEpoch) {
            setWakeState(state);
          }
        },
      });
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
      try {
        const me = await apiFetch<AuthUser>("/api/auth/me", {
          skipAuthRedirect: true,
        });
        if (sessionEpochRef.current === startEpoch) {
          setUser(me);
        }
      } catch (err) {
        if (sessionEpochRef.current === startEpoch && !isTransientError(err)) {
          clearAuthState();
        }
      }
    }

    if (sessionEpochRef.current === startEpoch) {
      setBootstrapStatus("ready");
      setWakeState(INITIAL_WAKE_STATE);
    }
  }, [attemptRefreshOnce, clearAuthState]);

  const retryBootstrap = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    try {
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
      accessTokenRef.current = res.access_token;
      setAccessToken(res.access_token);
      setUser(res.user);
      setBootstrapStatus("ready");
      setWakeState(INITIAL_WAKE_STATE);
      return res.user;
    },
    []
  );

  const logout = useCallback(async (): Promise<void> => {
    sessionEpochRef.current += 1;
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
  }, [clearAuthState, router]);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const me = await apiFetch<AuthUser>("/api/auth/me");
      setUser(me);
      return me;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      isLoading,
      bootstrapStatus,
      wakeState,
      login,
      logout,
      refreshUser,
      retryBootstrap,
    }),
    [
      user,
      accessToken,
      isLoading,
      bootstrapStatus,
      wakeState,
      login,
      logout,
      refreshUser,
      retryBootstrap,
    ]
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
