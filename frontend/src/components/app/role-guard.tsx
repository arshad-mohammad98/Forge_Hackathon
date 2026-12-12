"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldAlert } from "lucide-react";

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
  children: ReactNode;
}

/**
 * Frontend navigation guard for role-restricted portal pages.
 * The backend remains the authoritative source of truth for authorization.
 */
export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const { user } = useAuth();

  if (!user) {
    return null;
  }

  if (!allowedRoles.includes(user.role)) {
    const homeHref = user.role === "super_admin" ? "/app/users" : "/app";
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card className="border-danger/45 bg-card/90 shadow-lg shadow-black/20">
          <CardHeader className="border-b border-border/60">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 text-danger">
                <ShieldAlert className="size-5 shrink-0" aria-hidden="true" />
                <CardTitle className="text-xl">Not authorized</CardTitle>
              </div>
              <Badge
                variant="outline"
                className="border-danger/45 bg-danger/10 font-mono text-xs text-danger"
              >
                403 Restricted
              </Badge>
            </div>
            <CardDescription className="pt-1 text-foreground/85">
              You do not have permission to view this administrative page.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-5 text-sm text-muted-foreground">
            <p>
              Your signed-in account role is{" "}
              <span className="font-mono font-medium text-foreground">
                {user.role}
              </span>
              . This route is restricted to{" "}
              <span className="font-mono text-foreground">
                {allowedRoles.join(", ")}
              </span>{" "}
              accounts, and corresponding API endpoints are blocked server-side.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href={homeHref}
                className={buttonVariants({ variant: "default" })}
              >
                Return to My Portal
              </Link>
              <Link
                href="/app/profile"
                className={buttonVariants({ variant: "outline" })}
              >
                View My Profile
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
