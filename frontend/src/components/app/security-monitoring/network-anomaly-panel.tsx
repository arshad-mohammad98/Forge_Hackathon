"use client";

import { Activity, Info } from "lucide-react";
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

import { SeverityBadge } from "@/components/app/incident-badges";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { NetworkAnomalyPanelData } from "@/lib/api/security-monitoring";

interface NetworkAnomalyPanelProps {
  panel: NetworkAnomalyPanelData;
  mounted: boolean;
}

export function NetworkAnomalyPanel({ panel, mounted }: NetworkAnomalyPanelProps) {
  return (
    <Card id="network-anomalies" accent="blue" className="scroll-mt-20">
      <CardHeader className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="size-5 text-primary" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <CardTitle>Network &amp; velocity anomaly model</CardTitle>
              <CardDescription>
                {panel.scenario_title} · Statistical z-score model over synthetic hourly aggregates (no packet capture or real device scanning)
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">Simulated Campus Telemetry</Badge>
            <SeverityBadge severity={panel.overall_severity} />
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-4">
        {/* Statistical baseline summary strip */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-border bg-background p-3">
            <p className="text-xs text-muted-foreground">Baseline mean</p>
            <p className="mt-1 font-serif text-xl font-medium text-foreground">
              {panel.baseline_mean}
            </p>
            <p className="text-xs text-muted-foreground">{panel.telemetry_unit}</p>
          </div>
          <div className="rounded-md border border-border bg-background p-3">
            <p className="text-xs text-muted-foreground">Observed simulated peak</p>
            <p className="mt-1 font-serif text-xl font-medium text-foreground">
              {panel.observed_peak}
            </p>
            <p className="text-xs text-muted-foreground">{panel.telemetry_unit}</p>
          </div>
          <div className="rounded-md border border-border bg-background p-3">
            <p className="text-xs text-muted-foreground">Peak statistical z-score</p>
            <p className="mt-1 font-serif text-xl font-medium text-foreground">
              {panel.peak_z_score >= 0 ? `+${panel.peak_z_score}` : panel.peak_z_score} sigma
            </p>
            <p className="text-xs text-muted-foreground">
              Std dev: +/- {panel.baseline_stddev}
            </p>
          </div>
          <div className="rounded-md border border-border bg-background p-3">
            <p className="text-xs text-muted-foreground">Classification basis</p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-foreground">
              Statistical z-score rule model (non-ML)
            </p>
          </div>
        </div>

        {/* Charts grid */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-border bg-surface p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Expected baseline vs observed activity (24h simulation)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Comparing expected normal curve against {panel.telemetry_unit}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-teal" />
                  Expected baseline
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-primary" />
                  Observed simulated
                </span>
              </div>
            </div>

            <div className="h-64 w-full">
              {mounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={panel.activity_series}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="slot_label"
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={{ stroke: "var(--border)" }}
                      interval={3}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={false}
                      domain={[0, "auto"]}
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
                    <Line
                      type="linear"
                      dataKey="expected_baseline"
                      name="Expected baseline"
                      stroke="var(--teal)"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="linear"
                      dataKey="observed_value"
                      name="Observed simulated"
                      stroke="var(--primary)"
                      strokeWidth={2.25}
                      dot={{ r: 2.5, fill: "var(--primary)" }}
                      activeDot={{ r: 4.5 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full w-full rounded-md bg-background" />
              )}
            </div>
          </div>

          {/* Department comparison chart */}
          <div className="rounded-lg border border-border bg-surface p-4">
            <div className="mb-2">
              <h3 className="text-sm font-semibold text-foreground">
                Department expected vs observed comparison
              </h3>
              <p className="text-xs text-muted-foreground">
                Synthetic baseline load ({panel.department_comparison[0]?.expected_baseline ?? 18}) vs observed deviation per department
              </p>
            </div>
            <div className="h-64 w-full">
              {mounted && panel.department_comparison.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={panel.department_comparison}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="department_name"
                      tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                      tickFormatter={(val: string) =>
                        val.length > 12 ? `${val.slice(0, 11)}…` : val
                      }
                      tickLine={false}
                      axisLine={{ stroke: "var(--border)" }}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={false}
                      domain={[0, "auto"]}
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
                      dataKey="expected_baseline"
                      name="Expected"
                      fill="var(--sky-300)"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="observed_activity"
                      name="Observed"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {panel.department_comparison.map((dept) => (
                        <Cell
                          key={dept.department_name}
                          fill={
                            dept.z_score >= 4.0
                              ? "var(--danger)"
                              : dept.z_score >= 2.0
                                ? "var(--amber)"
                                : "var(--primary)"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-md bg-background text-xs text-muted-foreground">
                  No department telemetry loaded.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Plain-language basis & recommended review steps */}
        <div className="grid gap-4 rounded-lg border border-border bg-background p-4 lg:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Info className="size-3.5 text-primary" aria-hidden="true" />
              Statistical explanation
            </div>
            <p className="text-xs leading-relaxed text-foreground">
              {panel.statistical_summary}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {panel.classification_basis}
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">
              Recommended administrator review steps
            </p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
              {panel.recommended_review_steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
