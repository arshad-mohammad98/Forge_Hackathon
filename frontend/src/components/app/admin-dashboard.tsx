"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "cn";

import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { broadcastAnnouncement } from "@/lib/api/announcements";
import {
  type DashboardSummaryResponse,
  type DashboardTimeseriesResponse,
  type DepartmentRiskItem,
  getAdminDashboardSummary,
  getAdminDashboardTimeseries,
  getAdminDepartmentRisk,
  getAdminRecentActivity,
  type RecentActivityItem,
} from "@/lib/api/dashboard";
import { useAuth } from "@/lib/auth";

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[1]}/${parts[2]}`;
}

function getActivityTone(action: string): "danger" | "warning" | "success" | "primary" {
  const normalized = action.toLowerCase();
  if (normalized.includes("reject") || normalized.includes("suspend") || normalized.includes("severity")) {
    return "warning";
  }
  if (normalized.includes("resolve") || normalized.includes("approve")) {
    return "success";
  }
  if (normalized.includes("critical") || normalized.includes("fail")) {
    return "danger";
  }
  return "primary";
}

function AdminDashboardContent() {
  const [mounted, setMounted] = useState(false);
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [timeseries, setTimeseries] = useState<DashboardTimeseriesResponse | null>(
    null,
  );
  const [departments, setDepartments] = useState<DepartmentRiskItem[]>([]);
  const [activity, setActivity] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Announcement broadcast state
  const [announceTitle, setAnnounceTitle] = useState("");
  const [announceBody, setAnnounceBody] = useState("");
  const [announcing, setAnnouncing] = useState(false);
  const [announceError, setAnnounceError] = useState<string | null>(null);
  const [announceSuccess, setAnnounceSuccess] = useState<string | null>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const loadDashboard = useCallback(async (isInitial = false) => {
    if (!isInitial) {
      setRefreshing(true);
    }
    try {
      const [sumRes, tsRes, deptRes, actRes] = await Promise.all([
        getAdminDashboardSummary(),
        getAdminDashboardTimeseries(30),
        getAdminDepartmentRisk(),
        getAdminRecentActivity(),
      ]);
      setSummary(sumRes);
      setTimeseries(tsRes);
      setDepartments(deptRes);
      setActivity(actRes);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      getAdminDashboardSummary(),
      getAdminDashboardTimeseries(30),
      getAdminDepartmentRisk(),
      getAdminRecentActivity(),
    ])
      .then(([sumRes, tsRes, deptRes, actRes]) => {
        if (!active) return;
        setSummary(sumRes);
        setTimeseries(tsRes);
        setDepartments(deptRes);
        setActivity(actRes);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleBroadcast = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAnnounceError(null);
    setAnnounceSuccess(null);

    const trimmedTitle = announceTitle.trim();
    const trimmedBody = announceBody.trim();

    if (trimmedTitle.length < 2 || trimmedTitle.length > 120) {
      setAnnounceError("Announcement title must be between 2 and 120 characters.");
      return;
    }
    if (trimmedBody.length < 2 || trimmedBody.length > 1000) {
      setAnnounceError("Announcement body must be between 2 and 1000 characters.");
      return;
    }

    setAnnouncing(true);
    try {
      const res = await broadcastAnnouncement({
        title: trimmedTitle,
        body: trimmedBody,
      });
      setAnnounceTitle("");
      setAnnounceBody("");
      setAnnounceSuccess(
        `Broadcast sent to ${res.recipient_count} active account${res.recipient_count === 1 ? "" : "s"}.`,
      );
      window.dispatchEvent(new Event("cybershield:notifications-updated"));
      void loadDashboard(false);
    } catch (err) {
      setAnnounceError(
        err instanceof ApiError
          ? err.message
          : "Unable to send announcement right now.",
      );
    } finally {
      setAnnouncing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <Card className="border-border/80 bg-card/85">
          <CardHeader>
            <div className="h-6 w-64 animate-pulse rounded bg-muted" />
            <div className="mt-2 h-4 w-96 animate-pulse rounded bg-muted/70" />
          </CardHeader>
        </Card>
        <CardGridSkeleton count={4} />
        <TableRowsSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <PortalErrorState
        error={error}
        onRetry={() => void loadDashboard(false)}
      />
    );
  }

  const chartSeries = (timeseries?.points ?? []).map((pt) => ({
    ...pt,
    shortDate: formatShortDate(pt.date),
  }));

  const highCount = summary?.by_severity?.high ?? 0;
  const criticalCount = summary?.by_severity?.critical ?? 0;
  const newCount = summary?.by_status?.new ?? 0;
  const underReviewCount = summary?.by_status?.under_review ?? 0;
  const investigatingCount = summary?.by_status?.investigating ?? 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Header Banner */}
      <section className="flex flex-col gap-4 rounded-xl border border-border/80 bg-card/85 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-primary/35 bg-primary/10 font-mono text-[11px] uppercase tracking-wider text-primary"
            >
              Campus SOC Overview
            </Badge>
            <Badge variant="secondary" className="font-mono text-[11px]">
              Institution Scoped
            </Badge>
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            Security Operations Dashboard
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Monitor active campus incidents, departmental risk posture, and broadcast security alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadDashboard(false)}
            disabled={refreshing}
          >
            <RefreshCw
              className={cn("size-3.5", refreshing && "animate-spin")}
            />
            Refresh
          </Button>
          <Link
            href="/app/incidents"
            className={buttonVariants({ variant: "default" })}
          >
            Open Incident Queue
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      {/* Stat Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>Total Incidents</span>
              <FolderOpen className="size-4 text-primary" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="font-mono text-3xl font-semibold">
              {summary?.total_incidents ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {summary?.avg_resolution_hours !== null &&
              summary?.avg_resolution_hours !== undefined
                ? `Avg time to resolve: ${summary.avg_resolution_hours.toFixed(1)} hrs`
                : "No resolved incident baseline yet"}
            </p>
          </CardContent>
        </Card>

        <Card className="border-danger/35 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider text-danger">
              <span>High / Critical Open</span>
              <ShieldAlert className="size-4 text-danger" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="font-mono text-3xl font-semibold text-danger">
              {summary?.high_critical_open ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {criticalCount} critical · {highCount} high across all statuses
            </p>
          </CardContent>
        </Card>

        <Card className="border-warning/35 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider text-warning">
              <span>Open Triage Queue</span>
              <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="font-mono text-3xl font-semibold text-warning">
              {summary?.open_incidents ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {newCount} new · {underReviewCount} review · {investigatingCount} active
            </p>
          </CardContent>
        </Card>

        <Card className="border-success/35 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider text-success">
              <span>Resolved (Last 7d)</span>
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="font-mono text-3xl font-semibold text-success">
              {summary?.resolved_last_7_days ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {(summary?.by_status?.resolved ?? 0) + (summary?.by_status?.closed ?? 0)} total resolved/closed
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Recharts Visualizations */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="border-border/80 bg-card/90">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">
                Incidents Reported (Last 30 Days)
              </CardTitle>
              <Badge variant="outline" className="font-mono text-[11px]">
                Daily Volume
              </Badge>
            </div>
            <CardDescription>
              Daily incident submission counts inside your institution
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              {mounted ? (
                chartSeries.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={chartSeries}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1d2b44" />
                      <XAxis
                        dataKey="shortDate"
                        stroke="#94a3b8"
                        fontSize={11}
                        minTickGap={16}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="#94a3b8"
                        fontSize={12}
                        allowDecimals={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0c1424",
                          borderColor: "#1d2b44",
                          borderRadius: "0.75rem",
                          color: "#f1f5f9",
                          fontSize: "12px",
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="count"
                        name="Incidents"
                        stroke="#06b6d4"
                        strokeWidth={2.5}
                        dot={{ r: 2, fill: "#06b6d4" }}
                        activeDot={{ r: 5 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    No incidents reported during this window.
                  </div>
                )
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Loading chart...
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">
                Risk Score by Department
              </CardTitle>
              <Badge variant="outline" className="font-mono text-[11px]">
                Severity Weighted
              </Badge>
            </div>
            <CardDescription>
              Composite risk index weighted by incident severity across departments
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              {mounted ? (
                departments.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={departments}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1d2b44" />
                      <XAxis
                        dataKey="department_name"
                        stroke="#94a3b8"
                        fontSize={11}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="#94a3b8"
                        fontSize={12}
                        allowDecimals={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0c1424",
                          borderColor: "#1d2b44",
                          borderRadius: "0.75rem",
                          color: "#f1f5f9",
                          fontSize: "12px",
                        }}
                      />
                      <Bar
                        dataKey="risk_score"
                        name="Risk Score"
                        fill="#f59e0b"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    No department incident breakdown available yet.
                  </div>
                )
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Loading chart...
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Announcement Broadcast & Recent Activity Feed */}
      <section className="grid gap-4 lg:grid-cols-12">
        <Card className="border-border/80 bg-card/90 lg:col-span-5">
          <CardHeader className="border-b border-border/70 pb-4">
            <div className="flex items-center gap-2">
              <Megaphone className="size-4 text-primary" aria-hidden="true" />
              <CardTitle className="text-base">
                Broadcast Security Announcement
              </CardTitle>
            </div>
            <CardDescription>
              Sends an institution-wide plain-text alert notification to every active user account.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleBroadcast} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="announcement-title">Headline</Label>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {announceTitle.length}/120
                  </span>
                </div>
                <Input
                  id="announcement-title"
                  placeholder="e.g., Campus Phishing Advisory: Fake Registrar Portal"
                  maxLength={120}
                  value={announceTitle}
                  onChange={(e) => setAnnounceTitle(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="announcement-body">Message</Label>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {announceBody.length}/1000
                  </span>
                </div>
                <textarea
                  id="announcement-body"
                  rows={4}
                  maxLength={1000}
                  placeholder="Provide clear, plain-text guidance for students and faculty..."
                  value={announceBody}
                  onChange={(e) => setAnnounceBody(e.target.value)}
                  className="w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
                />
              </div>

              {announceError && (
                <p className="rounded-md border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
                  {announceError}
                </p>
              )}

              {announceSuccess && (
                <p className="rounded-md border border-success/35 bg-success/10 px-3 py-2 text-xs text-success">
                  {announceSuccess}
                </p>
              )}

              <Button type="submit" disabled={announcing} className="w-full">
                {announcing ? "Broadcasting..." : "Send Institution Announcement"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90 lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/70 pb-4">
            <div>
              <CardTitle className="text-base">Recent Activity Feed</CardTitle>
              <CardDescription>
                Latest incident triage events and administrative audit records
              </CardDescription>
            </div>
            <Link
              href="/app/audit-logs"
              className="text-xs font-medium text-primary hover:underline"
            >
              Audit Logs
            </Link>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 pt-4">
            {activity.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No recent security activity recorded yet.
              </p>
            ) : (
              activity.map((item) => {
                const tone = getActivityTone(item.action);
                const dotClass =
                  tone === "danger"
                    ? "bg-danger"
                    : tone === "warning"
                      ? "bg-warning"
                      : tone === "success"
                        ? "bg-success"
                        : "bg-primary";

                return (
                  <div
                    key={`${item.source}-${item.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/75 bg-muted/25 px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span
                        className={cn("mt-1.5 size-2 shrink-0 rounded-full", dotClass)}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs text-foreground sm:text-sm">
                          {item.summary}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="font-mono">{item.action}</span>
                          {item.actor_name && (
                            <>
                              <span>·</span>
                              <span>by {item.actor_name}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{formatPortalDateTime(item.created_at)}</span>
                        </div>
                      </div>
                    </div>

                    {item.entity_type === "incident" && (
                      <Link
                        href={`/app/incidents/${item.entity_id}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                          className: "h-7 px-2.5 text-xs",
                        })}
                      >
                        Review
                      </Link>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

export function AdminDashboard() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminDashboardContent />
    </RoleGuard>
  );
}

export function SuperAdminOverview() {
  const { user } = useAuth();

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-xl border border-border/80 bg-card/85 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="border-primary/35 bg-primary/10 font-mono text-[11px] uppercase tracking-wider text-primary"
          >
            Platform Super Admin
          </Badge>
          <Badge variant="secondary" className="font-mono text-[11px]">
            Cross-Tenant Governance
          </Badge>
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          Welcome, {user?.full_name ?? "Administrator"}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Institution-level incident queues and telemetry are strictly scoped to each institution&apos;s administrators. Use the platform governance tools below to onboard institutions, manage admin invitations, and audit global platform actions.
        </p>

        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href="/app/users"
            className={buttonVariants({ variant: "default" })}
          >
            <Users className="size-4" />
            Manage Institutions &amp; Admins
          </Link>
          <Link
            href="/app/audit-logs"
            className={buttonVariants({ variant: "outline" })}
          >
            <ShieldCheck className="size-4" />
            View Global Audit Logs
          </Link>
        </div>
      </section>
    </div>
  );
}
