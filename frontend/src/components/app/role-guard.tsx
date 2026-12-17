"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { type UserRole, useAuth } from "@/lib/auth";

interface RoleGuardProps {
  allowedRoles: readonly UserRole[];
  blockDemo?: boolean;
  children: ReactNode;
}

/**
 * Frontend navigation guard for role-restricted portal pages.
 * The backend remains the authoritative source of truth for authorization.
 */
export function RoleGuard({
  allowedRoles,
  blockDemo = false,
  children,
}: RoleGuardProps) {
  const { user } = useAuth();

  if (!user) {
    return null;
  }

  if (blockDemo && user.is_demo) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-serif text-xl font-semibold text-foreground">
                Restricted in Demo Mode
              </h1>
              <Badge variant="secondary">Demo isolation</Badge>
            </div>
            <CardTitle className="sr-only">Restricted in Demo Mode</CardTitle>
            <CardDescription>
              User account approvals, invitations, and institution governance
              cannot be modified inside a public demo workspace.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-4 text-sm text-muted-foreground">
            <p>
              Use Security dashboard, Incident management, Login anomaly
              signals, or Audit logs to explore the administrator workflow.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/app"
                className={buttonVariants({ variant: "default" })}
              >
                Return to dashboard
              </Link>
              <Link
                href="/app/incidents"
                className={buttonVariants({ variant: "outline" })}
              >
                Open incidents
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    const homeHref = user.role === "super_admin" ? "/app/users" : "/app";
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-serif text-xl font-semibold text-foreground">
                Not authorized
              </h1>
              <Badge variant="destructive">403 Restricted</Badge>
            </div>
            <CardTitle className="sr-only">Not authorized</CardTitle>
            <CardDescription>
              You do not have permission to view this administrative page.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-1 text-sm text-muted-foreground">
            <p>
              Your signed-in account role is{" "}
              <span className="font-medium text-foreground">{user.role}</span>.
              This route is restricted to{" "}
              <span className="font-medium text-foreground">
                {allowedRoles.join(", ")}
              </span>{" "}
              accounts, and corresponding API endpoints are enforced by the
              server.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href={homeHref}
                className={buttonVariants({ variant: "default" })}
              >
                Return to portal
              </Link>
              <Link
                href="/app/profile"
                className={buttonVariants({ variant: "outline" })}
              >
                View profile
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
