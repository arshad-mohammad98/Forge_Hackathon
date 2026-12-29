"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CheckSquare,
  Clock3,
  ExternalLink,
  Info,
  Network,
  Table2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useSafeReducedMotion } from "@/components/motion/primitives";
import { pluralCount } from "@/lib/format";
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
  type AnalyticsFiltersMeta,
  type CampaignAnalyticsResponse,
  type DistributionAnalyticsResponse,
  type DistributionSlice,
  type InvestigationAnalyticsResponse,
  type ResponseTimesResponse,
  type TrendAnalysisResponse,
  type TrendBucketPoint,
  buildIncidentDrilldownHref,
  formatDurationCompact,
} from "@/lib/api/analytics";

const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--coral)",
  "var(--violet)",
] as const;

export function IncidentTrendsCard({
  data,
  filtersMeta,
  mounted,
}: {
  data: TrendAnalysisResponse;
  filtersMeta: AnalyticsFiltersMeta;
  mounted: boolean;
}) {
  const router = useRouter();
  const prefersReduced = useSafeReducedMotion();
  const [showReported, setShowReported] = useState(true);
  const [showResolved, setShowResolved] = useState(true);
  const [showHigh, setShowHigh] = useState(true);
  const [showPrev, setShowPrev] = useState(true);
  const [showTable, setShowTable] = useState(false);

  const openPointBucket = (pt: TrendBucketPoint) => {
    router.push(
      buildIncidentDrilldownHref(filtersMeta, {
        date_from: `${pt.start_date}T00:00:00`,
        date_to: `${pt.end_date}T23:59:59`,
      }),
    );
  };

  return (
    <Card accent="blue">
      <CardHeader className="flex flex-col gap-3 border-b border-border sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="font-serif text-lg">
            Incident trend analysis
          </CardTitle>
          <CardDescription>
            Non-cumulative {data.filters.granularity} counts in {data.filters.timezone}: newly submitted, resolved, high-priority, and previous-period comparison. Click a data point to open matching incidents.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowTable((v) => !v)}
          className="shrink-0"
        >
          <Table2 className="size-3.5" aria-hidden="true" />
          {showTable ? "Chart view" : "Accessible table"}
        </Button>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={showReported}
              onChange={(e) => setShowReported(e.target.checked)}
              className="accent-primary"
            />
            <span className="inline-block size-2.5 rounded-full bg-primary" />
            <span>Reported ({data.totals.reported})</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={showResolved}
              onChange={(e) => setShowResolved(e.target.checked)}
              className="accent-primary"
            />
            <span className="inline-block size-2.5 rounded-full bg-teal" />
            <span>Resolved ({data.totals.resolved})</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={showHigh}
              onChange={(e) => setShowHigh(e.target.checked)}
              className="accent-primary"
            />
            <span className="inline-block size-2.5 rounded-full bg-coral" />
            <span>High priority ({data.totals.high_priority})</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={showPrev}
              onChange={(e) => setShowPrev(e.target.checked)}
              className="accent-primary"
            />
            <span className="inline-block size-2.5 rounded-full bg-amber" />
            <span>Previous period ({data.totals.previous_reported})</span>
          </label>
        </div>

        {showTable ? (
          <div className="max-h-72 overflow-y-auto overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Bucket</th>
                  <th className="py-2 pr-3 font-medium">Reported</th>
                  <th className="py-2 pr-3 font-medium">Resolved</th>
                  <th className="py-2 pr-3 font-medium">High priority</th>
                  <th className="py-2 pr-3 font-medium">Prior period</th>
                  <th className="py-2 text-right font-medium">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.points.map((pt) => (
                  <tr key={pt.bucket_key}>
                    <td className="py-1.5 pr-3 font-medium text-foreground">
                      {pt.label} ({pt.start_date} to {pt.end_date})
                    </td>
                    <td className="py-1.5 pr-3 font-mono">{pt.reported}</td>
                    <td className="py-1.5 pr-3 font-mono">{pt.resolved}</td>
                    <td className="py-1.5 pr-3 font-mono">{pt.high_priority}</td>
                    <td className="py-1.5 pr-3 font-mono">
                      {pt.previous_reported ?? 0}
                    </td>
                    <td className="py-1.5 text-right">
                      <Link
                        href={buildIncidentDrilldownHref(filtersMeta, {
                          date_from: `${pt.start_date}T00:00:00`,
                          date_to: `${pt.end_date}T23:59:59`,
                        })}
                        className="text-primary hover:underline"
                      >
                        View incidents
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-72 w-full">
            {mounted ? (
              data.empty ? (
                <div className="flex h-full flex-col items-center justify-center rounded-md border border-dashed border-border bg-background/50 px-4 text-center text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">
                    No incident activity in this window or its prior equivalent baseline.
                  </p>
                  <p className="mt-1 text-xs">
                    Try expanding the date range or resetting active department and severity filters.
                  </p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={data.points}
                    margin={{ top: 10, right: 16, left: -12, bottom: 4 }}
                    onClick={(state) => {
                      const activeIdx = (state as { activeTooltipIndex?: number } | undefined)
                        ?.activeTooltipIndex;
                      if (
                        typeof activeIdx === "number" &&
                        data.points[activeIdx]
                      ) {
                        openPointBucket(data.points[activeIdx]);
                      }
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis
                      dataKey="label"
                      stroke="var(--muted-foreground)"
                      fontSize={11}
                      minTickGap={18}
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
                    {showReported && (
                      <Line
                        type="linear"
                        dataKey="reported"
                        name="Newly reported"
                        stroke="var(--chart-1)"
                        strokeWidth={2.2}
                        dot={{ r: 2.5 }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={!prefersReduced}
                      />
                    )}
                    {showResolved && (
                      <Line
                        type="linear"
                        dataKey="resolved"
                        name="Resolved"
                        stroke="var(--chart-2)"
                        strokeWidth={2}
                        dot={{ r: 2 }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={!prefersReduced}
                      />
                    )}
                    {showHigh && (
                      <Line
                        type="linear"
                        dataKey="high_priority"
                        name="High priority"
                        stroke="var(--coral)"
                        strokeWidth={2}
                        dot={{ r: 2 }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={!prefersReduced}
                      />
                    )}
                    {showPrev && (
                      <Line
                        type="linear"
                        dataKey="previous_reported"
                        name="Prior period reported"
                        stroke="var(--chart-3)"
                        strokeDasharray="4 4"
                        strokeWidth={1.8}
                        dot={false}
                        activeDot={{ r: 4 }}
                        isAnimationActive={!prefersReduced}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              )
            ) : (
              <div className="skeleton-shimmer h-full rounded-md" />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DistributionMiniCard({
  title,
  subtitle,
  slices,
  filtersMeta,
  paramKey,
  chartKind,
  mounted,
}: {
  title: string;
  subtitle: string;
  slices: DistributionSlice[];
  filtersMeta: AnalyticsFiltersMeta;
  paramKey: string;
  chartKind: "bar" | "donut";
  mounted: boolean;
}) {
  const router = useRouter();
  const prefersReduced = useSafeReducedMotion();
  const [tableView, setTableView] = useState(false);

  const nonEmptySlices = slices.filter((s) => s.count > 0);
  const totalCount = slices.reduce((acc, s) => acc + s.count, 0);

  const openSlice = (slice: DistributionSlice) => {
    router.push(
      buildIncidentDrilldownHref(filtersMeta, {
        [paramKey]: slice.key,
      }),
    );
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
        <div>
          <CardTitle className="text-base">{title}</CardTitle>
          <CardDescription className="text-xs">{subtitle}</CardDescription>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setTableView((v) => !v)}
        >
          {tableView ? "Chart" : "Table"}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {tableView ? (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-1.5 font-medium">Segment</th>
                <th className="py-1.5 font-medium">Count</th>
                <th className="py-1.5 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {slices.map((s) => (
                <tr key={s.key}>
                  <td className="py-1.5">
                    <Link
                      href={buildIncidentDrilldownHref(filtersMeta, {
                        [paramKey]: s.key,
                      })}
                      className="font-medium text-primary hover:underline"
                    >
                      {s.label}
                    </Link>
                  </td>
                  <td className="py-1.5 font-mono">{s.count}</td>
                  <td className="py-1.5 text-right font-mono">
                    {s.percentage.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <>
            <div className="h-44 w-full">
              {mounted ? (
                totalCount === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    No matching reports in window.
                  </div>
                ) : chartKind === "donut" ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={nonEmptySlices}
                        dataKey="count"
                        nameKey="label"
                        innerRadius={38}
                        outerRadius={66}
                        paddingAngle={2}
                        isAnimationActive={!prefersReduced}
                        onClick={(entry) => {
                          const s = entry as unknown as DistributionSlice | undefined;
                          if (s?.key) openSlice(s);
                        }}
                        className="cursor-pointer"
                      >
                        {nonEmptySlices.map((s, idx) => (
                          <Cell
                            key={s.key}
                            fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val, name) => [
                          `${val ?? 0} reports`,
                          String(name ?? ""),
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={slices}
                      margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="label"
                        stroke="var(--muted-foreground)"
                        fontSize={10}
                        tickLine={false}
                        interval={0}
                      />
                      <YAxis
                        stroke="var(--muted-foreground)"
                        fontSize={11}
                        allowDecimals={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(val) => [`${val ?? 0} reports`, "Count"]}
                      />
                      <Bar
                        dataKey="count"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReduced}
                        onClick={(entry) => {
                          const s = entry as unknown as DistributionSlice | undefined;
                          if (s?.key) openSlice(s);
                        }}
                        className="cursor-pointer"
                      >
                        {slices.map((s, idx) => (
                          <Cell
                            key={s.key}
                            fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )
              ) : (
                <div className="skeleton-shimmer h-full rounded-md" />
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 text-xs">
              {slices.map((s, idx) => (
                <Link
                  key={s.key}
                  href={buildIncidentDrilldownHref(filtersMeta, {
                    [paramKey]: s.key,
                  })}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-background/70 px-2 py-0.5 hover:border-primary/40"
                >
                  <span
                    className="size-2 rounded-full"
                    style={{
                      backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length],
                    }}
                  />
                  <span>{s.label}:</span>
                  <span className="font-mono font-semibold">{s.count}</span>
                  <span className="text-muted-foreground">
                    ({s.percentage.toFixed(0)}%)
                  </span>
                </Link>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function IncidentDistributionsSection({
  data,
  filtersMeta,
  mounted,
}: {
  data: DistributionAnalyticsResponse;
  filtersMeta: AnalyticsFiltersMeta;
  mounted: boolean;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-serif text-xl font-semibold text-foreground">
            Incident distributions
          </h2>
          <p className="text-xs text-muted-foreground">
            Counts and share percentages for {data.total_matching} matching period reports. Click any chart segment or chip to filter the incident queue.
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <DistributionMiniCard
          title="By incident type"
          subtitle="Submission category recorded at intake"
          slices={data.by_type}
          filtersMeta={filtersMeta}
          paramKey="type"
          chartKind="bar"
          mounted={mounted}
        />
        <DistributionMiniCard
          title="By severity"
          subtitle="Final triage severity (AI + admin)"
          slices={data.by_severity}
          filtersMeta={filtersMeta}
          paramKey="severity"
          chartKind="donut"
          mounted={mounted}
        />
        <DistributionMiniCard
          title="By workflow status"
          subtitle="Current triage lifecycle stage"
          slices={data.by_status}
          filtersMeta={filtersMeta}
          paramKey="status"
          chartKind="bar"
          mounted={mounted}
        />
      </div>

      <div className="flex items-start gap-2 rounded-md border border-border bg-background/70 px-3.5 py-2.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>{data.source_distribution_note}</span>
      </div>
    </section>
  );
}

export function ResponseTimesSection({
  data,
  mounted,
}: {
  data: ResponseTimesResponse;
  mounted: boolean;
}) {
  const prefersReduced = useSafeReducedMotion();

  return (
    <Card accent="amber">
      <CardHeader className="border-b border-border">
        <CardTitle className="font-serif text-lg">
          Response, resolution & backlog aging
        </CardTitle>
        <CardDescription>
          Median latencies computed strictly from recorded event timestamps (completed cases separated from active backlog age).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-border bg-background/60 p-3">
            <p className="text-xs text-muted-foreground">Median time to first review</p>
            <p className="mt-1 font-serif text-2xl font-semibold text-foreground">
              {formatDurationCompact(data.median_time_to_first_review_hours)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Sample size: n={data.first_review_sample_size}
            </p>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-3">
            <p className="text-xs text-muted-foreground">Median to investigation</p>
            <p className="mt-1 font-serif text-2xl font-semibold text-foreground">
              {formatDurationCompact(data.median_time_to_investigation_hours)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Sample size: n={data.investigation_sample_size}
            </p>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-3">
            <p className="text-xs text-muted-foreground">Median to resolution</p>
            <p className="mt-1 font-serif text-2xl font-semibold text-primary-dark">
              {formatDurationCompact(data.median_time_to_resolution_hours)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Completed resolutions: n={data.resolution_sample_size}
            </p>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-3">
            <p className="text-xs text-muted-foreground">Period resolution rate</p>
            <p className="mt-1 font-serif text-2xl font-semibold text-teal-dark">
              {data.resolution_rate_pct !== null
                ? `${data.resolution_rate_pct.toFixed(1)}%`
                : "N/A"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {data.resolved_count} of {data.total_period_count} period reports
            </p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="flex flex-col gap-3 lg:col-span-5">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs">
                <span className="text-muted-foreground">Unresolved median age (stock)</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatDurationCompact(data.unresolved_median_age_hours)} (n=
                  {data.unresolved_count})
                </span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs">
                <span className="text-muted-foreground">Oldest unresolved report</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatDurationCompact(data.unresolved_oldest_age_hours)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs">
                <span className="text-muted-foreground">Outstanding high/critical</span>
                <span className="font-mono font-semibold text-coral-dark">
                  {data.outstanding_high_priority_count}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs">
                <span className="text-muted-foreground">Reopened incidents (period)</span>
                <span className="font-mono font-semibold text-foreground">
                  {data.reopened_supported ? data.reopened_count : "N/A"}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <p className="mb-2 text-xs font-medium text-foreground">
              Current open backlog age buckets ({data.unresolved_count} unresolved)
            </p>
            <div className="h-44 w-full">
              {mounted ? (
                data.unresolved_count === 0 ? (
                  <div className="flex h-full items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
                    No open backlog incidents matching active filters.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.aging_buckets}
                      margin={{ top: 6, right: 10, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="label"
                        stroke="var(--muted-foreground)"
                        fontSize={11}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="var(--muted-foreground)"
                        fontSize={11}
                        allowDecimals={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(val) => [`${val ?? 0} open incidents`, "Backlog"]}
                      />
                      <Bar
                        dataKey="count"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReduced}
                      >
                        {data.aging_buckets.map((b, idx) => (
                          <Cell
                            key={b.key}
                            fill={
                              idx === 3
                                ? "var(--coral)"
                                : idx === 2
                                  ? "var(--amber)"
                                  : "var(--chart-1)"
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )
              ) : (
                <div className="skeleton-shimmer h-full rounded-md" />
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
          {Object.entries(data.definitions).map(([k, desc]) => (
            <p key={k}>
              <strong className="text-foreground capitalize">
                {k.replace(/_/g, " ")}:
              </strong>{" "}
              {desc}
            </p>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function CampaignsAndInvestigationsSection({
  campaigns,
  investigations,
}: {
  campaigns: CampaignAnalyticsResponse;
  investigations: InvestigationAnalyticsResponse;
}) {
  const maxFunnel = Math.max(
    1,
    ...investigations.workflow_funnel.map((step) => step.count),
  );

  return (
    <section className="grid gap-4 lg:grid-cols-2">
      {/* M4 Potential Campaigns Card */}
      <Card accent="coral">
        <CardHeader className="flex flex-row items-start justify-between gap-2 border-b border-border">
          <div>
            <CardTitle className="font-serif text-lg">
              Potential campaigns & shared indicators (M4)
            </CardTitle>
            <CardDescription>
              Bounded correlation summary over the last {campaigns.graph_time_range} (candidate cap: {campaigns.candidate_cap} incidents).
            </CardDescription>
          </div>
          <Link
            href="/app/threat-graph"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Network className="size-3.5" aria-hidden="true" />
            Threat graph
          </Link>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-border bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Potential campaigns</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-foreground">
                {campaigns.potential_campaigns_count}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Linked reports</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-foreground">
                {campaigns.linked_incidents_count}
              </p>
            </div>
            <div className="col-span-2 rounded-md border border-border bg-background/60 p-3 sm:col-span-1">
              <p className="text-xs text-muted-foreground">Affected depts</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-foreground">
                {campaigns.affected_departments.length}
              </p>
            </div>
          </div>

          {campaigns.highest_priority_campaign ? (
            <div className="rounded-md border border-primary/25 bg-sky-100/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-primary-dark">
                  Highest-priority potential campaign
                </p>
                <Badge variant="warning">
                  {campaigns.highest_priority_campaign.max_severity} ·{" "}
                  {campaigns.highest_priority_campaign.confidence}
                </Badge>
              </div>
              <p className="mt-1 text-sm font-medium text-foreground">
                {campaigns.highest_priority_campaign.label}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {campaigns.highest_priority_campaign.incident_count} linked reports ·{" "}
                {campaigns.highest_priority_campaign.departments_affected.join(", ")}
              </p>
              <div className="mt-2">
                <Link
                  href="/app/threat-graph"
                  className={buttonVariants({ variant: "outline", size: "xs" })}
                >
                  <ExternalLink className="size-3" aria-hidden="true" />
                  Investigate in graph
                </Link>
              </div>
            </div>
          ) : (
            <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
              No potential multi-report campaign clusters detected for this window and filter set.
            </p>
          )}

          {campaigns.top_shared_indicators.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-foreground">
                Repeated sanitized indicators (non-clickable text)
              </p>
              <div className="flex flex-col gap-1.5">
                {campaigns.top_shared_indicators.map((ind) => (
                  <div
                    key={`${ind.kind}-${ind.indicator}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Badge variant="outline" className="shrink-0 text-[10px] uppercase">
                        {ind.kind === "domain"
                          ? "Domain"
                          : ind.kind === "url_path"
                            ? "URL"
                            : "Pattern"}
                      </Badge>
                      <code className="break-all font-mono text-xs text-foreground select-all">
                        {ind.indicator}
                      </code>
                    </div>
                    <Badge variant="secondary">
                      {ind.incident_count} report{ind.incident_count === 1 ? "" : "s"}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          {campaigns.truncated && (
            <div className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-tint/50 px-3 py-2 text-xs text-amber-dark">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Graph candidate limit reached ({campaigns.total_matching_incidents} matching incidents exceed cap of {campaigns.candidate_cap}).
              </span>
            </div>
          )}

          <p className="text-xs text-muted-foreground">{campaigns.limitations}</p>
        </CardContent>
      </Card>

      {/* M5 Investigation & Human Approval Funnel Card */}
      <Card accent="violet">
        <CardHeader className="flex flex-row items-start justify-between gap-2 border-b border-border">
          <div>
            <CardTitle className="font-serif text-lg">
              AI investigation & human approval analytics (M5)
            </CardTitle>
            <CardDescription>
              Advisory investigation volume, queue outcomes, outdated alerts, and decision turnaround.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5 shrink-0">
            <Link
              href="/app/ai-analyst"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Bot className="size-3.5" aria-hidden="true" />
              AI Analyst
            </Link>
            <Link
              href="/app/approvals"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <CheckSquare className="size-3.5" aria-hidden="true" />
              Approvals
            </Link>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <p className="text-[11px] text-muted-foreground">Briefs (period / total)</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-foreground">
                {investigations.investigations_created_period} / {investigations.investigations_total}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <p className="text-[11px] text-muted-foreground">Pending approvals</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-amber-dark">
                {investigations.pending_recommendations}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <p className="text-[11px] text-muted-foreground">Approved / Rejected</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-foreground">
                {investigations.approved_recommendations} /{" "}
                {investigations.rejected_recommendations}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <p className="text-[11px] text-muted-foreground">Median review time</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-primary-dark">
                {formatDurationCompact(investigations.median_review_time_hours)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline">
              Critical priority: {investigations.by_priority.critical ?? 0}
            </Badge>
            <Badge variant="outline">
              High priority: {investigations.by_priority.high ?? 0}
            </Badge>
            <Badge variant="outline">
              Revision requested: {investigations.revision_requested_recommendations}
            </Badge>
            <Badge
              variant={investigations.outdated_investigations > 0 ? "warning" : "secondary"}
            >
              Outdated awaiting re-review: {investigations.outdated_investigations}
            </Badge>
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold text-foreground">
              Advisory review funnel
            </p>
            {investigations.workflow_funnel.map((step) => {
              const widthPct = Math.round((step.count / maxFunnel) * 100);
              return (
                <div key={step.step} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">{step.step}</span>
                    <span className="font-mono font-semibold text-primary-dark">
                      {step.count}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-sky-100">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.max(step.count > 0 ? 4 : 0, widthPct)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">{step.note}</p>
                </div>
              );
            })}
          </div>

          <div className="flex items-start gap-2 rounded-md border border-border bg-background/70 px-3 py-2 text-xs text-muted-foreground">
            <CheckCircle2
              className="mt-0.5 size-3.5 shrink-0 text-teal-dark"
              aria-hidden="true"
            />
            <span>{investigations.advisory_disclaimer}</span>
          </div>
          {investigations.review_sample_size > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock3 className="size-3" aria-hidden="true" />
              Median decision latency computed from {pluralCount(investigations.review_sample_size, "decided recommendation")}.
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
