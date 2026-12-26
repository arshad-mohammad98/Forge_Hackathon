"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  Calculator,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Info,
  RefreshCw,
  ShieldCheck,
  Table2,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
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
import {
  type FacultyDepartmentPredictionsResponse,
  getAdminPredictionsOverview,
  getFacultyDepartmentPredictions,
  type PredictionOverviewResponse,
} from "@/lib/api/predictions";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";
import { pluralCount } from "@/lib/format";
import { cn } from "cn";

function priorityBadgeVariant(prio: "high" | "medium" | "routine") {
  if (prio === "high") return "amber" as const;
  if (prio === "medium") return "default" as const;
  return "teal" as const;
}

const CATEGORY_AXIS_LABELS: Record<string, string> = {
  phishing: "Phishing",
  suspicious_login: "Susp. login",
  malware: "Malware",
  data_exposure: "Data exposure",
  other: "Other",
};

function formatCategoryTick(value: string): string {
  const mapped = CATEGORY_AXIS_LABELS[value];
  if (mapped) return mapped;
  const spaced = value.replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function AdminPredictionsView() {
  const { demoSessionEpoch } = useAuth();
  const wakeState = useBackendReadiness();

  const [horizonDays, setHorizonDays] = useState<7 | 30>(7);
  const [historyDays, setHistoryDays] = useState<30 | 60 | 90 | 180>(60);
  const [data, setData] = useState<PredictionOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [showDataTable, setShowDataTable] = useState(false);
  const [showMethodology, setShowMethodology] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const loadData = useCallback(
    async (isInitial = false) => {
      if (isInitial) setLoading(true);
      else setRefreshing(true);
      try {
        const res = await fetchWithColdStartRecovery(() =>
          getAdminPredictionsOverview({ horizonDays, historyDays }),
        );
        setData(res);
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [horizonDays, historyDays],
  );

  useEffect(() => {
    let active = true;
    fetchWithColdStartRecovery(() =>
      getAdminPredictionsOverview({ horizonDays, historyDays }),
    )
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [horizonDays, historyDays, demoSessionEpoch]);

  const chartMeta = useMemo(() => {
    if (!data) {
      return { rows: [], forecastStartDate: null as string | null, forecastEndDate: null as string | null };
    }
    const forecastPoints = data.series.filter((p) => p.is_forecast);
    const forecastStartDate = forecastPoints[0]?.label ?? null;
    const forecastEndDate = forecastPoints[forecastPoints.length - 1]?.label ?? null;
    const rows = data.series.map((pt) => ({
      ...pt,
      uncertaintyRange:
        pt.is_forecast &&
        pt.lower_bound !== null &&
        pt.upper_bound !== null
          ? ([pt.lower_bound, pt.upper_bound] as [number, number])
          : undefined,
    }));
    return { rows, forecastStartDate, forecastEndDate };
  }, [data]);

  return (
    <div className="space-y-5" data-testid="predictions-dashboard-root">
      <PageHeader
        title="Predictive Security Intelligence"
        description="Institution-scoped statistical incident volume estimates, chronological backtesting, and privacy-guarded departmental indicators."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/app/awareness?tab=analytics"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <BookOpen className="size-3.5" aria-hidden="true" />
              <span>Awareness analytics</span>
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadData(false)}
              disabled={refreshing || loading}
            >
              <RefreshCw
                className={cn("size-3.5", refreshing && "animate-spin")}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      <BackendStartupBanner
        wakeState={wakeState}
        onRetry={() => void retryBackendConnection()}
      />

      {loading ? (
        <CardGridSkeleton count={4} />
      ) : error || !data ? (
        <PortalErrorState error={error} onRetry={() => void loadData(true)} />
      ) : (
        <>
          {/* Clear Source, Distinction & Ethical Scope Strip */}
          <Card accent="blue" data-testid="predictions-disclosure-banner">
            <CardContent className="flex flex-col gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {data.is_synthetic_demo_data ? (
                  <Badge variant="amber">Synthetic Demo Observations</Badge>
                ) : (
                  <Badge variant="default">Observed Institutional Data</Badge>
                )}
                {data.sufficiency.status === "sufficient" ? (
                  <Badge variant="teal">Statistical Estimate Ready</Badge>
                ) : (
                  <Badge variant="outline">Insufficient Reporting History</Badge>
                )}
                <span className="text-muted-foreground">{data.data_source_label}</span>
              </div>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                Calculated {formatPortalDateTime(data.generated_at)} ({data.timezone})
              </span>
            </CardContent>
          </Card>

          <p className="rounded-lg border border-border bg-surface px-3.5 py-2.5 text-xs text-muted-foreground">
            <ShieldCheck
              className="mr-1.5 inline size-3.5 text-primary"
              aria-hidden="true"
            />
            {data.non_attack_prediction_notice}
          </p>

          {/* 4 Headline Metrics */}
          <section
            aria-label="Forecast headline metrics"
            className="grid gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4"
            data-testid="predictions-kpi-grid"
          >
            <Card accent="blue" className="border-t-[3px] border-t-primary">
              <CardHeader className="pb-1.5">
                <CardDescription className="text-xs">
                  Estimated volume ({horizonDays}-day horizon)
                </CardDescription>
                <CardTitle className="font-serif text-3xl font-normal tabular-nums text-primary-dark">
                  {data.sufficiency.status === "sufficient"
                    ? horizonDays === 30 && data.next_30d_estimate !== null
                      ? `~${Math.round(data.next_30d_estimate)}`
                      : data.next_7d_estimate !== null
                        ? `~${Math.round(data.next_7d_estimate)}`
                        : "—"
                    : "Withheld"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {data.sufficiency.status === "sufficient"
                  ? "Statistical estimate derived from historical daily counts."
                  : "Requires sufficient reporting history threshold."}
              </CardContent>
            </Card>

            <Card accent="teal" className="border-t-[3px] border-t-teal">
              <CardHeader className="pb-1.5">
                <CardDescription className="text-xs">
                  Observed last 7 days
                </CardDescription>
                <CardTitle className="font-serif text-3xl font-normal tabular-nums text-teal-dark">
                  {data.recent_7d_observed}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Prior 7 complete days: {pluralCount(data.previous_7d_observed, "report")}. Today (partial, excluded from calibration): {data.today_partial_observed ?? 0}.
              </CardContent>
            </Card>

            <Card accent="blue" className="border-t-[3px] border-t-primary">
              <CardHeader className="pb-1.5">
                <CardDescription className="text-xs">
                  Out-of-sample holdout error
                </CardDescription>
                <CardTitle className="font-serif text-3xl font-normal tabular-nums text-foreground">
                  {data.backtest
                    ? `${data.backtest.selected_model_mae} MAE`
                    : "N/A"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {data.backtest
                  ? `${data.backtest.selected_model_label} vs ${data.backtest.naive_baseline_mae} baseline MAE`
                  : "Evaluated only when sufficient history exists."}
              </CardContent>
            </Card>

            <Card
              accent={data.sufficiency.status === "sufficient" ? "teal" : "amber"}
              className="border-t-[3px]"
            >
              <CardHeader className="pb-1.5">
                <CardDescription className="text-xs">
                  Data sufficiency status
                </CardDescription>
                <CardTitle className="font-serif text-2xl font-normal text-foreground">
                  {data.sufficiency.status === "sufficient"
                    ? "Sufficient history"
                    : "Insufficient history"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs tabular-nums text-muted-foreground">
                {data.sufficiency.days_observed}d window · {data.sufficiency.incidents_observed} reports ({data.sufficiency.active_days_observed} active days)
              </CardContent>
            </Card>
          </section>

          {/* Forecast Controls & Interactive Recharts Visualization */}
          <Card accent="blue" data-testid="forecast-chart-card">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <TrendingUp className="size-4 text-primary" aria-hidden="true" />
                    <CardTitle>Reporting Volume History &amp; Statistical Forecast</CardTitle>
                    <Badge variant="outline">
                      Solid: Observed · Dashed: Estimate
                    </Badge>
                  </div>
                  <CardDescription className="mt-1 text-xs text-foreground">
                    {data.plain_language_summary}
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Horizon controls */}
                  <div
                    role="group"
                    aria-label="Forecast horizon"
                    className="inline-flex rounded-md border border-border bg-background p-0.5"
                  >
                    {([7, 30] as const).map((h) => (
                      <button
                        key={h}
                        type="button"
                        data-testid={`horizon-btn-${h}`}
                        onClick={() => setHorizonDays(h)}
                        className={cn(
                          "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                          horizonDays === h
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {h}-day forecast
                      </button>
                    ))}
                  </div>

                  {/* Historical date window selector */}
                  <div
                    role="group"
                    aria-label="Historical reporting window"
                    className="inline-flex rounded-md border border-border bg-background p-0.5"
                  >
                    {([30, 60, 90, 180] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        data-testid={`history-btn-${w}`}
                        onClick={() => setHistoryDays(w)}
                        className={cn(
                          "rounded px-2 py-1 text-xs font-medium transition-colors",
                          historyDays === w
                            ? "bg-surface text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {w}d
                      </button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setShowDataTable((prev) => !prev)}
                    data-testid="toggle-forecast-table-btn"
                  >
                    <Table2 className="size-3.5" aria-hidden="true" />
                    <span>{showDataTable ? "Show chart" : "Data table"}</span>
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4 pt-4">
              {data.sufficiency.status === "insufficient" ? (
                <div
                  className="rounded-lg border border-amber/50 bg-amber-tint/40 p-4 text-xs"
                  data-testid="insufficient-history-panel"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-amber-dark"
                      aria-hidden="true"
                    />
                    <div className="space-y-1.5">
                      <p className="font-semibold text-amber-dark">
                        Forecast paused — insufficient historical observations
                      </p>
                      <p className="leading-relaxed text-foreground">
                        {data.sufficiency.explanation}
                      </p>
                      <p className="tabular-nums text-muted-foreground">
                        Observed: {data.sufficiency.days_observed}/{data.sufficiency.days_required} days ·{" "}
                        {data.sufficiency.incidents_observed}/{data.sufficiency.incidents_required} incidents ·{" "}
                        {data.sufficiency.active_days_observed}/{data.sufficiency.active_days_required} active reporting days.
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {!showDataTable ? (
                <div className="h-72 w-full" data-testid="forecast-recharts-wrap">
                  {mounted ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={chartMeta.rows}
                        margin={{ top: 12, right: 16, left: -12, bottom: 4 }}
                      >
                        <CartesianGrid
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          minTickGap={24}
                          tickMargin={6}
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          tickLine={false}
                          axisLine={{ stroke: "var(--border)" }}
                        />
                        <YAxis
                          width={30}
                          allowDecimals={false}
                          domain={[0, "auto"]}
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--surface)",
                            borderColor: "var(--border)",
                            borderRadius: "8px",
                            fontSize: "12px",
                            color: "var(--foreground)",
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} />
                        {chartMeta.forecastStartDate && chartMeta.forecastEndDate && (
                          <ReferenceArea
                            x1={chartMeta.forecastStartDate}
                            x2={chartMeta.forecastEndDate}
                            fill="var(--sky-100)"
                            fillOpacity={0.45}
                          />
                        )}
                        {chartMeta.forecastStartDate && (
                          <ReferenceLine
                            x={chartMeta.forecastStartDate}
                            stroke="var(--primary)"
                            strokeDasharray="3 3"
                            label={{
                              value: "Forecast",
                              position: "insideTopRight",
                              fill: "var(--primary-dark)",
                              fontSize: 11,
                            }}
                          />
                        )}
                        <Area
                          type="monotone"
                          dataKey="uncertaintyRange"
                          stroke="var(--sky-300)"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                          fill="var(--sky-300)"
                          fillOpacity={0.36}
                          name="Illustrative residual band"
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="observed_count"
                          stroke="var(--foreground)"
                          strokeWidth={2.2}
                          dot={false}
                          connectNulls={false}
                          name={
                            data.is_synthetic_demo_data
                              ? "Observed (synthetic demo)"
                              : "Observed reports"
                          }
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="predicted_count"
                          stroke="var(--primary)"
                          strokeWidth={2.4}
                          strokeDasharray="6 4"
                          dot={{ r: 2.5 }}
                          connectNulls={false}
                          name="Statistical estimate"
                          isAnimationActive={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full w-full rounded-md bg-background" />
                  )}
                </div>
              ) : (
                <div
                  className="max-h-72 overflow-y-auto rounded-md border border-border"
                  data-testid="forecast-accessible-table"
                >
                  <table className="w-full text-left text-xs">
                    <caption className="sr-only">
                      Historical and forecast daily incident report observations
                    </caption>
                    <thead className="sticky top-0 border-b border-border bg-background text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-medium">Date</th>
                        <th scope="col" className="px-3 py-2 font-medium">Series</th>
                        <th scope="col" className="px-3 py-2 font-medium">Observed</th>
                        <th scope="col" className="px-3 py-2 font-medium">Estimate</th>
                        <th scope="col" className="px-3 py-2 font-medium">Residual range</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.series.slice(-28).map((row) => (
                        <tr
                          key={row.date}
                          className="border-b border-border/60 last:border-b-0"
                        >
                          <td className="px-3 py-2 tabular-nums text-foreground">
                            {row.date}
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant={row.is_forecast ? "default" : "outline"}>
                              {row.is_forecast
                                ? "Estimate"
                                : data.is_synthetic_demo_data
                                  ? "Synthetic observed"
                                  : "Observed"}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {row.observed_count ?? "—"}
                          </td>
                          <td className="px-3 py-2 tabular-nums font-medium">
                            {row.predicted_count !== null ? row.predicted_count : "—"}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-muted-foreground">
                            {row.lower_bound !== null && row.upper_bound !== null
                              ? `${row.lower_bound} – ${row.upper_bound}`
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{data.thirty_day_note}</span>
                {data.backtest && (
                  <span>{data.backtest.uncertainty_disclaimer}</span>
                )}
              </div>

              {data.backtest && (
                <div
                  className="rounded-lg border border-sky-200 bg-sky-100/55 p-3 text-xs leading-relaxed text-muted-foreground"
                  data-testid="forecast-methodology-note"
                >
                  <p className="font-semibold text-foreground">
                    How to read this {data.horizon_days}-day statistical estimate
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>
                      <span className="font-medium text-foreground">Volume vs. incidents:</span>{" "}
                      Estimated counts project expected daily report submissions to support staffing and awareness planning—never actual future cyberattacks or target accounts.
                    </li>
                    <li>
                      <span className="font-medium text-foreground">Method &amp; spike sensitivity:</span>{" "}
                      Selected <span className="font-medium text-foreground">{data.backtest.selected_model_label}</span>
                      {data.backtest.selected_model_key === "seasonal_naive_7d"
                        ? " repeats each day-of-week count from seven days prior (y(t + k - 7)), so an unusually busy day or seeded spike can echo every seven days across the projected window."
                        : " uses prefix-fitted smoothing or trend parameters evaluated strictly on historical holdout splits."}
                    </li>
                    <li>
                      <span className="font-medium text-foreground">Data basis:</span>{" "}
                      {data.is_synthetic_demo_data
                        ? "Synthetic demonstration history generates deterministic weekday rhythms in memory for evaluation; real institutions replace this strictly with their own historical incident queue."
                        : "Evaluated solely from your institution's complete historical reporting days (excluding today's unfinished calendar day and pre-onboarding gaps)."}
                    </li>
                  </ul>
                </div>
              )}

              {/* Expandable Backtest & Methodology Disclosure */}
              {data.backtest && (
                <div className="border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setShowMethodology((prev) => !prev)}
                    className="flex w-full items-center justify-between rounded-md bg-background/70 px-3 py-2 text-left text-xs font-semibold text-foreground hover:bg-background"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Calculator className="size-3.5 text-primary" aria-hidden="true" />
                      Chronological backtest comparison &amp; candidate model formulas
                    </span>
                    {showMethodology ? (
                      <ChevronUp className="size-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="size-4 text-muted-foreground" />
                    )}
                  </button>

                  {showMethodology && (
                    <div className="mt-3 space-y-3 text-xs">
                      <p className="text-muted-foreground">
                        <strong className="text-foreground">Selection rationale: </strong>
                        {data.backtest.selection_rationale} ({data.backtest.evaluation_method}).
                      </p>
                      <div className="overflow-x-auto rounded-md border border-border">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-border bg-background text-muted-foreground">
                              <th className="px-3 py-2 font-medium">Method</th>
                              <th className="px-3 py-2 font-medium">Holdout MAE</th>
                              <th className="px-3 py-2 font-medium">Holdout RMSE</th>
                              <th className="px-3 py-2 font-medium">Formula &amp; limitations</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.backtest.candidates.map((cand) => (
                              <tr
                                key={cand.model_key}
                                className={cn(
                                  "border-b border-border/60 last:border-b-0",
                                  cand.selected && "bg-primary-tint/35",
                                )}
                              >
                                <td className="px-3 py-2 font-medium text-foreground">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span>{cand.model_label}</span>
                                    {cand.selected && (
                                      <Badge variant="default">Selected</Badge>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-2 tabular-nums text-foreground">
                                  {cand.mae}
                                </td>
                                <td className="px-3 py-2 tabular-nums text-foreground">
                                  {cand.rmse}
                                </td>
                                <td className="px-3 py-2 text-muted-foreground">
                                  <p className="font-mono text-[11px] text-foreground">
                                    {cand.formula_summary}
                                  </p>
                                  <p className="mt-0.5">{cand.limitations}</p>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Category Breakdown, Emerging Trends & Awareness Priorities */}
          <section className="grid gap-4 lg:grid-cols-12">
            <Card accent="blue" className="lg:col-span-7">
              <CardHeader className="border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <BarChart3 className="size-4 text-primary" aria-hidden="true" />
                  <CardTitle className="text-base">
                    Category distribution &amp; emerging reporting trends
                  </CardTitle>
                </div>
                <CardDescription className="text-xs">
                  Recent 30-day submission mix compared with the preceding 30 days
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="h-52 w-full">
                  {mounted ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.category_distribution}
                        margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="category"
                          tickFormatter={formatCategoryTick}
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          tickLine={false}
                        />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip labelFormatter={(val) => formatCategoryTick(String(val ?? ""))} />
                        <Bar
                          dataKey="recent_count"
                          name="Recent 30d"
                          radius={[4, 4, 0, 0]}
                          isAnimationActive={false}
                        >
                          {data.category_distribution.map((entry) => (
                            <Cell
                              key={entry.category}
                              fill={
                                entry.trend_direction === "increasing"
                                  ? "var(--primary)"
                                  : "var(--sky-300)"
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full w-full rounded-md bg-background" />
                  )}
                </div>

                <ul className="space-y-1.5 text-xs text-muted-foreground">
                  {data.emerging_trends.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2 rounded-md border border-border bg-background/60 px-3 py-2"
                    >
                      <CalendarDays
                        className="mt-0.5 size-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span className="text-foreground">{item}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <Card accent="teal" className="lg:col-span-5" data-testid="awareness-priorities-card">
              <CardHeader className="border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="size-4 text-teal-dark" aria-hidden="true" />
                  <CardTitle className="text-base">Recommended awareness priorities</CardTitle>
                </div>
                <CardDescription className="text-xs">
                  Suggested micro-lessons matched to dominant institutional reporting patterns
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 pt-4">
                {data.awareness_priorities.map((item) => (
                  <div
                    key={item.module_slug}
                    className="rounded-lg border border-border bg-background/65 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {item.module_title}
                      </span>
                      <Badge variant={priorityBadgeVariant(item.priority)} className="capitalize">
                        {item.priority}
                      </Badge>
                    </div>
                    <p className="mt-1 leading-relaxed text-muted-foreground">
                      {item.rationale}
                    </p>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11px] text-muted-foreground">
                        {item.data_basis}
                      </span>
                      <Link
                        href={`/app/awareness?module=${encodeURIComponent(item.module_slug)}`}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        <span>Open module</span>
                        <ArrowRight className="size-3" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </section>

          {/* Department Attention Indicators */}
          <Card accent="blue" data-testid="department-indicators-card">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="size-4 text-primary" aria-hidden="true" />
                    <CardTitle className="text-base">
                      Department attention indicators
                    </CardTitle>
                  </div>
                  <CardDescription className="mt-0.5 text-xs">
                    {data.department_interpretation_note}
                  </CardDescription>
                </div>
                <Badge variant="outline">M6 Privacy Thresholds Applied</Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {data.department_indicators.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No department records configured for this institution.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {data.department_indicators.map((dept) => (
                    <div
                      key={dept.department_id}
                      className="flex min-w-0 flex-col justify-between rounded-lg border border-border bg-background/55 p-3.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-semibold text-foreground">
                            {dept.department_name}
                          </h3>
                          <Badge
                            variant={
                              dept.attention_score >= 50
                                ? "amber"
                                : dept.attention_score >= 25
                                  ? "default"
                                  : "teal"
                            }
                          >
                            {dept.attention_level} ({dept.attention_score}/100)
                          </Badge>
                        </div>

                        <div className="mt-2 grid grid-cols-3 gap-1.5 rounded border border-border bg-surface p-2 text-center tabular-nums">
                          <div>
                            <p className="text-[10px] text-muted-foreground">30d reports</p>
                            <p className="font-semibold text-foreground">{dept.recent_reports}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">Unresolved</p>
                            <p className="font-semibold text-foreground">{dept.unresolved_open}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">High/Crit</p>
                            <p className="font-semibold text-foreground">{dept.high_critical_open}</p>
                          </div>
                        </div>

                        <ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
                          {dept.contributing_factors.map((f) => (
                            <li key={f}>• {f}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-2.5 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                        <p>{dept.privacy_note}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function FacultyPredictionsView() {
  const { demoSessionEpoch } = useAuth();
  const [data, setData] = useState<FacultyDepartmentPredictionsResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadFaculty = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchWithColdStartRecovery(() =>
        getFacultyDepartmentPredictions(),
      );
      setData(res);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchWithColdStartRecovery(() => getFacultyDepartmentPredictions())
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [demoSessionEpoch]);

  return (
    <div className="space-y-5" data-testid="faculty-predictions-root">
      <PageHeader
        title="Department Security Trends & Awareness Guidance"
        description="Authorized aggregate reporting indicators scoped exclusively to your assigned department and recommended campus awareness lessons."
      />

      {loading ? (
        <CardGridSkeleton count={2} />
      ) : error || !data ? (
        <PortalErrorState error={error} onRetry={() => void loadFaculty()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card accent="blue">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">Your department summary</CardTitle>
                <Badge variant="outline">Department Scope Only</Badge>
              </div>
              <CardDescription className="text-xs">
                {data.privacy_note}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 text-xs">
              {data.department_indicator ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-foreground">
                      {data.department_indicator.department_name}
                    </span>
                    <Badge variant="default">
                      {data.department_indicator.attention_level}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-background/70 p-3 text-center tabular-nums">
                    <div>
                      <p className="text-[11px] text-muted-foreground">30d reports</p>
                      <p className="mt-0.5 text-lg font-semibold text-foreground">
                        {data.department_indicator.recent_reports}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Open backlog</p>
                      <p className="mt-0.5 text-lg font-semibold text-foreground">
                        {data.department_indicator.unresolved_open}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">History</p>
                      <p className="mt-0.5 text-sm font-medium text-foreground capitalize">
                        {data.department_indicator.reporting_sufficiency}
                      </p>
                    </div>
                  </div>
                  <p className="text-muted-foreground">
                    {data.department_indicator.privacy_note}
                  </p>
                  <p className="text-muted-foreground">
                    {data.department_indicator.limitations}
                  </p>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  No department assignment linked to your faculty profile yet.
                </p>
              )}
            </CardContent>
          </Card>

          <Card accent="teal">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Campus awareness recommendations
              </CardTitle>
              <CardDescription className="text-xs">
                {data.disclaimer}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-4 text-xs">
              {data.awareness_priorities.map((p) => (
                <div
                  key={p.module_slug}
                  className="rounded-md border border-border bg-background/60 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{p.module_title}</span>
                    <Link
                      href={`/app/awareness?module=${encodeURIComponent(p.module_slug)}`}
                      className="text-primary hover:underline"
                    >
                      Open module →
                    </Link>
                  </div>
                  <p className="mt-1 text-muted-foreground">{p.rationale}</p>
                </div>
              ))}
              <div className="pt-1 text-[11px] text-muted-foreground">
                <Info className="mr-1 inline size-3 text-primary" aria-hidden="true" />
                Higher department report counts can signify attentive security vigilance rather than weakness.
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export function PredictionsDashboard() {
  const { user } = useAuth();
  return (
    <RoleGuard allowedRoles={["admin", "faculty"]}>
      {user?.role === "admin" ? <AdminPredictionsView /> : <FacultyPredictionsView />}
    </RoleGuard>
  );
}
