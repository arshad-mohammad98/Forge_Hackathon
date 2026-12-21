"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, FileText, PlusCircle } from "lucide-react";
import { cn } from "cn";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { MotionCountUp } from "@/components/motion/primitives";
import { PageHeader } from "@/components/app/page-header";
import { TONE_CLASSES } from "@/lib/motion";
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
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";

export function ReporterDashboard() {
  const { user } = useAuth();
  const isFaculty = user?.role === "faculty";
  const wakeState = useBackendReadiness();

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

  const loadDashboard = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const [allMine, resolvedRes, closedRes, notifsRes, unread, fac] =
        await fetchWithColdStartRecovery(
          async () => {
            const base = await Promise.all([
              listMyIncidents({ limit: 5, offset: 0 }),
              listMyIncidents({ status: "resolved", limit: 1, offset: 0 }),
              listMyIncidents({ status: "closed", limit: 1, offset: 0 }),
              listNotifications({ limit: 5, offset: 0 }),
              getUnreadNotificationCount(),
            ]);
            const facRes = isFaculty
              ? await getFacultyDepartmentSummary()
              : null;
            return [...base, facRes] as const;
          },
          { signal },
        );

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
      if (!(err instanceof Error && err.name === "AbortError")) {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [isFaculty]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const run = async () => {
      try {
        const [allMine, resolvedRes, closedRes, notifsRes, unread, fac] =
          await fetchWithColdStartRecovery(
            async () => {
              const base = await Promise.all([
                listMyIncidents({ limit: 5, offset: 0 }),
                listMyIncidents({ status: "resolved", limit: 1, offset: 0 }),
                listMyIncidents({ status: "closed", limit: 1, offset: 0 }),
                listNotifications({ limit: 5, offset: 0 }),
                getUnreadNotificationCount(),
              ]);
              const facRes = isFaculty
                ? await getFacultyDepartmentSummary()
                : null;
              return [...base, facRes] as const;
            },
            { signal: controller.signal },
          );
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
        if (active && !(err instanceof Error && err.name === "AbortError")) {
          setError(err);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
      controller.abort();
    };
  }, [isFaculty]);

  if (error) {
    return (
      <PortalErrorState
        error={error}
        backHref="/app/reports"
        backLabel="Go to my reports"
        onRetry={() => void loadDashboard()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Welcome back, ${user?.full_name ?? "Reporter"}`}
        badge={user?.is_evaluation ? "Evaluation environment" : undefined}
        description="Submit suspicious messages or links, monitor triage progress, and review institution notices."
        actions={
          <>
            <Link
              href="/app/scan"
              className={buttonVariants({ variant: "outline" })}
            >
              Scan link or message
            </Link>
            <Link
              href="/app/report"
              className={buttonVariants({ variant: "default" })}
            >
              <PlusCircle className="size-4" strokeWidth={1.5} />
              Report an incident
            </Link>
          </>
        }
      />

      {user?.is_evaluation && (
        <div
          role="note"
          className="flex flex-col justify-between gap-3 rounded-lg border border-primary/25 bg-accent-subtle px-4 py-3 text-xs sm:flex-row sm:items-center"
        >
          <div className="space-y-0.5">
            <p className="font-medium text-foreground">
              CampusGuard Evaluation University — Persistent Student Account
            </p>
            <p className="text-muted-foreground">
              Your reports and threat scans persist across sessions. Attachments
              remain disabled for evaluation safety, so please test with synthetic
              messages and reserved domains.
            </p>
          </div>
          <Link
            href="/demo"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Explore multi-role demo
          </Link>
        </div>
      )}

      {/* Summary Cards */}
      {loading && (
        <BackendStartupBanner
          wakeState={wakeState}
          showImmediately={false}
          onRetry={() => {
            void retryBackendConnection().then((ok) => {
              if (ok) void loadDashboard();
            });
          }}
        />
      )}

      {loading ? (
        <CardGridSkeleton count={3} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card accent="blue" interactive>
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between gap-2">
                <CardDescription className="text-xs">
                  My open reports
                </CardDescription>
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.blue.iconBox}`}
                >
                  <FileText className="size-4" strokeWidth={1.75} />
                </span>
              </div>
              <p className="text-3xl font-normal tracking-tight text-primary-dark">
                <MotionCountUp value={openReportsCount} />
              </p>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Out of {totalReports} submitted report{totalReports === 1 ? "" : "s"}
            </CardContent>
          </Card>

          <Card accent="teal" interactive>
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between gap-2">
                <CardDescription className="text-xs">
                  Resolved and closed
                </CardDescription>
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.teal.iconBox}`}
                >
                  <CheckCircle2 className="size-4" strokeWidth={1.75} />
                </span>
              </div>
              <p className="text-3xl font-normal tracking-tight text-teal-dark">
                <MotionCountUp value={resolvedReportsCount} />
              </p>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Completed investigations
            </CardContent>
          </Card>

          <Card accent="amber" interactive>
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between gap-2">
                <CardDescription className="text-xs">
                  Unread alerts
                </CardDescription>
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.amber.iconBox}`}
                >
                  <BellRing className="size-4" strokeWidth={1.75} />
                </span>
              </div>
              <p className="text-3xl font-normal tracking-tight text-amber-dark">
                <MotionCountUp value={unreadCount} />
              </p>
            </CardHeader>
            <CardContent className="text-xs">
              <Link
                href="/app/alerts"
                className="text-primary transition-colors duration-150 hover:underline"
              >
                Open notification inbox
              </Link>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Faculty-Only Department Aggregate Summary */}
      {isFaculty && facultySummary && (
        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>
                Department aggregate summary
                {facultySummary.department_name
                  ? ` — ${facultySummary.department_name}`
                  : ""}
              </CardTitle>
              <Badge variant="secondary">Aggregate counts only</Badge>
            </div>
            <CardDescription>
              Anonymized departmental totals for your assigned academic department.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-md border border-border bg-background p-3.5">
              <p className="text-xs text-muted-foreground">Department total</p>
              <p className="mt-1 text-2xl font-normal text-foreground">
                <MotionCountUp value={facultySummary.total_incidents} />
              </p>
            </div>
            <div className="rounded-md border border-border bg-background p-3.5">
              <p className="text-xs text-muted-foreground">Department open</p>
              <p className="mt-1 text-2xl font-normal text-foreground">
                <MotionCountUp value={facultySummary.open_incidents} />
              </p>
            </div>
            <div className="rounded-md border border-border bg-background p-3.5">
              <p className="text-xs text-muted-foreground">
                Department resolved
              </p>
              <p className="mt-1 text-2xl font-normal text-foreground">
                <MotionCountUp value={facultySummary.resolved_incidents} />
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Reports */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border">
            <div>
              <CardTitle>My recent reports</CardTitle>
              <CardDescription>
                Latest incident submissions tied to your account
              </CardDescription>
            </div>
            <Link
              href="/app/reports"
              className="text-xs font-medium text-primary hover:underline"
            >
              View all
            </Link>
          </CardHeader>
          <CardContent>
            {loading ? (
              <TableRowsSkeleton rows={3} />
            ) : recentReports.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm text-muted-foreground">
                  You have not submitted any incidents yet.
                </p>
                <Link
                  href="/app/report"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "mt-3",
                  )}
                >
                  Submit your first report
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {recentReports.map((item) => (
                  <Link
                    key={item.id}
                    href={`/app/reports/${item.id}`}
                    className="flex flex-col justify-between gap-2 py-3.5 transition-colors duration-150 hover:bg-background sm:flex-row sm:items-center sm:px-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-medium text-primary">
                          {item.reference}
                        </span>
                        <TypeBadge type={item.type} />
                      </div>
                      <p className="line-clamp-1 text-sm text-foreground">
                        {item.description}
                      </p>
                      <p className="text-xs text-muted-foreground">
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
        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border">
            <div>
              <CardTitle>Recent alerts</CardTitle>
              <CardDescription>
                Notifications and campus announcements
              </CardDescription>
            </div>
            <Link
              href="/app/alerts"
              className="text-xs font-medium text-primary hover:underline"
            >
              Open inbox
            </Link>
          </CardHeader>
          <CardContent>
            {loading ? (
              <TableRowsSkeleton rows={3} />
            ) : recentNotifications.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm text-muted-foreground">
                  No notifications received yet.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {recentNotifications.map((notif) => (
                  <Link
                    key={notif.id}
                    href={notif.link || "/app/alerts"}
                    className={cn(
                      "rounded-md border p-3 transition-colors duration-150 hover:bg-background",
                      !notif.read_at
                        ? "border-primary/40 bg-accent-subtle/45"
                        : "border-border bg-surface",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {notif.title}
                      </p>
                      {!notif.read_at && <Badge variant="default">Unread</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {notif.body}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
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
