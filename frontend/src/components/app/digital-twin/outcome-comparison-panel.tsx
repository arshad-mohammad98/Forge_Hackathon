"use client";

import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { TONE_CLASSES } from "@/lib/motion";
import type { OutcomeComparisonSummary } from "@/lib/digital-twin/types";

interface OutcomeComparisonPanelProps {
  comparison: OutcomeComparisonSummary;
  onReplayDifferentStrategy: () => void;
  prefersReduced: boolean;
}

export function OutcomeComparisonPanel({
  comparison,
  onReplayDifferentStrategy,
  prefersReduced,
}: OutcomeComparisonPanelProps) {
  const [showFormula, setShowFormula] = useState(false);

  const barData = [
    {
      metric: "Campus health %",
      baseline: comparison.baselineFinal.campusHealthPct,
      selected: comparison.selectedFinal.campusHealthPct,
    },
    {
      metric: "Availability %",
      baseline: comparison.baselineFinal.serviceAvailabilityPct,
      selected: comparison.selectedFinal.serviceAvailabilityPct,
    },
    {
      metric: "Continuity score",
      baseline: comparison.baselineFinal.continuityScore,
      selected: comparison.selectedFinal.continuityScore,
    },
  ];

  return (
    <Card accent="teal" data-testid="outcome-comparison-panel">
      <CardHeader className="border-b border-border pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Before vs. after resilience comparison</CardTitle>
              <Badge variant="teal">Deterministic Baseline Comparator</Badge>
            </div>
            <CardDescription className="mt-1 text-xs">
              {comparison.selectedStrategySummary}
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onReplayDifferentStrategy}
          >
            <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            Replay &amp; test another decision
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-4">
        {/* Summary Uplift KPIs */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className={`rounded-lg border border-border bg-surface p-3.5 shadow-sm ${TONE_CLASSES.teal.topBorder}`}>
            <p className="text-xs text-muted-foreground">Disruption time saved</p>
            <p className="mt-1 flex items-baseline gap-1 font-serif text-2xl font-semibold tabular-nums text-teal-dark">
              {comparison.recoveryMinutesSaved > 0 ? (
                <>
                  <ArrowDownRight className="size-4 text-teal" aria-hidden="true" />
                  <span>{comparison.recoveryMinutesSaved} min</span>
                </>
              ) : (
                <span>0 min</span>
              )}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {comparison.selectedFinal.disruptionDurationMinutes} min vs{" "}
              {comparison.baselineFinal.disruptionDurationMinutes} min delayed baseline
            </p>
          </div>

          <div className={`rounded-lg border border-border bg-surface p-3.5 shadow-sm ${TONE_CLASSES.blue.topBorder}`}>
            <p className="text-xs text-muted-foreground">Fictional users spared peak impact</p>
            <p className="mt-1 flex items-baseline gap-1 font-serif text-2xl font-semibold tabular-nums text-primary-dark">
              {comparison.affectedUsersReduced > 0 ? (
                <>
                  <ArrowDownRight className="size-4 text-primary" aria-hidden="true" />
                  <span>{comparison.affectedUsersReduced} users</span>
                </>
              ) : (
                <span>0 users</span>
              )}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Peak concurrent impact reduction across 9 campus blocks
            </p>
          </div>

          <div className={`rounded-lg border border-border bg-surface p-3.5 shadow-sm ${TONE_CLASSES.blue.topBorder}`}>
            <p className="text-xs text-muted-foreground">Continuity score improvement</p>
            <p className="mt-1 flex items-baseline gap-1 font-serif text-2xl font-semibold tabular-nums text-primary-dark">
              <ArrowUpRight className="size-4 text-primary" aria-hidden="true" />
              <span>+{comparison.continuityGainPoints} pts</span>
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Score {comparison.selectedFinal.continuityScore}/100 vs baseline{" "}
              {comparison.baselineFinal.continuityScore}/100
            </p>
          </div>

          <div className={`rounded-lg border border-border bg-surface p-3.5 shadow-sm ${TONE_CLASSES.amber.topBorder}`}>
            <p className="text-xs text-muted-foreground">Stabilized health difference</p>
            <p className="mt-1 flex items-baseline gap-1 font-serif text-2xl font-semibold tabular-nums text-amber-dark">
              <ArrowUpRight className="size-4 text-amber" aria-hidden="true" />
              <span>+{comparison.healthGainPercentagePoints} pp</span>
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {comparison.selectedFinal.campusHealthPct}% vs {comparison.baselineFinal.campusHealthPct}% baseline (+{comparison.healthGainPercentagePoints} percentage points
              {comparison.healthRelativeLiftPct !== null && comparison.healthGainPercentagePoints > 0
                ? `, +${comparison.healthRelativeLiftPct}% rel.`
                : ""})
            </p>
          </div>
        </div>

        {/* Visual Comparison Charts */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="text-sm font-semibold text-foreground">
              Campus health trajectory over proportional exercise time
            </p>
            <p className="mb-3 text-xs text-muted-foreground">
              Selected defensive response vs. delayed baseline (percentage health across simulated minutes)
            </p>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={comparison.series}
                  margin={{ top: 8, right: 16, left: -16, bottom: 0 }}
                >
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="elapsedMinutes"
                    type="number"
                    domain={[0, "dataMax"]}
                    tickFormatter={(v) => `T+${v}m`}
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[30, 100]}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    tickLine={false}
                  />
                  <Tooltip
                    labelFormatter={(value) => `Simulation clock: T+${value} min`}
                    contentStyle={{
                      backgroundColor: "var(--surface)",
                      borderColor: "var(--border)",
                      borderRadius: "6px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Line
                    type="monotone"
                    dataKey="guidedHealthPct"
                    name="Selected response"
                    stroke="var(--teal)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    isAnimationActive={!prefersReduced}
                  />
                  <Line
                    type="monotone"
                    dataKey="baselineHealthPct"
                    name="Delayed baseline"
                    stroke="var(--amber-dark)"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                    isAnimationActive={!prefersReduced}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="text-sm font-semibold text-foreground">
              Final resilience benchmarks side-by-side
            </p>
            <p className="mb-3 text-xs text-muted-foreground">
              End-of-exercise comparison across key synthetic continuity indicators
            </p>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={barData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="metric"
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    tickLine={false}
                  />
                  <Tooltip
                    labelFormatter={(value) => `Simulation clock: T+${value} min`}
                    contentStyle={{
                      backgroundColor: "var(--surface)",
                      borderColor: "var(--border)",
                      borderRadius: "6px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="baseline"
                    name="Delayed baseline"
                    fill="var(--sky-300)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={!prefersReduced}
                  />
                  <Bar
                    dataKey="selected"
                    name="Selected response"
                    fill="var(--primary)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={!prefersReduced}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Transparent "How this is calculated" Explanation */}
        <div className="rounded-lg border border-border bg-background/70 px-4 py-3">
          <button
            type="button"
            onClick={() => setShowFormula((prev) => !prev)}
            aria-expanded={showFormula}
            className="flex w-full items-center justify-between text-left text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="inline-flex items-center gap-2">
              <Calculator className="size-4 text-primary" strokeWidth={1.6} aria-hidden="true" />
              <span>How this is calculated (transparent deterministic model)</span>
            </span>
            {showFormula ? (
              <ChevronUp className="size-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-4 text-muted-foreground" />
            )}
          </button>
          {showFormula && (
            <ul className="mt-3 space-y-1.5 border-t border-border pt-2.5 text-xs text-muted-foreground">
              {comparison.formulaNotes.map((line) => (
                <li key={line} className="leading-relaxed">
                  • {line}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
