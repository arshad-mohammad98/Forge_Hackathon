"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpDown, ExternalLink, Info, ShieldAlert, X } from "lucide-react";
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

import { useSafeReducedMotion } from "@/components/motion/primitives";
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
  type DepartmentAttentionItem,
  type DepartmentRiskResponse,
  buildIncidentDrilldownHref,
} from "@/lib/api/analytics";
import { pluralCount } from "@/lib/format";

type SortKey = "score" | "reports" | "high_crit" | "resolution" | "trend" | "name";

function attentionBadgeVariant(
  label: DepartmentAttentionItem["attention_label"],
): "destructive" | "warning" | "amber" | "secondary" {
  if (label === "Priority review") return "destructive";
  if (label === "High attention") return "warning";
  if (label === "Moderate attention") return "amber";
  return "secondary";
}

function attentionBarFill(score: number): string {
  if (score >= 75) return "var(--danger)";
  if (score >= 50) return "var(--coral)";
  if (score >= 25) return "var(--amber)";
  return "var(--chart-1)";
}

export function DepartmentAttentionPanel({
  data,
  filtersMeta,
  mounted,
}: {
  data: DepartmentRiskResponse;
  filtersMeta: AnalyticsFiltersMeta;
  mounted: boolean;
}) {
  const prefersReduced = useSafeReducedMotion();
  const [sortBy, setSortBy] = useState<SortKey>("score");
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedDept, setSelectedDept] =
    useState<DepartmentAttentionItem | null>(null);
  const [showTableOnly, setShowTableOnly] = useState(false);

  useEffect(() => {
    if (!selectedDept) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedDept(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedDept]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortBy(key);
      setSortAsc(key === "name");
    }
  };

  const sorted = [...data.departments].sort((a, b) => {
    let cmp = 0;
    if (sortBy === "score") cmp = a.attention_score - b.attention_score;
    else if (sortBy === "reports") cmp = a.report_count - b.report_count;
    else if (sortBy === "high_crit")
      cmp = a.open_high_critical_count - b.open_high_critical_count;
    else if (sortBy === "resolution")
      cmp = (a.resolution_rate ?? -1) - (b.resolution_rate ?? -1);
    else if (sortBy === "trend") cmp = a.trend_delta - b.trend_delta;
    else cmp = a.department_name.localeCompare(b.department_name);
    return sortAsc ? cmp : -cmp;
  });

  return (
    <Card id="department-attention" accent="teal">
      <CardHeader className="flex flex-col gap-3 border-b border-border sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="font-serif text-lg">
            Department security attention analysis
          </CardTitle>
          <CardDescription>
            Heuristic triage prioritization indicator (0–100) accounting for open serious backlog, aging, campaigns, investigations, and population-adjusted volume where roster size is &gt;= {data.privacy_suppression_threshold}.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowTableOnly((v) => !v)}
          >
            {showTableOnly ? "Show chart & table" : "Table view only"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {!showTableOnly && (
          <div className="h-64 w-full">
            {mounted ? (
              sorted.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={sorted}
                    layout="vertical"
                    margin={{ top: 6, right: 20, left: 12, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border)"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      stroke="var(--muted-foreground)"
                      fontSize={12}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="department_name"
                      width={150}
                      stroke="var(--muted-foreground)"
                      fontSize={11}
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
                      formatter={(value) => [`${value ?? 0} / 100`, "Attention score"]}
                    />
                    <Bar
                      dataKey="attention_score"
                      name="Attention score"
                      radius={[0, 4, 4, 0]}
                      isAnimationActive={!prefersReduced}
                      animationDuration={700}
                      onClick={(entry) => {
                        const row = entry as unknown as DepartmentAttentionItem | undefined;
                        if (row?.department_id) {
                          setSelectedDept(row);
                        }
                      }}
                      className="cursor-pointer"
                    >
                      {sorted.map((dept) => (
                        <Cell
                          key={dept.department_id}
                          fill={attentionBarFill(dept.attention_score)}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  No departments match the current filter selection.
                </div>
              )
            ) : (
              <div className="skeleton-shimmer h-full rounded-md" />
            )}
          </div>
        )}

        {/* Sortable Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("name")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Department
                    <ArrowUpDown className="size-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("score")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Attention score
                    <ArrowUpDown className="size-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("reports")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Reports
                    <ArrowUpDown className="size-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("high_crit")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Open high/crit
                    <ArrowUpDown className="size-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("resolution")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Resolution rate
                    <ArrowUpDown className="size-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("trend")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Period trend
                    <ArrowUpDown className="size-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3 font-medium">Basis</th>
                <th className="py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sorted.map((dept) => (
                <tr key={dept.department_id} className="hover:bg-background/60">
                  <td className="py-2.5 pr-3 font-medium text-foreground">
                    {dept.department_name}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {dept.attention_score}/100
                      </span>
                      <Badge variant={attentionBadgeVariant(dept.attention_label)}>
                        {dept.attention_label}
                      </Badge>
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {dept.report_count}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {dept.open_high_critical_count}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {dept.resolution_rate !== null
                      ? `${dept.resolution_rate.toFixed(1)}%`
                      : "N/A"}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                    {dept.trend_label}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                    {dept.population_basis === "population_adjusted" &&
                    dept.active_member_count !== null
                      ? `Pop-adjusted (n=${dept.active_member_count})`
                      : "Report-based"}
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => setSelectedDept(dept)}
                      >
                        <Info className="size-3" aria-hidden="true" />
                        Why this score?
                      </Button>
                      <Link
                        href={buildIncidentDrilldownHref(filtersMeta, {
                          department_id: dept.department_id,
                        })}
                        className={buttonVariants({
                          variant: "ghost",
                          size: "xs",
                        })}
                      >
                        <ExternalLink className="size-3" aria-hidden="true" />
                        Queue
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Limitations & Privacy Disclosure */}
        <div className="flex flex-col gap-1.5 rounded-md border border-border bg-background/70 px-3.5 py-2.5 text-xs text-muted-foreground">
          <p className="flex items-start gap-1.5 text-foreground">
            <ShieldAlert
              className="mt-0.5 size-3.5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <span>{data.limitations}</span>
          </p>
          {data.unassigned_incidents_count > 0 && (
            <p>
              Note: {pluralCount(data.unassigned_incidents_count, "period report")}{" "}
              {data.unassigned_incidents_count === 1 ? "is" : "are"} not tied to an
              academic department and{" "}
              {data.unassigned_incidents_count === 1 ? "is" : "are"} excluded from
              per-department scores.
            </p>
          )}
        </div>
      </CardContent>

      {/* "Why this score?" Accessible Explanation Drawer */}
      {selectedDept && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-ink/25"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dept-score-drawer-title"
          onClick={() => setSelectedDept(null)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-l border-border bg-surface p-5 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <p className="text-xs font-medium text-primary">
                  Security attention breakdown
                </p>
                <h2
                  id="dept-score-drawer-title"
                  className="font-serif text-xl font-semibold text-foreground"
                >
                  {selectedDept.department_name}
                </h2>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Close score explanation drawer"
                onClick={() => setSelectedDept(null)}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-sky-100/60 px-3.5 py-3">
              <div>
                <p className="text-xs text-muted-foreground">
                  Composite heuristic indicator
                </p>
                <p className="font-serif text-2xl font-semibold text-primary-dark">
                  {selectedDept.attention_score} / 100
                </p>
              </div>
              <Badge variant={attentionBadgeVariant(selectedDept.attention_label)}>
                {selectedDept.attention_label}
              </Badge>
            </div>

            <div className="rounded-md border border-border bg-background/70 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Denominator basis</p>
              <p className="mt-1">{selectedDept.population_note}</p>
            </div>

            <div className="flex flex-col gap-3">
              <p className="text-xs font-semibold text-foreground">
                Contributing heuristic factors
              </p>
              {selectedDept.contributing_factors.map((factor) => {
                const ratio =
                  factor.max_points > 0
                    ? Math.round((factor.points / factor.max_points) * 100)
                    : 0;
                return (
                  <div
                    key={factor.code}
                    className="flex flex-col gap-1.5 rounded-md border border-border bg-surface p-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-foreground">
                        {factor.label}
                      </span>
                      <span className="font-mono font-semibold text-primary-dark">
                        {factor.points} / {factor.max_points} pts
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-sky-100">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          ratio >= 75
                            ? "bg-coral"
                            : ratio >= 40
                              ? "bg-amber"
                              : "bg-primary",
                        )}
                        style={{ width: `${ratio}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">{factor.detail}</p>
                  </div>
                );
              })}
            </div>

            <div className="rounded-md border border-border bg-background/60 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Formula & limitations</p>
              <p className="mt-1">{data.scoring_methodology}</p>
              <p className="mt-1">{data.limitations}</p>
            </div>

            <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-3">
              <Link
                href={buildIncidentDrilldownHref(filtersMeta, {
                  department_id: selectedDept.department_id,
                })}
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                Inspect department incidents
              </Link>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
