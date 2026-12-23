"use client";

import { Clock3, Filter, RotateCcw } from "lucide-react";

import {
  ControlledSelect,
  type SelectOption,
} from "@/components/register/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type AnalyticsFilterQuery,
  type AnalyticsFiltersMeta,
  type DateRangePreset,
  DEFAULT_REPORTING_TIMEZONE,
  type TrendGranularity,
} from "@/lib/api/analytics";
import { INCIDENT_STATUS_LABELS, INCIDENT_TYPE_LABELS } from "@/lib/api/types";

const DATE_RANGE_OPTIONS: SelectOption[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "custom", label: "Custom date range" },
];

const CATEGORY_OPTIONS: SelectOption[] = [
  { value: "all", label: "All categories" },
  { value: "phishing", label: INCIDENT_TYPE_LABELS.phishing },
  { value: "suspicious_login", label: INCIDENT_TYPE_LABELS.suspicious_login },
  { value: "malware", label: INCIDENT_TYPE_LABELS.malware },
  { value: "data_exposure", label: INCIDENT_TYPE_LABELS.data_exposure },
  { value: "other", label: INCIDENT_TYPE_LABELS.other },
];

const SEVERITY_OPTIONS: SelectOption[] = [
  { value: "all", label: "All severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All statuses" },
  { value: "new", label: INCIDENT_STATUS_LABELS.new },
  { value: "under_review", label: INCIDENT_STATUS_LABELS.under_review },
  { value: "investigating", label: INCIDENT_STATUS_LABELS.investigating },
  { value: "resolved", label: INCIDENT_STATUS_LABELS.resolved },
  { value: "closed", label: INCIDENT_STATUS_LABELS.closed },
];

const GRANULARITY_OPTIONS: SelectOption[] = [
  { value: "auto", label: "Auto bucket" },
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
];

export interface AnalyticsFilterBarProps {
  query: AnalyticsFilterQuery;
  filtersMeta?: AnalyticsFiltersMeta;
  departments: Array<{ id: string; name: string }>;
  onChange: (next: AnalyticsFilterQuery) => void;
  onReset: () => void;
  showGranularity?: boolean;
  disabled?: boolean;
}

