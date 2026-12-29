"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Compass, LogOut, MoreHorizontal, RotateCcw, Shield } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const DEMO_ROLE_OPTIONS: ReadonlyArray<{
  value: "student" | "faculty" | "admin";
  label: string;
  shortLabel: string;
}> = [
  { value: "student", label: "Student", shortLabel: "Student" },
  { value: "faculty", label: "Faculty", shortLabel: "Faculty" },
  { value: "admin", label: "Administrator", shortLabel: "Admin" },
];

const ROLE_DISPLAY_NAMES: Record<string, string> = {
  student: "Student",
  faculty: "Faculty",
  admin: "Administrator",
};

export function DemoToolbar() {
  const {
    user,
    demoWorkspace,
    demoTourOpen,
    setDemoTourOpen,
    setDemoTourStep,
    switchDemoRoleAction,
    resetDemoAction,
    exitDemoAction,
  } = useAuth();

  const [busyAction, setBusyAction] = useState<
    null | "switch" | "reset" | "exit"
  >(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmResetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyAction) {
        setConfirmResetOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmResetOpen, busyAction]);

  if (!user?.is_demo) {
    return null;
  }

  const currentRoleLabel = ROLE_DISPLAY_NAMES[user.role] ?? user.role;
  const remainingMinutes = demoWorkspace
    ? Math.max(1, Math.round(demoWorkspace.ttl_remaining_seconds / 60))
    : null;

  const handleRoleSwitch = async (role: "student" | "faculty" | "admin") => {
    if (role === user.role || busyAction) return;
    setErrorMsg(null);
    setBusyAction("switch");
    try {
      await switchDemoRoleAction(role);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.detail
          : "Unable to switch demo role right now.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmReset = async () => {
    if (busyAction) return;
    setErrorMsg(null);
    setBusyAction("reset");
    try {
      await resetDemoAction();
      setConfirmResetOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.detail
          : "Unable to reset the demo workspace right now.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExit = async () => {
    if (busyAction) return;
    setErrorMsg(null);
    setBusyAction("exit");
    try {
      await exitDemoAction();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <>
      <div
        role="region"
        aria-label="Demo environment controls"
        className="border-b border-border bg-sky-100/75 px-3 py-2 sm:px-6 lg:px-8 lg:py-2.5"
      >
        {/* Compact Mobile Controls (< md): single bar + expandable Tools drawer */}
        <div className="mx-auto flex max-w-[1200px] flex-col gap-2 md:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Badge variant="default" className="gap-1 px-2 py-0.5 text-[11px]">
                <Shield className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Demo · {currentRoleLabel}</span>
              </Badge>
              {remainingMinutes !== null && (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {remainingMinutes}m
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busyAction !== null}
                aria-expanded={mobileToolsOpen}
                aria-controls="demo-mobile-tools"
                aria-label={mobileToolsOpen ? "Hide demo tools" : "Show demo tools"}
                onClick={() => setMobileToolsOpen((prev) => !prev)}
                className="h-8 gap-1 px-2 text-xs"
              >
                <MoreHorizontal className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Tools</span>
                <ChevronDown
                  className={cn(
                    "size-3 transition-transform",
                    mobileToolsOpen && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busyAction !== null}
                onClick={() => void handleExit()}
                className="h-8 gap-1 px-2 text-xs font-medium text-danger hover:bg-danger-subtle hover:text-danger"
              >
                <LogOut className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>{busyAction === "exit" ? "Exiting..." : "Exit"}</span>
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Switch demo role mobile"
              className="grid w-full grid-cols-3 rounded-md border border-border bg-surface p-0.5 shadow-sm"
            >
              {DEMO_ROLE_OPTIONS.map((option) => {
                const active = user.role === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    disabled={busyAction !== null || active}
                    aria-pressed={active}
                    onClick={() => void handleRoleSwitch(option.value)}
                    className={cn(
                      "min-h-8 rounded-sm px-2 py-1 text-center text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-sky-100 disabled:opacity-60",
                    )}
                  >
                    {option.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {mobileToolsOpen && (
            <div
              id="demo-mobile-tools"
              role="region"
              aria-label="Demo quick actions"
              className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface p-2 shadow-sm"
            >
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() => {
                  setMobileToolsOpen(false);
                  if (demoTourOpen) {
                    setDemoTourOpen(false);
                  } else {
                    setDemoTourStep(0);
                    setDemoTourOpen(true);
                  }
                }}
                className="h-8 flex-1 text-xs"
              >
                <Compass className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>{demoTourOpen ? "Hide guide" : "Start guided tour"}</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() => {
                  setMobileToolsOpen(false);
                  setConfirmResetOpen(true);
                }}
                className="h-8 flex-1 text-xs"
              >
                <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Restart Demo</span>
              </Button>
            </div>
          )}
        </div>

        {/* Full Desktop Controls (md+) */}
        <div className="mx-auto hidden max-w-[1200px] flex-wrap items-center justify-between gap-3 md:flex">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge variant="default" className="gap-1.5">
              <Shield className="size-3" strokeWidth={1.75} aria-hidden="true" />
              Demo Environment
            </Badge>
            <span className="text-xs font-medium text-foreground">
              Current role: {currentRoleLabel}
            </span>
            {demoWorkspace && (
              <span className="hidden text-xs text-muted-foreground lg:inline">
                · {demoWorkspace.institution_name}
                {remainingMinutes !== null
                  ? ` · ${remainingMinutes}m left`
                  : ""}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Switch demo role"
              className="inline-flex items-center rounded-md border border-border bg-surface p-0.5 shadow-sm"
            >
              <span className="hidden px-2 text-xs text-muted-foreground lg:inline">
                Switch Role:
              </span>
              {DEMO_ROLE_OPTIONS.map((option) => {
                const active = user.role === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    disabled={busyAction !== null || active}
                    aria-pressed={active}
                    onClick={() => void handleRoleSwitch(option.value)}
                    className={cn(
                      "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-sky-100 disabled:opacity-60",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => {
                if (demoTourOpen) {
                  setDemoTourOpen(false);
                } else {
                  setDemoTourStep(0);
                  setDemoTourOpen(true);
                }
              }}
            >
              <Compass className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              {demoTourOpen ? "Hide guide" : "Start guided tour"}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => setConfirmResetOpen(true)}
            >
              <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Restart Demo
            </Button>

            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busyAction !== null}
              onClick={() => void handleExit()}
              className="text-danger hover:bg-danger-subtle hover:text-danger"
            >
              <LogOut className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              {busyAction === "exit" ? "Exiting..." : "Exit Demo"}
            </Button>
          </div>
        </div>

        {errorMsg && (
          <div className="mx-auto mt-2 max-w-[1200px] rounded-md border border-danger/30 bg-danger-subtle px-3 py-1.5 text-xs text-danger">
            {errorMsg}
          </div>
        )}
      </div>

      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 px-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-demo-dialog-title"
            className="w-full max-w-md rounded-lg border border-border bg-surface p-6 shadow-lg"
          >
            <h2
              id="reset-demo-dialog-title"
              className="font-serif text-lg font-semibold text-foreground"
            >
              Restart demo workspace?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              This will reset only your isolated demo workspace back to its
              original sample campus incidents, notifications, and audit events.
              Any incidents or notes you added in this demo session will be
              cleared.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={busyAction === "reset"}
                onClick={() => setConfirmResetOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="default"
                disabled={busyAction === "reset"}
                onClick={() => void handleConfirmReset()}
              >
                {busyAction === "reset" ? "Resetting..." : "Confirm reset"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
