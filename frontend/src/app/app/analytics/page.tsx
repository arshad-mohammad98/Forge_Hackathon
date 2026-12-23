"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Activity,
  Bot,
  CheckSquare,
  Download,
  FileSpreadsheet,
  Network,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { ReportingActivityHeatmap } from "@/components/app/analytics/activity-heatmap";
import {
  CampaignsAndInvestigationsSection,
  IncidentDistributionsSection,
  IncidentTrendsCard,
  ResponseTimesSection,
} from "@/components/app/analytics/charts-sections";
import { DepartmentAttentionPanel } from "@/components/app/analytics/department-attention-panel";
import { AnalyticsFilterBar } from "@/components/app/analytics/filter-bar";
import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import {
  MotionCountUp,
  MotionFeedbackBanner,
} from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { listInstitutionDepartments } from "@/lib/api/admin-incidents";
import {
  type AnalyticsBundleResponse,
  type AnalyticsFilterQuery,
  type ComparisonMetric,
  DEFAULT_REPORTING_TIMEZONE,
  buildAnalyticsUiQueryString,
  downloadAnalyticsExport,
  getAnalyticsBundle,
  parseAnalyticsFilterQuery,
} from "@/lib/api/analytics";
import { getDemoDepartments } from "@/lib/api/demo";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";
import { TONE_CLASSES, type PaletteTone } from "@/lib/motion";

const METRIC_TONE: Record<string, PaletteTone> = {
  incidents_reported: "blue",
  open_incidents: "amber",
  high_critical_reported: "coral",
  resolved_in_period: "teal",
  active_investigations: "violet",
  pending_approvals: "amber",
  potential_campaigns: "coral",
  affected_departments: "blue",
};

