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
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { AnalyticsFilterBar } from "@/components/app/analytics/filter-bar";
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
import { MotionFeedbackBanner } from "@/components/motion/primitives";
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
  DEFAULT_REPORTING_TIMEZONE,
  buildAnalyticsUiQueryString,
  downloadAnalyticsExport,
  formatDurationCompact,
  getAnalyticsBundle,
  parseAnalyticsFilterQuery,
} from "@/lib/api/analytics";
import { type AuditLogItem, listAuditLogs } from "@/lib/api/audit";
import { getDemoDepartments } from "@/lib/api/demo";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";
import { pluralCount } from "@/lib/format";

function SecurityReportsContent() {
  const { user, demoSessionEpoch } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const wakeState = useBackendReadiness();

  const [query, setQuery] = useState<AnalyticsFilterQuery>(() =>
    parseAnalyticsFilterQuery(searchParams),
  );
  const [departments, setDepartments] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [bundle, setBundle] = useState<AnalyticsBundleResponse | null>(null);
  const [exportAudits, setExportAudits] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [exportBusy, setExportBusy] = useState<"pdf" | "csv" | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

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

  const loadData = useCallback(
    async (activeQuery: AnalyticsFilterQuery, signal?: AbortSignal) => {
      const [bundleRes, auditRes] = await fetchWithColdStartRecovery(
        () =>
          Promise.all([
            getAnalyticsBundle(activeQuery),
            listAuditLogs({
              action: "analytics.report_exported",
              limit: 8,
              offset: 0,
            }),
          ]),
        { signal },
      );
      return [bundleRes, auditRes.items] as const;
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    loadData(query, controller.signal)
      .then(([bundleRes, auditRows]) => {
        if (!active) return;
        setBundle(bundleRes);
        setExportAudits(auditRows);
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
  }, [query, demoSessionEpoch, loadData]);

  const applyFilterChange = (next: AnalyticsFilterQuery) => {
    setRefreshing(true);
    setQuery(next);
    const qs = buildAnalyticsUiQueryString(next);
    router.replace(
      qs ? `/app/analytics/reports?${qs}` : "/app/analytics/reports",
      { scroll: false },
    );
  };

  const resetFilters = () => {
    applyFilterChange({
      date_range: "30d",
      tz: DEFAULT_REPORTING_TIMEZONE,
    });
  };

  const handleDownload = async (format: "pdf" | "csv") => {
    setExportBusy(format);
    setExportSuccess(null);
    setExportError(null);
    try {
      const blob = await downloadAnalyticsExport(format, query);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const slug = bundle?.filters.date_to || "report";
      a.href = url;
      a.download =
        format === "pdf"
          ? `campusguard-security-report-${slug}.pdf`
          : `campusguard-analytics-${slug}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setExportSuccess(
        format === "pdf"
          ? "Executive PDF downloaded and recorded in audit logs."
          : "Safe formula-protected CSV downloaded and recorded in audit logs.",
      );
      const auditRes = await listAuditLogs({
        action: "analytics.report_exported",
        limit: 8,
        offset: 0,
      });
      setExportAudits(auditRes.items);
    } catch (err) {
      setExportError(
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

  const analyticsBackHref = useMemo(() => {
    const qs = buildAnalyticsUiQueryString(query);
    return qs ? `/app/analytics?${qs}` : "/app/analytics";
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
        <CardGridSkeleton count={2} />
        <TableRowsSkeleton rows={4} />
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
        title="Security report exports"
        badge={bundle.filters.is_demo ? "Demonstration synthetic data" : undefined}
        description="Generate audit-logged executive PDF summaries and anonymized, formula-safe CSV datasets aligned with active filters."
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
              Refresh preview
            </Button>
            <Link
              href={analyticsBackHref}
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <BarChart3 className="size-3.5" aria-hidden="true" />
              Back to analytics
            </Link>
          </>
        }
      />

      {bundle.filters.is_demo && (
        <div className="flex items-start gap-2 rounded-md border border-amber/50 bg-amber-tint/70 px-4 py-3 text-xs text-amber-dark">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Demonstration report — synthetic data:</strong> Every PDF and CSV downloaded inside this temporary workspace carries an explicit synthetic demonstration notice.
          </span>
        </div>
      )}

      <MotionFeedbackBanner show={Boolean(exportSuccess)} tone="success">
        {exportSuccess}
      </MotionFeedbackBanner>
      <MotionFeedbackBanner show={Boolean(exportError)} tone="danger">
        {exportError}
      </MotionFeedbackBanner>

      <AnalyticsFilterBar
        query={query}
        filtersMeta={bundle.filters}
        departments={resolvedDepartments}
        onChange={applyFilterChange}
        onReset={resetFilters}
        showGranularity={false}
        disabled={refreshing}
      />

      {/* Export Cards */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card accent="blue">
          <CardHeader className="border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="size-4 text-primary" aria-hidden="true" />
                <CardTitle className="font-serif text-lg">
                  Executive PDF report
                </CardTitle>
              </div>
              <Badge variant="outline">Multi-page A4</Badge>
            </div>
            <CardDescription>
              Clean institutional briefing compiled server-side with lightweight vector typography and numbered footers.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ul className="list-disc space-y-1.5 pl-4 text-xs text-muted-foreground">
              <li>CampusGuard branding, institution name, timezone ({bundle.filters.timezone}), and generation timestamp</li>
              <li>Executive summary covering {bundle.overview.headline_stats.incidents_reported_period} period incidents and {bundle.overview.headline_stats.open_incidents} active open cases</li>
              <li>Type, severity, and workflow breakdowns with department attention scores</li>
              <li>Response medians ({formatDurationCompact(bundle.response_times.median_time_to_resolution_hours)} resolution), backlog aging, M4 campaigns, M5 approvals, limitations, and page numbers</li>
            </ul>
            <Button
              type="button"
              onClick={() => void handleDownload("pdf")}
              disabled={exportBusy !== null}
              className="w-full sm:w-auto"
            >
              <Download className="size-4" aria-hidden="true" />
              {exportBusy === "pdf"
                ? "Generating executive PDF..."
                : "Download Executive PDF"}
            </Button>
          </CardContent>
        </Card>

        <Card accent="teal">
          <CardHeader className="border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="size-4 text-teal-dark" aria-hidden="true" />
                <CardTitle className="font-serif text-lg">
                  Safe anonymized CSV export
                </CardTitle>
              </div>
              <Badge variant="outline">Max 5,000 rows · UTF-8</Badge>
            </div>
            <CardDescription>
              Spreadsheet-safe incident telemetry scoped to your active window and filters without personal identifiers or raw content.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ul className="list-disc space-y-1.5 pl-4 text-xs text-muted-foreground">
              <li>
                <strong>Included:</strong> Reference ID, local timestamps, department, category, severity, status, AI score/classification, resolution latency
              </li>
              <li>
                <strong>Strictly excluded:</strong> Raw report text descriptions, suspicious URLs, reporter names/emails, credentials, and IP addresses
              </li>
              <li>
                <strong>Formula safety:</strong> Leading <code className="font-mono">=</code>, <code className="font-mono">+</code>, <code className="font-mono">-</code>, and <code className="font-mono">@</code> characters neutralized automatically
              </li>
            </ul>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleDownload("csv")}
              disabled={exportBusy !== null}
              className="w-full sm:w-auto"
            >
              <Download className="size-4" aria-hidden="true" />
              {exportBusy === "csv"
                ? "Preparing safe CSV..."
                : "Download Safe CSV"}
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* Pre-Export Snapshot Summary */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            <CardTitle className="font-serif text-lg">
              Current report scope preview
            </CardTitle>
          </div>
          <CardDescription>
            Verified figures matching active filters before export ({bundle.filters.date_from} to {bundle.filters.date_to}).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-foreground">
            {bundle.executive_summary.text}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary">
              Institution: {bundle.filters.institution_name}
            </Badge>
            <Badge variant="secondary">
              Departments evaluated: {bundle.departments.departments.length}
            </Badge>
            <Badge variant="secondary">
              Potential campaigns: {bundle.campaigns.potential_campaigns_count}
            </Badge>
            <Badge variant="secondary">
              Pending approvals: {bundle.investigations.pending_recommendations}
            </Badge>
          </div>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2
              className="mt-0.5 size-3.5 shrink-0 text-teal-dark"
              aria-hidden="true"
            />
            <span>
              Notice: CampusGuard reports summarize institution operational records as advisory telemetry and are not labeled as independently certified compliance audits.
            </span>
          </p>
        </CardContent>
      </Card>

      {/* Recent Export Audit Entries */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-border">
          <div>
            <CardTitle className="font-serif text-lg">
              Recent export audit trail
            </CardTitle>
            <CardDescription>
              Export actions logged automatically without storing exported content or personal data.
            </CardDescription>
          </div>
          <Link
            href="/app/audit-logs?entity_type=analytics_report"
            className="text-xs font-medium text-primary hover:underline"
          >
            View in Audit logs
          </Link>
        </CardHeader>
        <CardContent>
          {exportAudits.length === 0 ? (
            <p className="py-5 text-center text-xs text-muted-foreground">
              No analytics exports recorded yet in this workspace.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Timestamp</th>
                    <th className="py-2 pr-3 font-medium">Actor</th>
                    <th className="py-2 pr-3 font-medium">Format</th>
                    <th className="py-2 pr-3 font-medium">Reporting window</th>
                    <th className="py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {exportAudits.map((row) => {
                    const meta = row.metadata ?? {};
                    return (
                      <tr key={row.id}>
                        <td className="py-2 pr-3 text-muted-foreground">
                          {formatPortalDateTime(row.created_at)}
                        </td>
                        <td className="py-2 pr-3 font-medium text-foreground">
                          {row.actor_name || "Administrator"}
                        </td>
                        <td className="py-2 pr-3">
                          <Badge variant="outline" className="uppercase">
                            {String(meta.format || "report")}
                          </Badge>
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {String(meta.date_from || "")} to{" "}
                          {String(meta.date_to || "")}
                        </td>
                        <td className="py-2 text-muted-foreground">
                          {meta.pages
                            ? pluralCount(Number(meta.pages), "page")
                            : meta.row_count !== undefined
                              ? pluralCount(Number(meta.row_count), "row")
                              : "Logged"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SecurityReportsPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <Suspense fallback={<CardGridSkeleton count={2} />}>
        <SecurityReportsContent />
      </Suspense>
    </RoleGuard>
  );
}
