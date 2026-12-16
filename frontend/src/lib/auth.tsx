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
import { apiFetch, setApiAuthHandlers } from "@/lib/api";

export type UserRole = "student" | "faculty" | "admin" | "super_admin";
export type AccountStatus =
  | "pending_verification"
  | "pending_approval"
  | "active"
  | "suspended";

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
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Security rule: keep the access token strictly in memory (never localStorage or sessionStorage).
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const accessTokenRef = useRef<string | null>(null);
  const refreshInFlightRef = useRef<Promise<string | null> | null>(null);
  const bootstrapInFlightRef = useRef<Promise<void> | null>(null);
  const sessionEpochRef = useRef(0);
  const authRedirectingRef = useRef(false);

  const clearAuthState = useCallback(() => {
    accessTokenRef.current = null;
    setAccessToken(null);
    setUser(null);
  }, []);

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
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
          return accessTokenRef.current;
        }
        accessTokenRef.current = res.access_token;
        setAccessToken(res.access_token);
        setUser(res.user);
        authRedirectingRef.current = false;
        return res.access_token;
      } catch {
        if (sessionEpochRef.current === requestEpoch) {
          clearAuthState();
        }
        return null;
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = promise;
    return promise;
  }, [clearAuthState]);

  const handleAuthFailure = useCallback(() => {
    sessionEpochRef.current += 1;
    clearAuthState();
    if (!authRedirectingRef.current) {
      authRedirectingRef.current = true;
      router.replace("/login");
    }
  }, [clearAuthState, router]);

  useEffect(() => {
    setApiAuthHandlers({
      getAccessToken: () => accessTokenRef.current,
      refreshAccessToken,
      onAuthFailure: handleAuthFailure,
    });

    if (!bootstrapInFlightRef.current) {
      const startEpoch = sessionEpochRef.current;
      bootstrapInFlightRef.current = (async () => {
        const token = await refreshAccessToken();
        if (token && sessionEpochRef.current === startEpoch) {
          try {
            const me = await apiFetch<AuthUser>("/api/auth/me", {
              skipAuthRedirect: true,
            });
            if (sessionEpochRef.current === startEpoch) {
              setUser(me);
            }
          } catch {
            if (sessionEpochRef.current === startEpoch) {
              clearAuthState();
            }
          }
        }
      })();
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
  }, [clearAuthState, handleAuthFailure, refreshAccessToken]);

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
      login,
      logout,
      refreshUser,
    }),
    [user, accessToken, isLoading, login, logout, refreshUser]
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
