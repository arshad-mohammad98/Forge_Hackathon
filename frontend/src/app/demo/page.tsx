"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  GraduationCap,
  Shield,
  ShieldAlert,
} from "lucide-react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import { MotionReveal } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ApiError,
  getExplicitServerDetail,
  isTransientError,
} from "@/lib/api";
import { type DemoConfigResponse, getDemoConfig } from "@/lib/api/demo";
import {
  ensureBackendReady,
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";
import { BRAND_NAME } from "@/lib/brand";
import { type PaletteTone } from "@/lib/motion";

type DemoRoleChoice = "student" | "faculty" | "admin";

interface RoleCardSpec {
  role: DemoRoleChoice;
  title: string;
  description: string;
  features: readonly string[];
  accent: PaletteTone;
  iconBg: string;
  iconText: string;
  icon: typeof GraduationCap;
}

const ROLE_CARDS: readonly RoleCardSpec[] = [
  {
    role: "student",
    title: "Explore as Student",
    description:
      "Scan suspicious messages, report security incidents and track investigation progress.",
    features: [
      "AI content scanner",
      "Incident reporting",
      "Awareness lessons & quizzes",
      "My reports",
      "Notifications",
    ],
    accent: "blue",
    iconBg: "bg-primary-tint",
    iconText: "text-primary",
    icon: GraduationCap,
  },
  {
    role: "faculty",
    title: "Explore as Faculty",
    description:
      "Understand departmental security activity and report potential threats.",
    features: [
      "Department overview & insights",
      "Incident reporting",
      "AI content scanner",
      "Awareness learning hub",
    ],
    accent: "teal",
    iconBg: "bg-teal-tint",
    iconText: "text-teal",
    icon: BookOpen,
  },
  {
    role: "admin",
    title: "Explore as Administrator",
    description:
      "Investigate campus-wide incidents, review AI findings and manage security responses.",
    features: [
      "Security dashboard & analytics",
      "Predictive intelligence (M9)",
      "Awareness participation analytics",
      "Campus Digital Twin (M8)",
      "Threat Graph & AI Analyst",
    ],
    accent: "coral",
    iconBg: "bg-coral-tint",
    iconText: "text-coral",
    icon: ShieldAlert,
  },
];

function createClientClickKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function DemoExpiredParamSync({
  onExpired,
}: {
  onExpired: (expired: boolean) => void;
}) {
  const searchParams = useSearchParams();
  const expired = searchParams.get("expired") === "1";

  useEffect(() => {
    onExpired(expired);
  }, [expired, onExpired]);

  return null;
}

function DemoSelectionContent() {
  const router = useRouter();
  const [expiredNotice, setExpiredNotice] = useState(false);

  const {
    user,
    logout,
    logoutStatus,
    logoutError,
    completeLocalSignOut,
    startDemo,
    switchToDemoFromAuthenticated,
  } = useAuth();

  const [config, setConfig] = useState<DemoConfigResponse | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const wakeState = useBackendReadiness({ autoCheckOnMount: false });

  const [startWithTour, setStartWithTour] = useState(true);
  const [startingRole, setStartingRole] = useState<DemoRoleChoice | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigError(null);
    try {
      const cfg = await fetchWithColdStartRecovery(() => getDemoConfig());
      setConfig(cfg);
    } catch (err) {
      if (!isTransientError(err)) {
        setConfigError(
          err instanceof ApiError
            ? err.detail
            : "Unable to check live demo availability right now.",
        );
      }
    } finally {
      setConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchWithColdStartRecovery(() => getDemoConfig(controller.signal), {
      signal: controller.signal,
    })
      .then((cfg) => {
        if (!active) return;
        setConfig(cfg);
        setConfigError(null);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        if (!isTransientError(err)) {
          setConfigError(
            err instanceof ApiError
              ? err.detail
              : "Unable to check live demo availability right now.",
          );
        }
      })
      .finally(() => {
        if (active) setConfigLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (config || configLoading || wakeState.status !== "ready") {
      return;
    }
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => getDemoConfig(controller.signal), {
      signal: controller.signal,
    })
      .then((cfg) => {
        if (!active) return;
        setConfig(cfg);
        setConfigError(null);
      })
      .catch(() => {
        // Non-fatal; existing error banner & Retry control handle recovery.
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [config, configLoading, wakeState.status]);

  useEffect(() => {
    const onOnline = () => {
      if (
        wakeState.status === "offline" ||
        wakeState.status === "unavailable" ||
        configError
      ) {
        void retryBackendConnection().then((ok) => {
          if (ok) void loadConfig();
        });
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [configError, loadConfig, wakeState.status]);

  const handleStartRole = async (role: DemoRoleChoice) => {
    if (startingRole !== null) return;
    setStartError(null);
    setStartingRole(role);
    try {
      if (wakeState.status !== "ready") {
        const ready = await ensureBackendReady();
        if (!ready) {
          return;
        }
      }
      if (!config) {
        const cfg = await getDemoConfig();
        setConfig(cfg);
        if (!cfg.enabled) {
          return;
        }
      }
      if (user && !user.is_demo) {
        await switchToDemoFromAuthenticated(role, {
          startTour: startWithTour,
          idempotencyKey: createClientClickKey(),
        });
        return;
      }
      await startDemo(role, {
        startTour: startWithTour,
        idempotencyKey: createClientClickKey(),
      });
      router.replace("/app");
    } catch (err) {
      const explicitDetail = getExplicitServerDetail(err);
      if (err instanceof ApiError && err.status === 503 && explicitDetail) {
        setStartError(explicitDetail);
      } else if (isTransientError(err)) {
        // Never auto-replay POST /api/demo/start; show only unified connection status.
        setStartError(null);
        void ensureBackendReady({ force: true });
      } else if (err instanceof ApiError) {
        setStartError(err.detail);
      } else {
        setStartError(
          "Unable to initialize your isolated demo workspace right now. Please retry.",
        );
      }
    } finally {
      setStartingRole(null);
    }
  };

  const realSignedInUser = user && !user.is_demo ? user : null;
  const activeDemoUser = user?.is_demo ? user : null;

  return (
    <div className="min-h-screen bg-background">
      <Suspense fallback={null}>
        <DemoExpiredParamSync onExpired={setExpiredNotice} />
      </Suspense>
      <LandingNavbar />

      <main className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:py-16">
        <MotionReveal className="max-w-3xl space-y-4">
          <Badge variant="secondary" className="gap-1.5">
            <Shield className="size-3.5 text-primary" strokeWidth={1.6} aria-hidden="true" />
            Interactive judge environment
          </Badge>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Explore {BRAND_NAME} with sample campus security data
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground">
            Choose a campus persona to enter an isolated synthetic workspace
            for CampusGuard Demo University. No personal email, password, OTP, or
            manual approval is required.
          </p>
        </MotionReveal>

        <div className="mt-6 space-y-3">
          <BackendStartupBanner
            wakeState={wakeState}
            showImmediately={Boolean(startingRole)}
            connectingTitle={
              startingRole
                ? "Preparing your campus workspace..."
                : "Preparing CampusGuard..."
            }
            connectingDescription="The security service is starting. Your first visit may take around a minute."
            onRetry={() => {
              void retryBackendConnection().then((ok) => {
                if (ok) void loadConfig();
              });
            }}
          />

          {expiredNotice && (
            <div
              role="status"
              className="rounded-md border border-warning/30 bg-warning-subtle px-4 py-3 text-sm text-foreground"
            >
              Your previous demo workspace session expired or ended. Choose any
              role below to launch a fresh workspace.
            </div>
          )}

          {configError &&
            wakeState.status !== "connecting" &&
            wakeState.status !== "offline" &&
            wakeState.status !== "unavailable" && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-danger"
            >
              <span>{configError}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void loadConfig()}
              >
                Retry
              </Button>
            </div>
          )}

          {realSignedInUser && (
            <div
              role="status"
              className="flex flex-col justify-between gap-3 rounded-md border border-primary/25 bg-primary-tint px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center"
            >
              <div>
                <p className="font-medium">
                  Signed in as {realSignedInUser.full_name} ({realSignedInUser.email})
                </p>
                <p className="text-xs text-muted-foreground">
                  Selecting any demo role below will sign out of your current
                  institutional session and open an isolated demo workspace, or
                  you can return to your portal.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href={
                    realSignedInUser.role === "super_admin"
                      ? "/app/users"
                      : "/app"
                  }
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Open my portal
                </Link>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={logoutStatus === "signing_out"}
                  onClick={() => void logout()}
                >
                  {logoutStatus === "signing_out" ? "Signing out..." : "Sign out"}
                </Button>
              </div>
              {logoutStatus === "error" && logoutError && (
                <div className="mt-2 w-full rounded-md border border-danger/30 bg-danger-subtle p-2.5 text-xs text-danger">
                  <p>{logoutError}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={completeLocalSignOut}
                  >
                    Clear browser session
                  </Button>
                </div>
              )}
            </div>
          )}

          {activeDemoUser && (
            <div
              role="status"
              className="flex flex-col justify-between gap-3 rounded-md border border-border bg-surface px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center"
            >
              <span>
                You already have an active isolated demo session ({activeDemoUser.role}).
                Selecting a role below resumes your workspace as that persona.
              </span>
              <Link
                href="/app"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Return to demo portal
              </Link>
            </div>
          )}
        </div>

        {!configLoading && config && !config.enabled ? (
          <Card className="mt-8 max-w-2xl">
            <CardHeader className="border-b border-border">
              <CardTitle>Live demo is currently disabled</CardTitle>
              <CardDescription>
                Interactive demo access is disabled by server configuration
                (DEMO_MODE_ENABLED=false).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-sm text-muted-foreground">
              <p>
                Use your institutional credentials to sign in, or create a new
                student, faculty, or invited administrator account.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href="/login" className={buttonVariants({ variant: "default" })}>
                  Sign in
                </Link>
                <Link href="/register" className={buttonVariants({ variant: "outline" })}>
                  Create account
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 shadow-sm">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={startWithTour}
                  onChange={(e) => setStartWithTour(e.target.checked)}
                  className="size-4 rounded border-border accent-primary"
                />
                <Compass
                  className="size-4 text-primary"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span>Start with interactive 12-step guided tour</span>
              </label>
              <span className="text-xs text-muted-foreground">
                Workspace lifetime:{" "}
                {config ? `${Math.round(config.ttl_minutes / 60)} hours` : "2 hours"}{" "}
                · Synthetic fixtures only · External emails disabled
              </span>
            </div>

            {startError && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-danger"
              >
                {startError}
              </div>
            )}

            <div className="mt-6 grid gap-6 md:grid-cols-3">
              {ROLE_CARDS.map((card) => {
                const Icon = card.icon;
                const isStartingThis = startingRole === card.role;
                const disabled =
                  startingRole !== null ||
                  config?.enabled === false;

                return (
                    <Card
                      key={card.role}
                      accent={card.accent}
                      interactive
                      className="flex h-full flex-col justify-between"
                    >
                      <div>
                        <CardHeader className="border-b border-border pb-4">
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex size-10 shrink-0 items-center justify-center rounded-md ${card.iconBg}`}
                            >
                              <Icon
                                className={`size-5 ${card.iconText}`}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </span>
                            <div>
                              <CardTitle className="text-base">
                                {card.title}
                              </CardTitle>
                            </div>
                          </div>
                          <CardDescription className="mt-2 leading-relaxed">
                            {card.description}
                          </CardDescription>
                        </CardHeader>

                        <CardContent className="pt-4">
                          <p className="mb-2.5 text-xs font-medium text-muted-foreground">
                            Available capabilities
                          </p>
                          <ul className="space-y-2 text-sm text-foreground">
                            {card.features.map((feat) => (
                              <li key={feat} className="flex items-center gap-2">
                                <Check
                                  className="size-4 shrink-0 text-primary"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span>{feat}</span>
                              </li>
                            ))}
                          </ul>
                        </CardContent>
                      </div>

                      <div className="border-t border-border p-5 pt-4">
                        <Button
                          type="button"
                          variant="default"
                          disabled={disabled}
                          onClick={() => void handleStartRole(card.role)}
                          className="w-full"
                        >
                          {isStartingThis ? (
                            "Preparing your campus workspace..."
                          ) : (
                            <>
                              {card.title}
                              <ArrowRight
                                className="size-4"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </>
                          )}
                        </Button>
                      </div>
                    </Card>
                );
              })}
            </div>

            <div className="mt-8 rounded-lg border border-border bg-surface p-5 text-xs leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">
                Environment safeguards in Live Demo mode
              </p>
              <p className="mt-1">
                Each demo session runs in its own isolated server-verified
                CampusGuard Demo University workspace with synthetic data only (no
                personal details are collected, and workspaces purge after expiry or
                exit). File attachments, password changes, invitation creation,
                platform super-administration, outbound emails, and external LLM
                transmission of judge inputs remain disabled by default.{" "}
                <Link href="/privacy" className="font-medium text-primary hover:underline">
                  Read privacy notice
                </Link>
                .
              </p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function DemoPage() {
  return <DemoSelectionContent />;
}
