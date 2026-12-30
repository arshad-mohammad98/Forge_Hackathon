"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  CheckCircle2,
  CheckSquare,
  Clock3,
  FileSpreadsheet,
  Network,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import {
  MotionCountUp,
  MotionFeedbackBanner,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import { PageHeader } from "@/components/app/page-header";
import { pluralCount } from "@/lib/format";
import { TONE_CLASSES } from "@/lib/motion";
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
import {
  type AnalyticsBundleResponse,
  formatDurationCompact,
  getAnalyticsBundle,
} from "@/lib/api/analytics";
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
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import {
  getSecurityMonitoringOverview,
  type MonitoringOverviewResponse,
} from "@/lib/api/security-monitoring";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[1]}/${parts[2]}`;
}

function formatDepartmentAxisLabel(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= 12) return trimmed;
  const words = trimmed
    .replace(/\band\b/gi, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    const abbr = words.map((w) => w[0]?.toUpperCase() ?? "").join("");
    if (abbr.length >= 2 && abbr.length <= 5) {
      return abbr;
    }
  }
  return `${trimmed.slice(0, 11)}…`;
}

function AdminDashboardContent() {
  const { demoSessionEpoch } = useAuth();
  const prefersReduced = useSafeReducedMotion();
  const wakeState = useBackendReadiness();
  const [mounted, setMounted] = useState(false);
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [timeseries, setTimeseries] = useState<DashboardTimeseriesResponse | null>(
    null,
  );
  const [departments, setDepartments] = useState<DepartmentRiskItem[]>([]);
  const [activity, setActivity] = useState<RecentActivityItem[]>([]);
  const [analyticsSnap, setAnalyticsSnap] =
    useState<AnalyticsBundleResponse | null>(null);
  const [monitoringSnap, setMonitoringSnap] =
    useState<MonitoringOverviewResponse | null>(null);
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
    const opts = { bypassCache: !isInitial };
    try {
      const [sumRes, tsRes, deptRes, actRes, snapRes, monRes] = await fetchWithColdStartRecovery(
        () =>
          Promise.all([
            getAdminDashboardSummary(opts),
            getAdminDashboardTimeseries(30, opts),
            getAdminDepartmentRisk(opts),
            getAdminRecentActivity(opts),
            getAnalyticsBundle({ date_range: "30d" }, opts).catch(() => null),
            getSecurityMonitoringOverview({ limit: 4 }).catch(() => null),
          ]),
      );
      setSummary(sumRes);
      setTimeseries(tsRes);
      setDepartments(deptRes);
      setActivity(actRes);
      setAnalyticsSnap(snapRes);
      setMonitoringSnap(monRes);
      setError(null);
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        setError(err);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () =>
        Promise.all([
          getAdminDashboardSummary(),
          getAdminDashboardTimeseries(30),
          getAdminDepartmentRisk(),
          getAdminRecentActivity(),
          getAnalyticsBundle({ date_range: "30d" }).catch(() => null),
          getSecurityMonitoringOverview({ limit: 4 }).catch(() => null),
        ]),
      { signal: controller.signal },
    )
      .then(([sumRes, tsRes, deptRes, actRes, snapRes, monRes]) => {
        if (!active) return;
        setSummary(sumRes);
        setTimeseries(tsRes);
        setDepartments(deptRes);
        setActivity(actRes);
        setAnalyticsSnap(snapRes);
        setMonitoringSnap(monRes);
        setError(null);
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [demoSessionEpoch]);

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
        <BackendStartupBanner
          wakeState={wakeState}
          showImmediately={false}
          onRetry={() => {
            void retryBackendConnection().then((ok) => {
              if (ok) void loadDashboard(true);
            });
          }}
        />
        <div className="skeleton-shimmer h-16 rounded-md" />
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
              href="/app/analytics"
              className={buttonVariants({ variant: "outline" })}
            >
              <BarChart3 className="size-4" strokeWidth={1.5} />
              Detailed analytics
            </Link>
            <Link
              href="/app/analytics/reports"
              className={buttonVariants({ variant: "outline" })}
            >
              <FileSpreadsheet className="size-4" strokeWidth={1.5} />
              Reports
            </Link>
            <Link
              href="/app/predictions"
              className={buttonVariants({ variant: "outline" })}
            >
              <TrendingUp className="size-4" strokeWidth={1.5} />
              Predictions
            </Link>
            <Link
              href="/app/awareness?tab=analytics"
              className={buttonVariants({ variant: "outline" })}
            >
              <BookOpen className="size-4" strokeWidth={1.5} />
              Awareness
            </Link>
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
        <Card accent="blue" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Total incidents
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.blue.iconBox}`}
              >
                <ShieldAlert className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-primary-dark">
              <MotionCountUp value={summary?.total_incidents ?? 0} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary?.avg_resolution_hours !== null &&
            summary?.avg_resolution_hours !== undefined
              ? `Average resolution: ${summary.avg_resolution_hours.toFixed(1)} hrs`
              : "No resolved baseline yet"}
          </CardContent>
        </Card>

        <Card accent="coral" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                High or critical open
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.coral.iconBox}`}
              >
                <AlertTriangle className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-coral-dark">
              <MotionCountUp value={summary?.high_critical_open ?? 0} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {criticalCount} critical · {highCount} high overall
          </CardContent>
        </Card>

        <Card accent="amber" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Open triage queue
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.amber.iconBox}`}
              >
                <Clock3 className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-amber-dark">
              <MotionCountUp value={summary?.open_incidents ?? 0} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {newCount} new · {underReviewCount} review · {investigatingCount}{" "}
            investigating
          </CardContent>
        </Card>

        <Card accent="teal" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Resolved in last 7 days
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.teal.iconBox}`}
              >
                <CheckCircle2 className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-teal-dark">
              <MotionCountUp value={summary?.resolved_last_7_days ?? 0} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {(summary?.by_status?.resolved ?? 0) +
              (summary?.by_status?.closed ?? 0)}{" "}
            total resolved or closed
          </CardContent>
        </Card>
      </section>

      {/* Executive Analytics Snapshot Strip */}
      {analyticsSnap && (
        <Card accent="blue">
          <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-foreground">
                  30-day executive summary ({analyticsSnap.filters.timezone})
                </p>
                <span className="text-xs text-muted-foreground">
                  · Median resolution:{" "}
                  {formatDurationCompact(
                    analyticsSnap.response_times.median_time_to_resolution_hours,
                  )}{" "}
                  · Potential campaigns:{" "}
                  {analyticsSnap.campaigns.potential_campaigns_count}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {analyticsSnap.executive_summary.text}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/app/threat-graph"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Network className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Threat graph
              </Link>
              <Link
                href="/app/analytics"
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                <BarChart3 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Open analytics
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {/* AI Analyst & Human Approval Summary */}
      <Card accent="violet">
        <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.violet.iconBox}`}
            >
              <Bot className="size-4" strokeWidth={1.75} />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">
                AI Security Analyst and human approvals
              </p>
              <p className="text-xs text-muted-foreground">
                {pluralCount(summary?.active_investigations ?? 0, "active investigation")} ·{" "}
                {summary?.high_priority_investigations ?? 0} high/critical priority ·{" "}
                <span className="font-semibold text-foreground">
                  {pluralCount(summary?.pending_recommendations ?? 0, "pending recommendation")}
                </span>{" "}
                awaiting human decision
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/app/ai-analyst"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Bot className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Open AI Analyst
            </Link>
            <Link
              href="/app/approvals"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <CheckSquare className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Review approvals ({summary?.pending_recommendations ?? 0})
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Module M7 Educational Security Monitoring Summary */}
      {monitoringSnap && (
        <Card accent="teal">
          <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.teal.iconBox}`}
              >
                <Activity className="size-4" strokeWidth={1.75} />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    Security monitoring (M7 simulator)
                  </p>
                  <Badge variant="outline">Simulated Campus Telemetry</Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Scenario: {monitoringSnap.network_anomalies.scenario_title} ·{" "}
                  {pluralCount(monitoringSnap.metrics.events_requiring_review, "event")} awaiting review ·{" "}
                  {pluralCount(monitoringSnap.metrics.exposure_findings_count, "fictional exposure finding")}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/app/digital-twin"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Building2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Open digital twin (M8)
              </Link>
              <Link
                href="/app/security-monitoring"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Activity className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Open security monitoring
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recharts Visualizations */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card accent="blue">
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
                          boxShadow: "var(--shadow-md)",
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="count"
                        name="Incidents"
                        stroke="var(--chart-1)"
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4 }}
                        isAnimationActive={!prefersReduced}
                        animationDuration={800}
                        animationEasing="ease-out"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
                    No incidents reported in the past 30 days for your institution.
                  </div>
                )
              ) : (
                <div className="skeleton-shimmer h-full rounded-md" />
              )}
            </div>
          </CardContent>
        </Card>

        <Card accent="teal">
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
                        interval={0}
                        tickFormatter={formatDepartmentAxisLabel}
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
                          boxShadow: "var(--shadow-md)",
                        }}
                      />
                      <Bar
                        dataKey="risk_score"
                        name="Risk score"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReduced}
                        animationDuration={800}
                        animationEasing="ease-out"
                      >
                        {departments.map((dept, index) => {
                          const chartVars = [
                            "var(--chart-1)",
                            "var(--chart-2)",
                            "var(--chart-3)",
                            "var(--chart-4)",
                            "var(--chart-5)",
                          ];
                          return (
                            <Cell
                              key={dept.department_id}
                              fill={chartVars[index % chartVars.length]}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
                    No departmental incident risk scores recorded yet for this window.
                  </div>
                )
              ) : (
                <div className="skeleton-shimmer h-full rounded-md" />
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

              <MotionFeedbackBanner show={Boolean(announceError)} tone="danger">
                {announceError}
              </MotionFeedbackBanner>

              <MotionFeedbackBanner
                show={Boolean(announceSuccess)}
                tone="success"
              >
                {announceSuccess}
              </MotionFeedbackBanner>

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
                No recent triage events or audit activity recorded for your
                institution yet.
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
