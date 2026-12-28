"use client";

import Link from "next/link";
import { useState } from "react";
import { GraduationCap, Shield, ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError, getExplicitServerDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";

function createClickIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `eval-demo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface EvaluationRoleExplorerProps {
  variant?: "compact" | "full";
}

export function EvaluationRoleExplorer({
  variant = "full",
}: EvaluationRoleExplorerProps) {
  const { user, switchToDemoFromAuthenticated } = useAuth();
  const [confirmRole, setConfirmRole] = useState<"faculty" | "admin" | null>(
    null,
  );
  const [switchingRole, setSwitchingRole] = useState<"faculty" | "admin" | null>(
    null,
  );
  const [switchError, setSwitchError] = useState<string | null>(null);

  if (!user?.is_evaluation || user.is_demo) {
    return null;
  }

  const handleConfirmSwitch = async (role: "faculty" | "admin") => {
    if (switchingRole !== null) return;
    setSwitchingRole(role);
    setSwitchError(null);
    try {
      await switchToDemoFromAuthenticated(role, {
        startTour: true,
        idempotencyKey: createClickIdempotencyKey(),
      });
    } catch (err) {
      const explicitDetail = getExplicitServerDetail(err);
      if (err instanceof ApiError && explicitDetail) {
        setSwitchError(explicitDetail);
      } else if (err instanceof ApiError) {
        setSwitchError(err.detail);
      } else {
        setSwitchError(
          "Unable to launch the isolated demo workspace right now. Please try /demo in a private window.",
        );
      }
    } finally {
      setSwitchingRole(null);
    }
  };

  if (variant === "compact") {
    return (
      <section
        aria-label="Explore other CampusGuard roles"
        className="rounded-lg border border-primary/25 bg-accent-subtle px-4 py-3.5 text-xs"
      >
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-foreground">
                CampusGuard Evaluation University — Persistent Student Account
              </p>
              <Badge variant="secondary">Explore other roles</Badge>
            </div>
            <p className="max-w-3xl text-muted-foreground">
              Your verified email gives you persistent Student portal access.
              Want to inspect Faculty or Administrator capabilities? Launch an
              isolated fictional demo workspace without signing up again.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={switchingRole !== null}
              onClick={() => {
                setConfirmRole("faculty");
                setSwitchError(null);
              }}
            >
              <GraduationCap className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Faculty Demo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={switchingRole !== null}
              onClick={() => {
                setConfirmRole("admin");
                setSwitchError(null);
              }}
            >
              <Shield className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Administrator Demo
            </Button>
          </div>
        </div>

        {confirmRole && (
          <div
            role="status"
            className="mt-3 rounded-md border border-warning/35 bg-surface p-3"
          >
            <p className="font-medium text-foreground">
              Switch this browser tab to the isolated{" "}
              {confirmRole === "admin" ? "Administrator" : "Faculty"} Demo?
            </p>
            <p className="mt-1 text-muted-foreground">
              Continuing signs out your evaluation Student session (
              {user.email}) first so sessions never mix. To keep this Student
              account open at the same time, open{" "}
              <Link href="/demo" className="font-medium text-primary hover:underline">
                /demo
              </Link>{" "}
              in a private or incognito window.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={switchingRole !== null}
                onClick={() => void handleConfirmSwitch(confirmRole)}
              >
                {switchingRole === confirmRole
                  ? "Signing out & launching demo..."
                  : `Confirm ${confirmRole === "admin" ? "Administrator" : "Faculty"} Demo`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={switchingRole !== null}
                onClick={() => setConfirmRole(null)}
              >
                Keep Student session
              </Button>
            </div>
          </div>
        )}

        {switchError && (
          <p role="alert" className="mt-2 text-xs text-danger">
            {switchError}
          </p>
        )}
      </section>
    );
  }

  return (
    <Card accent="blue">
      <CardHeader className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Explore other roles</CardTitle>
          <Badge variant="default">Evaluation guidance</Badge>
        </div>
        <CardDescription>
          Your personal-email account uses persistent Student permissions for
          verified testing. Launch isolated fictional workspaces to explore
          Faculty and Campus Administrator modules.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pt-5">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-background p-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <GraduationCap className="size-4 text-primary" strokeWidth={1.7} aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">
                  Faculty Demo
                </p>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Inspect departmental alert metrics, aggregated security
                patterns, and faculty threat reporting inside an isolated
                fictional university workspace.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={switchingRole !== null}
                onClick={() => {
                  setConfirmRole("faculty");
                  setSwitchError(null);
                }}
              >
                Explore Faculty Demo
              </Button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-background p-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Shield className="size-4 text-primary" strokeWidth={1.7} aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">
                  Administrator Demo
                </p>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Inspect incident triage queues, Threat Correlation Graph, AI
                Security Analyst, Human Approval Workflow, Security Monitoring,
                and Campus Digital Twin.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={switchingRole !== null}
                onClick={() => {
                  setConfirmRole("admin");
                  setSwitchError(null);
                }}
              >
                Explore Administrator Demo
              </Button>
            </div>
          </div>
        </div>

        {confirmRole && (
          <div
            role="status"
            className="rounded-md border border-warning/35 bg-warning-subtle p-3.5 text-xs"
          >
            <p className="font-semibold text-foreground">
              Confirm switch to{" "}
              {confirmRole === "admin" ? "Administrator" : "Faculty"} Demo
            </p>
            <p className="mt-1 text-muted-foreground">
              Launching the isolated demo signs out your active personal
              evaluation session ({user.email}) first so sessions never conflict.
              Your submitted Student evaluation data remains saved for when you
              sign back in.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={switchingRole !== null}
                onClick={() => void handleConfirmSwitch(confirmRole)}
              >
                {switchingRole === confirmRole
                  ? "Signing out & launching demo..."
                  : `Sign out & enter ${confirmRole === "admin" ? "Administrator" : "Faculty"} Demo`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={switchingRole !== null}
                onClick={() => setConfirmRole(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {switchError && (
          <p role="alert" className="text-xs text-danger">
            {switchError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground">
          <span>
            Want both views open at once? Copy the demo link into a private or
            incognito browser window.
          </span>
          <Link
            href="/demo"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            <ExternalLink className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            Open /demo page
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
