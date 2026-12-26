"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Clock3,
  Info,
  KeyRound,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "cn";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import { EventTimelinePanel } from "@/components/app/security-monitoring/event-timeline-panel";
import { ExposureSimulatorPanel } from "@/components/app/security-monitoring/exposure-simulator-panel";
import { NetworkAnomalyPanel } from "@/components/app/security-monitoring/network-anomaly-panel";
import { MotionCountUp } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatApiError } from "@/lib/api/error-messages";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import {
  getSecurityMonitoringOverview,
  type MonitoringEventItem,
  type MonitoringEventStatus,
  type MonitoringEventType,
  type MonitoringExposureItem,
  type MonitoringOverviewResponse,
  type MonitoringScenarioKey,
  resetMonitoringSimulation,
  selectMonitoringScenario,
} from "@/lib/api/security-monitoring";
import type { IncidentSeverity } from "@/lib/api/types";
import { useAuth } from "@/lib/auth";
import { pluralCount } from "@/lib/format";
import { TONE_CLASSES } from "@/lib/motion";

const SEVERITY_FILLS: Record<IncidentSeverity, string> = {
  critical: "var(--danger)",
  high: "var(--amber)",
  medium: "var(--primary)",
  low: "var(--teal)",
};

function SecurityMonitoringContent() {
  const searchParams = useSearchParams();
  const initialSection = searchParams.get("section") ?? "";
  const { demoSessionEpoch } = useAuth();
  const wakeState = useBackendReadiness();

  const [mounted, setMounted] = useState(false);
  const [data, setData] = useState<MonitoringOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [switchingScenario, setSwitchingScenario] =
    useState<MonitoringScenarioKey | null>(null);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Event filters & pagination
  const limit = 10;
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [department, setDepartment] = useState("all");
  const [eventType, setEventType] = useState("all");
  const [severity, setSeverity] = useState("all");
  const [reviewStatus, setReviewStatus] = useState("all");

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(search);
      setOffset(0);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!initialSection || loading) return;
    const idMap: Record<string, string> = {
      exposures: "exposure-simulator",
      anomalies: "network-anomalies",
      timeline: "event-timeline",
    };
    const targetId = idMap[initialSection];
    if (targetId) {
      document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth" });
    }
  }, [initialSection, loading]);

  const fetchOverview = useCallback(
    async (signal?: AbortSignal) => {
      return fetchWithColdStartRecovery(
        () =>
          getSecurityMonitoringOverview(
            {
              date_from: dateFrom || undefined,
              date_to: dateTo || undefined,
              department: department !== "all" ? department : undefined,
              event_type:
                eventType !== "all"
                  ? (eventType as MonitoringEventType)
                  : undefined,
              severity:
                severity !== "all" ? (severity as IncidentSeverity) : undefined,
              review_status:
                reviewStatus !== "all"
                  ? (reviewStatus as MonitoringEventStatus)
                  : undefined,
              search: appliedSearch || undefined,
              limit,
              offset,
            },
            signal,
          ),
        { signal },
      );
    },
    [
      dateFrom,
      dateTo,
      department,
      eventType,
      severity,
      reviewStatus,
      appliedSearch,
      offset,
    ],
  );

  const loadData = useCallback(
    async (showFullLoader = false) => {
      if (showFullLoader) setLoading(true);
      else setRefreshing(true);
      try {
        const res = await fetchOverview();
        setData(res);
        setError(null);
        setBannerError(null);
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          if (data) {
            setBannerError(
              formatApiError(err, "Unable to refresh monitoring telemetry."),
            );
          } else {
            setError(err);
          }
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchOverview, data],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchOverview(controller.signal)
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
        setBannerError(null);
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        if (data) {
          setBannerError(
            formatApiError(err, "Unable to filter monitoring telemetry."),
          );
        } else {
          setError(err);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchOverview, demoSessionEpoch]);

  const handleSelectScenario = async (scenarioKey: MonitoringScenarioKey) => {
    if (switchingScenario || resetting) return;
    setSwitchingScenario(scenarioKey);
    setBannerError(null);
    try {
      await selectMonitoringScenario(scenarioKey);
      setOffset(0);
      setDepartment("all");
      setEventType("all");
      setSeverity("all");
      setReviewStatus("all");
      setSearch("");
      const fresh = await getSecurityMonitoringOverview({
        scenario: scenarioKey,
        limit,
        offset: 0,
      });
      setData(fresh);
    } catch (err) {
      setBannerError(formatApiError(err, "Unable to switch anomaly scenario."));
    } finally {
      setSwitchingScenario(null);
    }
  };

  const handleResetSimulation = async () => {
    if (resetting || switchingScenario) return;
    setResetting(true);
    setBannerError(null);
    try {
      const fresh = await resetMonitoringSimulation();
      setData(fresh);
      setOffset(0);
      setDepartment("all");
      setEventType("all");
      setSeverity("all");
      setReviewStatus("all");
      setSearch("");
    } catch (err) {
      setBannerError(formatApiError(err, "Unable to reset M7 simulation."));
    } finally {
      setResetting(false);
    }
  };

  const handleResetFilters = () => {
    setSearch("");
    setAppliedSearch("");
    setDateFrom("");
    setDateTo("");
    setDepartment("all");
    setEventType("all");
    setSeverity("all");
    setReviewStatus("all");
    setOffset(0);
  };

  const handleExposureUpdated = (updated: MonitoringExposureItem) => {
    setData((prev) => {
      if (!prev) return prev;
      const nextExposures = prev.exposures.map((item) =>
        item.id === updated.id ? updated : item,
      );
      return {
        ...prev,
        exposures: nextExposures,
        metrics: {
          ...prev.metrics,
          unresolved_exposures_count: nextExposures.filter(
            (e) =>
              e.exposure_status === "exposed" &&
              e.review_status === "unresolved",
          ).length,
        },
      };
    });
  };

  const handleEventUpdated = (updated: MonitoringEventItem) => {
    setData((prev) => {
      if (!prev) return prev;
      const nextEvents = prev.events.map((item) =>
        item.id === updated.id ? updated : item,
      );
      return {
        ...prev,
        events: nextEvents,
      };
    });
    void loadData(false);
  };

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Security monitoring"
          description="Loading simulated campus telemetry, fictional exposure simulator, and statistical network anomaly baseline..."
        />
        <BackendStartupBanner
          wakeState={wakeState}
          showImmediately={false}
          onRetry={() => {
            void retryBackendConnection().then((ok) => {
              if (ok) void loadData(true);
            });
          }}
        />
        <CardGridSkeleton count={4} />
        <TableRowsSkeleton rows={4} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Security monitoring"
          description="Simulated educational exposure checks and synthetic campus anomaly telemetry."
        />
        <PortalErrorState
          error={error}
          onRetry={() => void loadData(true)}
        />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Security monitoring"
        description="Explore simulated campus exposure checks, statistical network anomalies, and chronological synthetic event review workflows."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadData(false)}
              disabled={refreshing}
            >
              <RefreshCw
                className={cn("size-4", refreshing && "animate-spin")}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleResetSimulation}
              disabled={resetting}
            >
              <RotateCcw className="size-4" strokeWidth={1.6} aria-hidden="true" />
              {resetting ? "Resetting..." : "Reset simulation"}
            </Button>
            <Link
              href="/app/ai-analyst"
              className={buttonVariants({ variant: "default" })}
            >
              Open AI Analyst
            </Link>
          </>
        }
      />

      {/* Simulated Telemetry Disclosure Strip + Quick Section Anchors */}
      <Card accent="amber">
        <CardContent className="flex flex-col gap-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="warning">{data.telemetry_banner}</Badge>
              <span className="text-xs text-muted-foreground">
                Last updated: {formatPortalDateTime(data.last_updated_at)}
              </span>
              {data.is_demo_workspace && (
                <Badge variant="default">Isolated Demo Workspace</Badge>
              )}
            </div>
            <nav
              aria-label="Monitoring sections"
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              <a
                href="#exposure-simulator"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Exposure simulator
              </a>
              <a
                href="#network-anomalies"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Network anomalies
              </a>
              <a
                href="#event-timeline"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Event timeline
              </a>
              <Link
                href="/app/security"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Login signals (M3)
              </Link>
              <Link
                href={`/app/digital-twin?m7_scenario=${encodeURIComponent(data.active_scenario)}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Digital twin (M8)
              </Link>
            </nav>
          </div>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-amber-dark" aria-hidden="true" />
            <span>{data.telemetry_disclaimer}</span>
          </p>
          {bannerError && (
            <p role="alert" className="text-xs text-danger">
              {bannerError}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Predefined Scenario Switcher */}
      <section aria-label="Simulation scenarios" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-lg font-medium text-foreground">
            Predefined anomaly scenarios
          </h2>
          <span className="text-xs text-muted-foreground">
            Switch scenarios to recompute baselines, statistical deviations, fictional exposures, and events
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {data.available_scenarios.map((scen) => {
            const active = data.active_scenario === scen.key;
            const busy = switchingScenario === scen.key;
            return (
              <button
                key={scen.key}
                type="button"
                disabled={Boolean(switchingScenario) || resetting}
                onClick={() => void handleSelectScenario(scen.key)}
                className={cn(
                  "flex flex-col justify-between rounded-lg border p-3.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary-tint/75 shadow-sm"
                    : "border-border bg-surface hover:bg-background hover:shadow-sm",
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={active ? "default" : "secondary"}>
                      {busy
                        ? "Loading..."
                        : active
                          ? "Active scenario"
                          : scen.highlight_badge}
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-foreground">
                    {scen.label}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {scen.short_description}
                  </p>
                </div>
                <p className="mt-2 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                  {scen.expected_baseline_note}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4 Telemetry KPI Cards Derived From Underlying Synthetic Dataset */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card accent="blue" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Simulated security events
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.blue.iconBox}`}
              >
                <ShieldAlert className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-primary-dark">
              <MotionCountUp value={data.metrics.simulated_event_count} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Simulated Campus Telemetry ({data.metrics.total_scenario_events} in scenario)
          </CardContent>
        </Card>

        <Card accent="teal" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Exposure findings
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.teal.iconBox}`}
              >
                <KeyRound className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-teal-dark">
              <MotionCountUp value={data.metrics.exposure_findings_count} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Across {data.metrics.total_exposure_accounts} fictional accounts ({data.metrics.unresolved_exposures_count} unresolved)
          </CardContent>
        </Card>

        <Card accent="coral" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Anomaly indicators
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.coral.iconBox}`}
              >
                <Activity className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-coral-dark">
              <MotionCountUp value={data.metrics.anomaly_count} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Peak z-score:{" "}
            {data.network_anomalies.peak_z_score >= 0
              ? `+${data.network_anomalies.peak_z_score}`
              : data.network_anomalies.peak_z_score}{" "}
            sigma
          </CardContent>
        </Card>

        <Card accent="amber" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Events requiring review
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.amber.iconBox}`}
              >
                <Clock3 className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-amber-dark">
              <MotionCountUp value={data.metrics.events_requiring_review} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {pluralCount(
              data.metrics.linked_incidents_count,
              "event",
            )} escalated to demonstration{" "}
            {data.metrics.linked_incidents_count === 1
              ? "incident"
              : "incidents"}
          </CardContent>
        </Card>
      </section>

      {/* Severity Distribution & Department Event Breakdown */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card accent="blue">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Simulated severity distribution</CardTitle>
              <Badge variant="outline">Simulated Telemetry</Badge>
            </div>
            <CardDescription>
              Count of active scenario events matching current filters by severity
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-56 w-full">
              {mounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.severity_distribution}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={{ stroke: "var(--border)" }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--surface)",
                        borderColor: "var(--border)",
                        borderRadius: "6px",
                        fontSize: "12px",
                        color: "var(--foreground)",
                      }}
                    />
                    <Bar
                      dataKey="count"
                      name="Simulated events"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {data.severity_distribution.map((item) => (
                        <Cell
                          key={item.severity}
                          fill={SEVERITY_FILLS[item.severity]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full w-full rounded-md bg-background" />
              )}
            </div>
          </CardContent>
        </Card>

        <Card accent="violet">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Department-wise simulated breakdown</CardTitle>
              <Badge variant="outline">Simulated Telemetry</Badge>
            </div>
            <CardDescription>
              Simulated events, unresolved reviews, and statistical baseline deviations
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Department</th>
                    <th className="px-2 py-2 font-medium">Events</th>
                    <th className="px-2 py-2 font-medium">Open review</th>
                    <th className="px-2 py-2 font-medium">Obs vs Base</th>
                    <th className="py-2 pl-2 font-medium">Deviation</th>
                  </tr>
                </thead>
                <tbody>
                  {data.department_breakdown.map((dept) => (
                    <tr
                      key={dept.department_name}
                      className="border-b border-border/60 last:border-b-0"
                    >
                      <td className="py-2.5 pr-3 font-medium text-foreground">
                        {dept.department_name}
                      </td>
                      <td className="px-2 py-2.5 text-foreground">
                        {dept.event_count}
                      </td>
                      <td className="px-2 py-2.5 text-foreground">
                        {dept.open_review_count}
                      </td>
                      <td className="px-2 py-2.5 text-muted-foreground">
                        {dept.observed_activity} vs {dept.expected_baseline}
                      </td>
                      <td className="py-2.5 pl-2">
                        <Badge
                          variant={
                            dept.z_score >= 2.5
                              ? "warning"
                              : dept.z_score >= 1.5
                                ? "default"
                                : "secondary"
                          }
                        >
                          {dept.deviation_pct >= 0
                            ? `+${dept.deviation_pct}%`
                            : `${dept.deviation_pct}%`}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Network Anomaly Visualization */}
      <NetworkAnomalyPanel panel={data.network_anomalies} mounted={mounted} />

      {/* Account Exposure Simulator */}
      <ExposureSimulatorPanel
        exposures={data.exposures}
        onExposureUpdated={handleExposureUpdated}
      />

      {/* Interactive Chronological Security Event Timeline */}
      <EventTimelinePanel
        events={data.events}
        totalMatching={data.total_matching_events}
        limit={data.limit}
        offset={data.offset}
        availableDepartments={data.available_departments}
        canCreateDemoIncident={data.can_create_demo_incident}
        demoRestrictionNotice={data.demo_restriction_notice}
        search={search}
        dateFrom={dateFrom}
        dateTo={dateTo}
        department={department}
        eventType={eventType}
        severity={severity}
        reviewStatus={reviewStatus}
        onSearchChange={setSearch}
        onDateFromChange={(v) => {
          setDateFrom(v);
          setOffset(0);
        }}
        onDateToChange={(v) => {
          setDateTo(v);
          setOffset(0);
        }}
        onDepartmentChange={(v) => {
          setDepartment(v);
          setOffset(0);
        }}
        onEventTypeChange={(v) => {
          setEventType(v);
          setOffset(0);
        }}
        onSeverityChange={(v) => {
          setSeverity(v);
          setOffset(0);
        }}
        onReviewStatusChange={(v) => {
          setReviewStatus(v);
          setOffset(0);
        }}
        onResetFilters={handleResetFilters}
        onPageChange={(next) => setOffset(next)}
        onEventUpdated={handleEventUpdated}
        onDemoIncidentCreated={() => void loadData(false)}
      />

      {/* Cross-module footer note protecting real M6 analytics */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-4 py-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <AlertTriangle className="size-3.5 text-primary" aria-hidden="true" />
          Monitoring simulations stay isolated from institutional analytics &amp; exports (M6).
        </span>
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/app/awareness?module=${encodeURIComponent(
              data.network_anomalies.scenario_key === "auth_burst"
                ? "mfa"
                : data.network_anomalies.scenario_key === "after_hours"
                  ? "wifi_device_safety"
                  : data.network_anomalies.scenario_key === "traffic_spike"
                    ? "incident_reporting"
                    : "phishing",
            )}`}
            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
          >
            <BookOpen className="size-3" aria-hidden="true" />
            Matching M9 awareness module
          </Link>
          <Link
            href="/app/predictions"
            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
          >
            <TrendingUp className="size-3" aria-hidden="true" />
            Predictive intelligence (M9)
          </Link>
          <Link
            href="/app/analytics"
            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
          >
            <BarChart3 className="size-3" aria-hidden="true" />
            Security analytics (M6)
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function SecurityMonitoringPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <Suspense fallback={<CardGridSkeleton count={4} />}>
        <SecurityMonitoringContent />
      </Suspense>
    </RoleGuard>
  );
}
