"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Clock3, Table2 } from "lucide-react";
import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type AnalyticsFiltersMeta,
  type HeatmapCell,
  type HeatmapResponse,
  buildIncidentDrilldownHref,
} from "@/lib/api/analytics";

const WEEKDAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const WEEKDAYS_FULL = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

function cellIntensityClass(count: number, maxCount: number): string {
  if (count === 0 || maxCount === 0) {
    return "bg-background text-muted-foreground hover:border-primary/40";
  }
  const ratio = count / maxCount;
  if (ratio >= 0.8) {
    return "bg-primary text-primary-foreground font-semibold hover:bg-primary-hover";
  }
  if (ratio >= 0.55) {
    return "bg-primary/75 text-primary-foreground font-medium hover:bg-primary";
  }
  if (ratio >= 0.3) {
    return "bg-sky-300 text-foreground font-medium hover:bg-primary/50";
  }
  if (ratio > 0.1) {
    return "bg-sky-200 text-foreground hover:bg-sky-300";
  }
  return "bg-sky-100 text-foreground hover:bg-sky-200";
}

export function ReportingActivityHeatmap({
  data,
  filtersMeta,
}: {
  data: HeatmapResponse;
  filtersMeta: AnalyticsFiltersMeta;
}) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [activeCell, setActiveCell] = useState<HeatmapCell | null>(null);
  const [mobileDay, setMobileDay] = useState<number>(0);

  const cellMap = new Map<string, HeatmapCell>();
  for (const c of data.cells) {
    cellMap.set(`${c.weekday}-${c.hour}`, c);
  }

  const nonZeroCells = data.cells.filter((c) => c.count > 0);
  const mobileHours = data.cells.filter((c) => c.weekday === mobileDay);

  const handleCellInspect = (cell: HeatmapCell) => {
    const href = buildIncidentDrilldownHref(filtersMeta, {
      weekday: cell.weekday,
      hour: cell.hour,
      tz: data.timezone,
    });
    router.push(href);
  };

  return (
    <Card accent="blue">
      <CardHeader className="flex flex-col gap-3 border-b border-border sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="font-serif text-lg">
            Reporting activity (by submission time)
          </CardTitle>
          <CardDescription>
            Day-of-week and hour-of-day distribution in {data.timezone}. Click any active slot to inspect matching reports.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Badge variant="outline" className="gap-1 font-normal">
            <Clock3 className="size-3 text-primary" aria-hidden="true" />
            {data.timezone}
          </Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setViewMode((prev) => (prev === "grid" ? "table" : "grid"))
            }
          >
            <Table2 className="size-3.5" aria-hidden="true" />
            {viewMode === "grid" ? "Accessible table" : "Heatmap view"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/* Peak Summary & Live Inspect Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-sky-100/50 px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <strong className="text-foreground">Total reports:</strong>{" "}
              <span className="font-mono">{data.total_reports}</span>
            </span>
            <span>
              <strong className="text-foreground">Maximum activity:</strong>{" "}
              {data.peak_period ? (
                <span className="font-medium text-primary-dark">
                  {data.peak_period.weekday_label} {data.peak_period.hour_label} (
                  {data.peak_period.count} report
                  {data.peak_period.count === 1 ? "" : "s"})
                </span>
              ) : (
                <span className="text-muted-foreground">No activity in period</span>
              )}
            </span>
          </div>
          <div
            aria-live="polite"
            className="font-medium text-primary-dark"
          >
            {activeCell
              ? `${activeCell.weekday_label} ${activeCell.hour_label}: ${activeCell.count} report${activeCell.count === 1 ? "" : "s"} (${activeCell.percentage.toFixed(1)}%)`
              : "Hover or focus a cell to inspect slot details"}
          </div>
        </div>

        {viewMode === "table" ? (
          <div className="max-h-72 overflow-y-auto overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Day</th>
                  <th className="py-2 pr-3 font-medium">Hour ({data.timezone})</th>
                  <th className="py-2 pr-3 font-medium">Reports</th>
                  <th className="py-2 pr-3 font-medium">Share</th>
                  <th className="py-2 text-right font-medium">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {nonZeroCells.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-center text-muted-foreground"
                    >
                      No submissions recorded in the selected window.
                    </td>
                  </tr>
                ) : (
                  nonZeroCells.map((cell) => (
                    <tr key={`${cell.weekday}-${cell.hour}`}>
                      <td className="py-1.5 pr-3 font-medium text-foreground">
                        {cell.weekday_label}
                      </td>
                      <td className="py-1.5 pr-3 font-mono">{cell.hour_label}</td>
                      <td className="py-1.5 pr-3 font-mono font-semibold">
                        {cell.count}
                      </td>
                      <td className="py-1.5 pr-3">{cell.percentage.toFixed(1)}%</td>
                      <td className="py-1.5 text-right">
                        <Link
                          href={buildIncidentDrilldownHref(filtersMeta, {
                            weekday: cell.weekday,
                            hour: cell.hour,
                            tz: data.timezone,
                          })}
                          className="text-primary hover:underline"
                        >
                          Open matching
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            {/* Desktop / Tablet 7x24 Grid */}
            <div className="hidden overflow-x-auto sm:block">
              <div className="min-w-[660px]">
                <div className="mb-1.5 grid grid-cols-[64px_repeat(24,minmax(0,1fr))] gap-1 text-center text-[10px] text-muted-foreground">
                  <div />
                  {Array.from({ length: 24 }, (_, hr) => (
                    <div key={hr} className="font-mono">
                      {hr % 3 === 0 ? `${String(hr).padStart(2, "0")}` : ""}
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-1">
                  {WEEKDAYS_SHORT.map((dayLabel, wd) => (
                    <div
                      key={dayLabel}
                      className="grid grid-cols-[64px_repeat(24,minmax(0,1fr))] items-center gap-1"
                    >
                      <span className="pr-2 text-right text-xs font-medium text-muted-foreground">
                        {dayLabel}
                      </span>
                      {Array.from({ length: 24 }, (_, hr) => {
                        const cell = cellMap.get(`${wd}-${hr}`) ?? {
                          weekday: wd,
                          weekday_label: WEEKDAYS_FULL[wd],
                          hour: hr,
                          hour_label: `${String(hr).padStart(2, "0")}:00`,
                          count: 0,
                          percentage: 0,
                        };
                        return (
                          <button
                            key={`${wd}-${hr}`}
                            type="button"
                            onMouseEnter={() => setActiveCell(cell)}
                            onFocus={() => setActiveCell(cell)}
                            onClick={() => handleCellInspect(cell)}
                            title={`${cell.weekday_label} ${cell.hour_label}: ${cell.count} report${cell.count === 1 ? "" : "s"}`}
                            aria-label={`${cell.weekday_label} ${cell.hour_label}: ${cell.count} report${cell.count === 1 ? "" : "s"}`}
                            className={cn(
                              "flex h-7 items-center justify-center rounded border border-border/70 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              cellIntensityClass(cell.count, data.max_count),
                            )}
                          >
                            {cell.count > 0 ? cell.count : ""}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Mobile Compact Day Selector + 4-Column Hour Grid */}
            <div className="flex flex-col gap-3 sm:hidden">
              <div className="grid grid-cols-7 gap-1" role="group" aria-label="Day of week">
                {WEEKDAYS_SHORT.map((dayLabel, wd) => (
                  <button
                    key={dayLabel}
                    type="button"
                    aria-pressed={mobileDay === wd}
                    aria-label={WEEKDAYS_FULL[wd]}
                    onClick={() => setMobileDay(wd)}
                    className={cn(
                      "rounded-md border px-1 py-1.5 text-center text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      mobileDay === wd
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-surface text-foreground",
                    )}
                  >
                    {dayLabel}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {mobileHours.map((cell) => (
                  <button
                    key={cell.hour}
                    type="button"
                    aria-label={`${cell.weekday_label} ${cell.hour_label}: ${cell.count} report${cell.count === 1 ? "" : "s"}`}
                    onClick={() => handleCellInspect(cell)}
                    onFocus={() => setActiveCell(cell)}
                    className={cn(
                      "flex flex-col items-center justify-center rounded-md border border-border px-1.5 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      cellIntensityClass(cell.count, data.max_count),
                    )}
                  >
                    <span className="font-mono text-[10px] opacity-85">
                      {cell.hour_label}
                    </span>
                    <span className="font-mono text-sm font-semibold">
                      {cell.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{data.disclaimer}</span>
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span>Less</span>
            <span className="inline-block size-3 rounded border border-border bg-background" />
            <span className="inline-block size-3 rounded border border-border bg-sky-100" />
            <span className="inline-block size-3 rounded border border-border bg-sky-200" />
            <span className="inline-block size-3 rounded border border-border bg-sky-300" />
            <span className="inline-block size-3 rounded border border-border bg-primary" />
            <span>More</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