function MiniSparkline({ values }: { values: number[] }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(1, ...values);
  const w = 72;
  const h = 22;
  const step = w / (values.length - 1);
  const pts = values
    .map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`)
    .join(" ");
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="shrink-0 text-primary"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

function MetricOverviewCard({ metric }: { metric: ComparisonMetric }) {
  const tone = METRIC_TONE[metric.key] ?? "blue";
  const isNoPrev = metric.comparison_status === "no_previous_data";
  const isPositive =
    metric.comparison_status === "compared" && (metric.absolute_change ?? 0) > 0;
  const isNegative =
    metric.comparison_status === "compared" && (metric.absolute_change ?? 0) < 0;

  return (
    <Card accent={tone} interactive>
      <CardHeader className="pb-1">
        <div className="flex items-start justify-between gap-2">
          <CardDescription className="text-xs font-medium text-foreground">
            {metric.label}
          </CardDescription>
          <Badge variant="outline" className="shrink-0 text-[10px] font-normal">
            {metric.metric_kind === "period" ? "Period" : "Stock"}
          </Badge>
        </div>
        <div className="mt-1 flex items-end justify-between gap-2">
          <p className="font-serif text-3xl font-semibold tracking-tight text-foreground">
            <MotionCountUp value={metric.value} />
          </p>
          <MiniSparkline values={metric.sparkline} />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-1.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span
            className={
              isNoPrev
                ? "text-muted-foreground"
                : isPositive
                  ? metric.key === "resolved_in_period"
                    ? "font-medium text-teal-dark"
                    : "font-medium text-coral-dark"
                  : isNegative
                    ? "font-medium text-primary-dark"
                    : "text-muted-foreground"
            }
          >
            {metric.change_label}
          </span>
          {metric.previous_value !== null && (
            <span className="font-mono text-[11px] text-muted-foreground">
              Prior: {metric.previous_value}
            </span>
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {metric.explanation}
        </p>
        <div className="pt-1">
          <Link
            href={metric.link_href}
            className="text-[11px] font-medium text-primary hover:underline"
          >
            View matching records
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

function SecurityAnalyticsContent() {
  const { user, demoSessionEpoch } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const wakeState = useBackendReadiness();

  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState<AnalyticsFilterQuery>(() =>
    parseAnalyticsFilterQuery(searchParams),
  );
  const [departments, setDepartments] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [bundle, setBundle] = useState<AnalyticsBundleResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [exportBusy, setExportBusy] = useState<"pdf" | "csv" | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [exportErr, setExportErr] = useState<string | null>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    let active = true;
    const isDemo = Boolean(user?.is_demo);
    const instId = user?.institution_id;
    const loader = isDemo
      ? getDemoDepartments().catch(() => [])
      : instId
        ? listInstitutionDepartments(instId).catch(() => [])
        : Promise.resolve([]);
    loader.then((rows) => {
      if (!active) return;
      setDepartments(rows.map((d) => ({ id: d.id, name: d.name })));
    });
    return () => {
      active = false;
    };
  }, [user?.institution_id, user?.is_demo, demoSessionEpoch]);

  const fetchAnalytics = useCallback(
    async (activeQuery: AnalyticsFilterQuery, signal?: AbortSignal) => {
      const res = await fetchWithColdStartRecovery(
        () => getAnalyticsBundle(activeQuery),
        { signal },
      );
      return res;
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchAnalytics(query, controller.signal)
      .then((res) => {
        if (!active) return;
        setBundle(res);
        setError(null);
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setError(err);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [query, demoSessionEpoch, fetchAnalytics]);

  const applyFilterChange = (next: AnalyticsFilterQuery) => {
    setRefreshing(true);
    setQuery(next);
    const qs = buildAnalyticsUiQueryString(next);
    router.replace(qs ? `/app/analytics?${qs}` : "/app/analytics", {
      scroll: false,
    });
  };

  const resetFilters = () => {
    applyFilterChange({
      date_range: "30d",
      tz: DEFAULT_REPORTING_TIMEZONE,
    });
  };

  const handleQuickExport = async (format: "pdf" | "csv") => {
    setExportBusy(format);
    setExportErr(null);
    setExportMsg(null);
    try {
      const blob = await downloadAnalyticsExport(format, query);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const endSlug = bundle?.filters.date_to || "report";
      link.href = url;
      link.download =
        format === "pdf"
          ? `campusguard-security-report-${endSlug}.pdf`
          : `campusguard-analytics-${endSlug}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportMsg(
        format === "pdf"
          ? "Executive PDF report generated and logged to audit history."
          : "Safe anonymized CSV exported and logged to audit history.",
      );
      setRefreshing(true);
      const updated = await getAnalyticsBundle(query);
      setBundle(updated);
      setRefreshing(false);
    } catch (err) {
      setExportErr(
        err instanceof ApiError
          ? err.message
          : `Unable to export ${format.toUpperCase()} report right now.`,
      );
    } finally {
      setExportBusy(null);
    }
  };

  const resolvedDepartments = useMemo(() => {
    if (departments.length > 0) return departments;
    return (bundle?.departments.departments ?? []).map((d) => ({
      id: d.department_id,
      name: d.department_name,
    }));
  }, [departments, bundle?.departments.departments]);

  const reportsHref = useMemo(() => {
    const qs = buildAnalyticsUiQueryString(query);
    return qs ? `/app/analytics/reports?${qs}` : "/app/analytics/reports";
  }, [query]);

  if (loading && !bundle) {
    return (
      <div className="flex flex-col gap-6">
        <BackendStartupBanner
          wakeState={wakeState}
          showImmediately={false}
          onRetry={() => {
            void retryBackendConnection().then((ok) => {
              if (ok) applyFilterChange({ ...query });
            });
          }}
        />
        <div className="skeleton-shimmer h-16 rounded-md" />
        <CardGridSkeleton count={4} />
        <TableRowsSkeleton rows={6} />
      </div>
    );
  }

  if (error && !bundle) {
    return (
      <PortalErrorState
        error={error}
        onRetry={() => applyFilterChange({ ...query })}
      />
    );
  }

  if (!bundle) return null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Security analytics"
        badge={bundle.filters.is_demo ? "Synthetic demo telemetry" : undefined}
        description="Institution-wide trends, department security attention, submission heatmap, response latencies, campaigns, and investigation metrics."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => applyFilterChange({ ...query })}
              disabled={refreshing}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleQuickExport("csv")}
              disabled={exportBusy !== null}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {exportBusy === "csv" ? "Exporting..." : "Safe CSV"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleQuickExport("pdf")}
              disabled={exportBusy !== null}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {exportBusy === "pdf" ? "Generating..." : "PDF report"}
            </Button>
            <Link
              href={reportsHref}
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              Executive reports
            </Link>
          </>
        }
      />

      {/* Cross-Module Quick Navigation */}
      <nav
        aria-label="Security operations navigation"
        className="flex flex-wrap items-center gap-2 text-xs"
      >
        <Link
          href="/app"
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          Security overview
        </Link>
        <a
          href="#department-attention"
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          Department insights
        </a>
        <Link
          href="/app/incidents"
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          <ShieldAlert className="size-3" aria-hidden="true" />
          Incident queue
        </Link>
        <Link
          href="/app/threat-graph"
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          <Network className="size-3" aria-hidden="true" />
          Threat graph
        </Link>
        <Link
          href="/app/ai-analyst"
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          <Bot className="size-3" aria-hidden="true" />
          AI analyst
        </Link>
        <Link
          href="/app/approvals"
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          <CheckSquare className="size-3" aria-hidden="true" />
          Approval queue
        </Link>
        <Link
          href="/app/audit-logs"
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          <ScrollText className="size-3" aria-hidden="true" />
          Audit logs
        </Link>
        <Link
          href={reportsHref}
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          <FileSpreadsheet className="size-3" aria-hidden="true" />
          Reports &amp; exports
        </Link>
      </nav>

      <MotionFeedbackBanner show={Boolean(exportMsg)} tone="success">
        {exportMsg}
      </MotionFeedbackBanner>
      <MotionFeedbackBanner show={Boolean(exportErr)} tone="danger">
        {exportErr}
      </MotionFeedbackBanner>

      {/* Global Synchronized Filter Bar */}
      <AnalyticsFilterBar
        query={query}
        filtersMeta={bundle.filters}
        departments={resolvedDepartments}
        onChange={applyFilterChange}
        onReset={resetFilters}
        disabled={refreshing}
      />

      {/* Automatic Executive Summary */}
      <Card accent="blue">
        <CardHeader className="flex flex-col gap-2 border-b border-border sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="font-serif text-lg">
                Automatic executive summary
              </CardTitle>
              <Badge variant="secondary">
                {bundle.executive_summary.summary_source === "gemini_sanitized_aggregates"
                  ? "Sanitized AI-phrased summary"
                  : "Deterministic metric template"}
              </Badge>
            </div>
            <CardDescription>
              Synthesized directly from computed institution counts in {bundle.filters.timezone} ({bundle.data_mode_label}).
            </CardDescription>
          </div>
          {!bundle.filters.is_demo && !query.use_ai_summary && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => applyFilterChange({ ...query, use_ai_summary: true })}
              disabled={refreshing}
              title={bundle.executive_summary.gemini_eligibility_reason}
            >
              <Sparkles className="size-3" aria-hidden="true" />
              Optional AI phrasing
            </Button>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-foreground">
            {bundle.executive_summary.text}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-md border border-border bg-background/60 p-3 text-xs">
              <p className="font-semibold text-foreground">Key observed highlights</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                {bundle.executive_summary.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-3 text-xs">
              <p className="font-semibold text-foreground">
                Attention priorities &amp; disclosures
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                {bundle.executive_summary.attention_areas.length > 0 ? (
                  bundle.executive_summary.attention_areas.map((item) => (
                    <li key={item}>{item}</li>
                  ))
                ) : (
                  <li>No priority campaign or unresolved high-severity escalations active.</li>
                )}
                {bundle.executive_summary.limitations.slice(0, 2).map((lim) => (
                  <li key={lim}>{lim}</li>
                ))}
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Executive Overview: Period vs Stock KPI Cards */}
      <section aria-label="Executive overview metrics" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-xl font-semibold text-foreground">
            Executive security overview
          </h2>
          <span className="text-xs text-muted-foreground">
            Period metrics compare against {bundle.filters.previous_date_from} to{" "}
            {bundle.filters.previous_date_to}; Stock metrics show live queue backlog.
          </span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {bundle.overview.metrics.map((metric) => (
            <MetricOverviewCard key={metric.key} metric={metric} />
          ))}
        </div>
      </section>

      {/* Incident Trend Analysis */}
      <IncidentTrendsCard
        data={bundle.trends}
        filtersMeta={bundle.filters}
        mounted={mounted}
      />

      {/* Department Security Attention */}
      <DepartmentAttentionPanel
        data={bundle.departments}
        filtersMeta={bundle.filters}
        mounted={mounted}
      />

      {/* Incident Distributions */}
      <IncidentDistributionsSection
        data={bundle.distribution}
        filtersMeta={bundle.filters}
        mounted={mounted}
      />

      {/* Reporting Activity Heatmap */}
      <ReportingActivityHeatmap
        data={bundle.heatmap}
        filtersMeta={bundle.filters}
      />

      {/* Response & Resolution Analytics */}
      <ResponseTimesSection
        data={bundle.response_times}
        mounted={mounted}
      />

      {/* M4 Campaigns & M5 Investigation/Approval Analytics */}
      <CampaignsAndInvestigationsSection
        campaigns={bundle.campaigns}
        investigations={bundle.investigations}
      />

      {/* Recent Security Activity Timeline */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-border">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`flex size-8 items-center justify-center rounded-md ${TONE_CLASSES.blue.iconBox}`}
            >
              <Activity className="size-4" strokeWidth={1.75} />
            </span>
            <div>
              <CardTitle className="font-serif text-lg">
                Recent security activity
              </CardTitle>
              <CardDescription>
                Chronological authorized workflow and governance milestones (sensitive content omitted).
              </CardDescription>
            </div>
          </div>
          <Link
            href="/app/audit-logs"
            className="text-xs font-medium text-primary hover:underline"
          >
            Full audit log
          </Link>
        </CardHeader>
        <CardContent>
          {bundle.recent_activity.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No recent security events recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {bundle.recent_activity.map((item) => (
                <div
                  key={`${item.source}-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-[11px] font-normal">
                        {item.label}
                      </Badge>
                      <span className="text-sm text-foreground">{item.summary}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatPortalDateTime(item.created_at)}
                    </p>
                  </div>
                  {item.target_href && (
                    <Link
                      href={item.target_href}
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                    >
                      Open record
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SecurityAnalyticsPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <Suspense fallback={<CardGridSkeleton count={4} />}>
        <SecurityAnalyticsContent />
      </Suspense>
    </RoleGuard>
  );
}