export function AnalyticsFilterBar({
  query,
  filtersMeta,
  departments,
  onChange,
  onReset,
  showGranularity = true,
  disabled = false,
}: AnalyticsFilterBarProps) {
  const deptOptions: SelectOption[] = [
    { value: "all", label: "All departments" },
    ...departments.map((d) => ({ value: d.id, label: d.name })),
  ];

  const activeRange = query.date_range ?? "30d";
  const activeTz = filtersMeta?.timezone || query.tz || DEFAULT_REPORTING_TIMEZONE;

  const activeBadges: Array<{ key: string; label: string }> = [];
  if (activeRange !== "30d") {
    activeBadges.push({
      key: "date_range",
      label:
        DATE_RANGE_OPTIONS.find((o) => o.value === activeRange)?.label ??
        activeRange,
    });
  }
  if (query.department_id && query.department_id !== "all") {
    const dName =
      filtersMeta?.department_name ||
      departments.find((d) => d.id === query.department_id)?.name ||
      "Selected department";
    activeBadges.push({ key: "department_id", label: `Dept: ${dName}` });
  }
  if (query.category && query.category !== "all") {
    activeBadges.push({
      key: "category",
      label: `Category: ${CATEGORY_OPTIONS.find((o) => o.value === query.category)?.label ?? query.category}`,
    });
  }
  if (query.severity && query.severity !== "all") {
    activeBadges.push({
      key: "severity",
      label: `Severity: ${query.severity}`,
    });
  }
  if (query.status && query.status !== "all") {
    activeBadges.push({
      key: "status",
      label: `Status: ${STATUS_OPTIONS.find((o) => o.value === query.status)?.label ?? query.status}`,
    });
  }
  if (query.granularity) {
    activeBadges.push({
      key: "granularity",
      label: `Bucket: ${query.granularity}`,
    });
  }

  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Filter className="size-3.5 text-primary" strokeWidth={1.75} aria-hidden="true" />
              Analytics filters
            </span>
            <Badge variant="outline" className="gap-1 font-normal">
              <Clock3 className="size-3 text-primary" strokeWidth={1.75} aria-hidden="true" />
              Timezone: {activeTz}
            </Badge>
            {filtersMeta && (
              <span>
                Window: {filtersMeta.date_from} to {filtersMeta.date_to} (prior:{" "}
                {filtersMeta.previous_date_from} to {filtersMeta.previous_date_to})
              </span>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onReset}
            disabled={disabled || activeBadges.length === 0}
          >
            <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            Reset filters
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="flex flex-col gap-1">
            <Label htmlFor="analytics-date-range" className="text-xs">
              Date range
            </Label>
            <ControlledSelect
              id="analytics-date-range"
              value={activeRange}
              options={DATE_RANGE_OPTIONS}
              placeholder="Last 30 days"
              onChange={(val) => {
                const nextRange = (val || "30d") as DateRangePreset;
                onChange({
                  ...query,
                  date_range: nextRange,
                  date_from:
                    nextRange === "custom"
                      ? query.date_from || filtersMeta?.date_from || ""
                      : undefined,
                  date_to:
                    nextRange === "custom"
                      ? query.date_to || filtersMeta?.date_to || ""
                      : undefined,
                });
              }}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="analytics-department" className="text-xs">
              Department
            </Label>
            <ControlledSelect
              id="analytics-department"
              value={query.department_id || "all"}
              options={deptOptions}
              placeholder="All departments"
              onChange={(val) =>
                onChange({
                  ...query,
                  department_id: val && val !== "all" ? val : undefined,
                })
              }
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="analytics-category" className="text-xs">
              Incident category
            </Label>
            <ControlledSelect
              id="analytics-category"
              value={query.category || "all"}
              options={CATEGORY_OPTIONS}
              placeholder="All categories"
              onChange={(val) =>
                onChange({
                  ...query,
                  category: val && val !== "all" ? val : undefined,
                })
              }
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="analytics-severity" className="text-xs">
              Severity
            </Label>
            <ControlledSelect
              id="analytics-severity"
              value={query.severity || "all"}
              options={SEVERITY_OPTIONS}
              placeholder="All severities"
              onChange={(val) =>
                onChange({
                  ...query,
                  severity: val && val !== "all" ? val : undefined,
                })
              }
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="analytics-status" className="text-xs">
              Incident status
            </Label>
            <ControlledSelect
              id="analytics-status"
              value={query.status || "all"}
              options={STATUS_OPTIONS}
              placeholder="All statuses"
              onChange={(val) =>
                onChange({
                  ...query,
                  status: val && val !== "all" ? val : undefined,
                })
              }
            />
          </div>

          {showGranularity && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="analytics-granularity" className="text-xs">
                Trend grouping
              </Label>
              <ControlledSelect
                id="analytics-granularity"
                value={query.granularity || "auto"}
                options={GRANULARITY_OPTIONS}
                placeholder="Auto bucket"
                onChange={(val) =>
                  onChange({
                    ...query,
                    granularity:
                      val && val !== "auto" ? (val as TrendGranularity) : undefined,
                  })
                }
              />
            </div>
          )}
        </div>

        {activeRange === "custom" && (
          <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:max-w-md">
            <div className="flex flex-col gap-1">
              <Label htmlFor="analytics-custom-from" className="text-xs">
                From date ({activeTz})
              </Label>
              <Input
                id="analytics-custom-from"
                type="date"
                value={query.date_from || filtersMeta?.date_from || ""}
                onChange={(e) =>
                  onChange({
                    ...query,
                    date_range: "custom",
                    date_from: e.target.value,
                    date_to: query.date_to || filtersMeta?.date_to || e.target.value,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="analytics-custom-to" className="text-xs">
                To date ({activeTz})
              </Label>
              <Input
                id="analytics-custom-to"
                type="date"
                value={query.date_to || filtersMeta?.date_to || ""}
                onChange={(e) =>
                  onChange({
                    ...query,
                    date_range: "custom",
                    date_from: query.date_from || filtersMeta?.date_from || e.target.value,
                    date_to: e.target.value,
                  })
                }
              />
            </div>
          </div>
        )}

        {activeBadges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
            <span className="text-xs text-muted-foreground">Active:</span>
            {activeBadges.map((item) => (
              <Badge key={item.key} variant="secondary" className="font-normal">
                {item.label}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
