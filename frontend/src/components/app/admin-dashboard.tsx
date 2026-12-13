"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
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

import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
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
        <div className="h-16 rounded-md bg-neutral-subtle" />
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
      <PageHeader
        title="Security operations dashboard"
        description="Monitor campus incident volume, departmental risk indicators, and broadcast institution advisories."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadDashboard(false)}
              disabled={refreshing}
            >
              <RefreshCw className="size-4" strokeWidth={1.5} />
              Refresh
            </Button>
            <Link
              href="/app/incidents"
              className={buttonVariants({ variant: "default" })}
            >
              Open incident queue
            </Link>
          </>
        }
      />

      {/* Stat Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">Total incidents</CardDescription>
            <p className="text-3xl font-normal tracking-tight text-foreground">
              {summary?.total_incidents ?? 0}
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary?.avg_resolution_hours !== null &&
            summary?.avg_resolution_hours !== undefined
              ? `Average resolution: ${summary.avg_resolution_hours.toFixed(1)} hrs`
              : "No resolved baseline yet"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">
              High or critical open
            </CardDescription>
            <p className="text-3xl font-normal tracking-tight text-foreground">
              {summary?.high_critical_open ?? 0}
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {criticalCount} critical · {highCount} high overall
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">
              Open triage queue
            </CardDescription>
            <p className="text-3xl font-normal tracking-tight text-foreground">
              {summary?.open_incidents ?? 0}
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {newCount} new · {underReviewCount} review · {investigatingCount}{" "}
            investigating
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">
              Resolved in last 7 days
            </CardDescription>
            <p className="text-3xl font-normal tracking-tight text-foreground">
              {summary?.resolved_last_7_days ?? 0}
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {(summary?.by_status?.resolved ?? 0) +
              (summary?.by_status?.closed ?? 0)}{" "}
            total resolved or closed
          </CardContent>
        </Card>
      </section>

      {/* Recharts Visualizations */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Incidents reported over last 30 days</CardTitle>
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
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="shortDate"
                        stroke="var(--muted-foreground)"
                        fontSize={11}
                        minTickGap={16}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="var(--muted-foreground)"
                        fontSize={12}
                        allowDecimals={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--surface)",
                          borderColor: "var(--border)",
                          borderRadius: "6px",
                          color: "var(--foreground)",
                          fontSize: "12px",
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="count"
                        name="Incidents"
                        stroke="var(--primary)"
                        strokeWidth={1.75}
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    No incidents reported during this window.
                  </div>
                )
              ) : (
                <div className="h-full rounded-md bg-neutral-subtle" />
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Risk score by department</CardTitle>
            <CardDescription>
              Composite risk index weighted by severity across academic departments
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
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="department_name"
                        stroke="var(--muted-foreground)"
                        fontSize={11}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="var(--muted-foreground)"
                        fontSize={12}
                        allowDecimals={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--surface)",
                          borderColor: "var(--border)",
                          borderRadius: "6px",
                          color: "var(--foreground)",
                          fontSize: "12px",
                        }}
                      />
                      <Bar
                        dataKey="risk_score"
                        name="Risk score"
                        fill="var(--primary)"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    No department incident breakdown available yet.
                  </div>
                )
              ) : (
                <div className="h-full rounded-md bg-neutral-subtle" />
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Announcement Broadcast & Recent Activity Feed */}
      <section className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader className="border-b border-border">
            <CardTitle>Broadcast security announcement</CardTitle>
            <CardDescription>
              Send an institution-wide plain-text notice to every active account.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleBroadcast} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="announcement-title">Headline</Label>
                  <span className="text-xs text-muted-foreground">
                    {announceTitle.length}/120
                  </span>
                </div>
                <Input
                  id="announcement-title"
                  placeholder="Campus phishing advisory: fake registrar portal"
                  maxLength={120}
                  value={announceTitle}
                  onChange={(e) => setAnnounceTitle(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="announcement-body">Message</Label>
                  <span className="text-xs text-muted-foreground">
                    {announceBody.length}/1000
                  </span>
                </div>
                <textarea
                  id="announcement-body"
                  rows={4}
                  maxLength={1000}
                  placeholder="Provide clear plain-text guidance for students and faculty..."
                  value={announceBody}
                  onChange={(e) => setAnnounceBody(e.target.value)}
                  className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/35"
                />
              </div>

              {announceError && (
                <p className="rounded-md border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger">
                  {announceError}
                </p>
              )}

              {announceSuccess && (
                <p className="rounded-md border border-success/30 bg-success-subtle px-3 py-2 text-xs text-success">
                  {announceSuccess}
                </p>
              )}

              <Button type="submit" disabled={announcing} className="w-full">
                {announcing ? "Sending..." : "Send announcement"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border">
            <div>
              <CardTitle>Recent activity</CardTitle>
              <CardDescription>
                Latest incident triage events and administrative audit records
              </CardDescription>
            </div>
            <Link
              href="/app/audit-logs"
              className="text-xs font-medium text-primary hover:underline"
            >
              Audit logs
            </Link>
          </CardHeader>
          <CardContent>
            {activity.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No recent security activity recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {activity.map((item) => (
                  <div
                    key={`${item.source}-${item.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-foreground">{item.summary}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono">{item.action}</span>
                        {item.actor_name && (
                          <>
                            <span>·</span>
                            <span>{item.actor_name}</span>
                          </>
                        )}
                        <span>·</span>
                        <span>{formatPortalDateTime(item.created_at)}</span>
                      </div>
                    </div>

                    {item.entity_type === "incident" && (
                      <Link
                        href={`/app/incidents/${item.entity_id}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "xs",
                        })}
                      >
                        Review
                      </Link>
                    )}
                  </div>
                ))}
              </div>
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
      <PageHeader
        title={`Welcome, ${user?.full_name ?? "Administrator"}`}
        description="Institution incident queues remain scoped to local administrators. Use the platform controls below to manage institutions and audit history."
      />

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Platform administration</CardTitle>
          <CardDescription>
            Onboard institutions, issue administrator invitation codes, and inspect platform audit records.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Link
            href="/app/users"
            className={buttonVariants({ variant: "default" })}
          >
            Manage institutions and admins
          </Link>
          <Link
            href="/app/audit-logs"
            className={buttonVariants({ variant: "outline" })}
          >
            View global audit logs
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
