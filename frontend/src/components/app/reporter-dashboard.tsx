"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  FileWarning,
  PlusCircle,
  ScanSearch,
} from "lucide-react";
import { cn } from "cn";

import { SeverityBadge, StatusBadge, TypeBadge } from "@/components/app/incident-badges";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  getFacultyDepartmentSummary,
  type FacultyDepartmentSummaryResponse,
} from "@/lib/api/dashboard";
import {
  listMyIncidents,
  type ReporterIncidentSummary,
} from "@/lib/api/incidents";
import {
  getUnreadNotificationCount,
  listNotifications,
  type NotificationItem,
} from "@/lib/api/notifications";
import { useAuth } from "@/lib/auth";

export function ReporterDashboard() {
  const { user } = useAuth();
  const isFaculty = user?.role === "faculty";

  const [recentReports, setRecentReports] = useState<ReporterIncidentSummary[]>(
    [],
  );
  const [totalReports, setTotalReports] = useState(0);
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [resolvedReportsCount, setResolvedReportsCount] = useState(0);

  const [recentNotifications, setRecentNotifications] = useState<
    NotificationItem[]
  >([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [facultySummary, setFacultySummary] =
    useState<FacultyDepartmentSummaryResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [allMine, resolvedRes, closedRes, notifsRes, unread] =
        await Promise.all([
          listMyIncidents({ limit: 5, offset: 0 }),
          listMyIncidents({ status: "resolved", limit: 1, offset: 0 }),
          listMyIncidents({ status: "closed", limit: 1, offset: 0 }),
          listNotifications({ limit: 5, offset: 0 }),
          getUnreadNotificationCount(),
        ]);

      const resolvedCombined = resolvedRes.total + closedRes.total;
      setRecentReports(allMine.items);
      setTotalReports(allMine.total);
      setResolvedReportsCount(resolvedCombined);
      setOpenReportsCount(Math.max(0, allMine.total - resolvedCombined));
      setRecentNotifications(notifsRes.items);
      setUnreadCount(unread);

      if (isFaculty) {
        const fac = await getFacultyDepartmentSummary();
        setFacultySummary(fac);
      }
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [isFaculty]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [allMine, resolvedRes, closedRes, notifsRes, unread] =
          await Promise.all([
            listMyIncidents({ limit: 5, offset: 0 }),
            listMyIncidents({ status: "resolved", limit: 1, offset: 0 }),
            listMyIncidents({ status: "closed", limit: 1, offset: 0 }),
            listNotifications({ limit: 5, offset: 0 }),
            getUnreadNotificationCount(),
          ]);

        const fac = isFaculty ? await getFacultyDepartmentSummary() : null;
        if (!active) return;

        const resolvedCombined = resolvedRes.total + closedRes.total;
        setRecentReports(allMine.items);
        setTotalReports(allMine.total);
        setResolvedReportsCount(resolvedCombined);
        setOpenReportsCount(Math.max(0, allMine.total - resolvedCombined));
        setRecentNotifications(notifsRes.items);
        setUnreadCount(unread);
        setFacultySummary(fac);
        setError(null);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [isFaculty]);

  if (error) {
    return (
      <PortalErrorState
        error={error}
        backHref="/app/reports"
        backLabel="Go to My Reports"
        onRetry={() => void loadDashboard()}
      />
    );
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <Badge
            variant="outline"
            className="border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
          >
            {isFaculty ? "Faculty Portal" : "Student Portal"}
          </Badge>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            Welcome back, {user?.full_name ?? "Reporter"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Report suspicious messages or URLs, review analyst feedback, and
            track campus security updates.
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
      {loading ? (
        <CardGridSkeleton count={3} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
                <span>My open reports</span>
                <FileWarning
                  className="size-4 text-warning"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="text-3xl font-semibold">
                {openReportsCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Out of {totalReports} submitted report(s)
            </CardContent>
          </Card>

          <Card className="border-border/80 bg-card/90">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
                <span>Resolved &amp; Closed</span>
                <CheckCircle2
                  className="size-4 text-success"
                  aria-hidden="true"
                />
              </CardDescription>
              <CardTitle className="text-3xl font-semibold">
                {resolvedReportsCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Completed investigations
            </CardContent>
          </Card>

          <Card className="border-border/80 bg-card/90">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
                <span>Unread alerts</span>
                <Bell className="size-4 text-primary" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="text-3xl font-semibold">
                {unreadCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <Link href="/app/alerts" className="text-primary hover:underline">
                View notification inbox
              </Link>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Faculty-Only Department Aggregate Summary */}
      {isFaculty && facultySummary && (
        <Card className="border-primary/35 bg-card/90">
          <CardHeader className="border-b border-border/60 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="size-4 text-primary" aria-hidden="true" />
                Department Aggregate Summary
                {facultySummary.department_name
                  ? ` — ${facultySummary.department_name}`
                  : ""}
              </CardTitle>
              <Badge
                variant="outline"
                className="border-border font-mono text-[10px] text-muted-foreground"
              >
                Aggregate Counts Only
              </Badge>
            </div>
            <CardDescription>
              Anonymized departmental totals for your assigned academic
              department (no incident details or reporter identities).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 pt-4 sm:grid-cols-3">
            <div className="rounded-lg border border-border/75 bg-muted/25 p-3">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">
                Department Total
              </p>
              <p className="mt-1 text-2xl font-semibold">
                {facultySummary.total_incidents}
              </p>
            </div>
            <div className="rounded-lg border border-border/75 bg-muted/25 p-3">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">
                Department Open
              </p>
              <p className="mt-1 text-2xl font-semibold text-warning">
                {facultySummary.open_incidents}
              </p>
            </div>
            <div className="rounded-lg border border-border/75 bg-muted/25 p-3">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">
                Department Resolved
              </p>
              <p className="mt-1 text-2xl font-semibold text-success">
                {facultySummary.resolved_incidents}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Reports */}
        <Card className="border-border/80 bg-card/90 lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 pb-4">
            <div>
              <CardTitle className="text-base">My Recent Reports</CardTitle>
              <CardDescription>
                Latest incident submissions tied to your account
              </CardDescription>
            </div>
            <Link
              href="/app/reports"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              All reports
              <ArrowRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="pt-4">
            {loading ? (
              <TableRowsSkeleton rows={3} />
            ) : recentReports.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                You have not submitted any incidents yet.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {recentReports.map((item) => (
                  <Link
                    key={item.id}
                    href={`/app/reports/${item.id}`}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-border/75 bg-muted/25 p-3.5 transition-colors hover:border-primary/45 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {item.reference}
                        </span>
                        <TypeBadge type={item.type} />
                      </div>
                      <p className="line-clamp-1 text-xs text-foreground">
                        {item.description}
                      </p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {formatPortalDateTime(item.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <SeverityBadge severity={item.severity} />
                      <StatusBadge status={item.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Alerts */}
        <Card className="border-border/80 bg-card/90 lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 pb-4">
            <div>
              <CardTitle className="text-base">Recent Alerts</CardTitle>
              <CardDescription>
                Notifications and campus security announcements
              </CardDescription>
            </div>
            <Link
              href="/app/alerts"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Inbox
              <ArrowRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="pt-4">
            {loading ? (
              <TableRowsSkeleton rows={3} />
            ) : recentNotifications.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                No notifications received yet.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {recentNotifications.map((notif) => (
                  <Link
                    key={notif.id}
                    href={notif.link || "/app/alerts"}
                    className={cn(
                      "rounded-lg border p-3 transition-colors hover:border-primary/45",
                      !notif.read_at
                        ? "border-primary/35 bg-primary/5"
                        : "border-border/70 bg-muted/20",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {notif.title}
                      </p>
                      {!notif.read_at && (
                        <span className="size-2 shrink-0 rounded-full bg-primary" />
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                      {notif.body}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                      {formatPortalDateTime(notif.created_at)}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
