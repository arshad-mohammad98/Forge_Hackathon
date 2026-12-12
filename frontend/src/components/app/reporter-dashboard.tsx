"use client";

import Link from "next/link";
import { ArrowRight, Bell, CheckCircle2, FileWarning, PlusCircle, ScanSearch } from "lucide-react";

import { SeverityBadge, StatusBadge } from "@/components/app/incident-badges";
import { useMockIncidents } from "@/components/app/mock-incidents-context";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/lib/auth";
import { cn } from "cn";

export function ReporterDashboard() {
  const { user } = useAuth();
  const { incidents, notifications } = useMockIncidents();
  const role = user?.role === "faculty" ? "faculty" : "student";
  const persona = {
    name: user?.full_name ?? "Campus Reporter",
    email: user?.email ?? "",
    institution: user?.institution_id ? "Your Institution" : "CyberShield Campus",
    badge: role === "faculty" ? "Faculty" : "Student",
  };

  const myIncidents = incidents.filter(
    (inc) => inc.reporterEmail === persona.email,
  );
  const openCount = myIncidents.filter(
    (inc) =>
      inc.status === "new" ||
      inc.status === "under_review" ||
      inc.status === "investigating",
  ).length;
  const resolvedCount = myIncidents.filter(
    (inc) => inc.status === "resolved" || inc.status === "closed",
  ).length;
  const unreadAlertsCount = notifications.filter((n) => n.unread).length;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
            >
              {persona.badge} Dashboard
            </Badge>
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            Welcome back, {persona.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Report suspicious messages, scan links before clicking, and track
            your institution&apos;s security updates.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/app/scan"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "gap-2",
            )}
          >
            <ScanSearch className="size-4" aria-hidden="true" />
            Scan Link / Message
          </Link>
          <Link
            href="/app/report"
            className={cn(
              buttonVariants({ variant: "default", size: "lg" }),
              "gap-2 font-semibold",
            )}
          >
            <PlusCircle className="size-4" aria-hidden="true" />
            Report an incident
          </Link>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>My open reports</span>
              <FileWarning className="size-4 text-warning" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-3xl font-semibold">{openCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Active triage &amp; under-review submissions
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>Resolved</span>
              <CheckCircle2
                className="size-4 text-success"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="text-3xl font-semibold">
              {resolvedCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Closed or mitigated campus reports
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>Unread alerts</span>
              <Bell className="size-4 text-danger" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-3xl font-semibold">
              {unreadAlertsCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Recent campus advisories &amp; ticket alerts
          </CardContent>
        </Card>
      </div>

      {/* Alerts + Recent Reports */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-border/80 bg-card/90 lg:col-span-6">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/70 pb-4">
            <div>
              <CardTitle className="text-base">Recent Alerts</CardTitle>
              <CardDescription>
                Latest notifications for {persona.institution}
              </CardDescription>
            </div>
            <Link
              href="/app/alerts"
              className="text-xs font-medium text-primary hover:underline"
            >
              View all
            </Link>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pt-4">
            {notifications.map((alert) => (
              <div
                key={alert.id}
                className="flex flex-col gap-1.5 rounded-lg border border-border/75 bg-muted/35 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">
                    {alert.title}
                  </p>
                  <Badge
                    variant="outline"
                    className={cn(
                      "shrink-0 font-mono text-[10px] capitalize",
                      alert.severity === "critical"
                        ? "border-danger/45 bg-danger/15 text-danger"
                        : alert.severity === "warning"
                          ? "border-warning/45 bg-warning/15 text-warning"
                          : "border-primary/40 bg-primary/10 text-primary",
                    )}
                  >
                    {alert.severity}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">{alert.detail}</p>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {alert.timeAgo}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90 lg:col-span-6">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/70 pb-4">
            <div>
              <CardTitle className="text-base">My Recent Submissions</CardTitle>
              <CardDescription>
                Click any report for read-only status details
              </CardDescription>
            </div>
            <Link
              href="/app/reports"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              All reports
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pt-4">
            {myIncidents.slice(0, 4).map((inc) => (
              <Link
                key={inc.id}
                href={`/app/reports/${inc.id}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/75 bg-muted/30 p-3 transition-colors hover:border-primary/40 hover:bg-muted/50"
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs text-primary">{inc.id}</p>
                  <p className="truncate text-sm font-medium text-foreground">
                    {inc.title}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {inc.reportedAt}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <SeverityBadge severity={inc.severity} />
                  <StatusBadge status={inc.status} />
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
