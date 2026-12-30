"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { RefreshCw, Search } from "lucide-react";

import {
  SeverityBadge,
  StatusBadge,
  ThreatClassificationBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { MotionTableRow } from "@/components/motion/primitives";
import { PageHeader } from "@/components/app/page-header";
import {
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import {
  ControlledSelect,
  type SelectOption,
} from "@/components/register/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type AdminIncidentListItem,
  getAdminIncidentDetail,
  listActiveInstitutionAdmins,
  listAdminIncidents,
  listInstitutionDepartments,
} from "@/lib/api/admin-incidents";
import { getDemoDepartments } from "@/lib/api/demo";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import type { ThreatClassification } from "@/lib/api/types";
import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
} from "@/lib/api/types";
import { useAuth } from "@/lib/auth";

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "new", label: INCIDENT_STATUS_LABELS.new },
  { value: "under_review", label: INCIDENT_STATUS_LABELS.under_review },
  { value: "investigating", label: INCIDENT_STATUS_LABELS.investigating },
  { value: "resolved", label: INCIDENT_STATUS_LABELS.resolved },
  { value: "closed", label: INCIDENT_STATUS_LABELS.closed },
];

const SEVERITY_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Types" },
  { value: "phishing", label: INCIDENT_TYPE_LABELS.phishing },
  { value: "suspicious_login", label: INCIDENT_TYPE_LABELS.suspicious_login },
  { value: "malware", label: INCIDENT_TYPE_LABELS.malware },
  { value: "data_exposure", label: INCIDENT_TYPE_LABELS.data_exposure },
  { value: "other", label: INCIDENT_TYPE_LABELS.other },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: "newest", label: "Newest First" },
  { value: "severity", label: "Highest Severity First" },
  { value: "score", label: "Highest AI Score First" },
];

type QueueSortOption = "newest" | "severity" | "score";

interface IncidentAiMeta {
  score: number | null;
  classification: ThreatClassification | string | null;
}

const WEEKDAY_SHORT = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

function AdminIncidentsContent() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const limit = 20;

  const initialStatus = searchParams.get("status") || "all";
  const initialSeverity = searchParams.get("severity") || "all";
  const initialType = searchParams.get("type") || "all";
  const initialAssignee = searchParams.get("assignee_id") || "all";
  const initialDept = searchParams.get("department_id") || "all";
  const initialDateFrom = searchParams.get("date_from") || "";
  const initialDateTo = searchParams.get("date_to") || "";
  const initialCategory = searchParams.get("category") || "";
  const initialWeekdayParam = searchParams.get("weekday");
  const initialHourParam = searchParams.get("hour");
  const initialTz = searchParams.get("tz") || "";

  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [severityFilter, setSeverityFilter] = useState(initialSeverity);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [assigneeFilter, setAssigneeFilter] = useState(initialAssignee);
  const [departmentFilter, setDepartmentFilter] = useState(initialDept);
  const [dateFromFilter, setDateFromFilter] = useState(initialDateFrom);
  const [dateToFilter, setDateToFilter] = useState(initialDateTo);
  const [categoryFilter, setCategoryFilter] = useState(initialCategory);
  const [weekdayFilter, setWeekdayFilter] = useState<number | undefined>(() => {
    if (initialWeekdayParam === null) return undefined;
    const n = Number(initialWeekdayParam);
    return Number.isInteger(n) && n >= 0 && n <= 6 ? n : undefined;
  });
  const [hourFilter, setHourFilter] = useState<number | undefined>(() => {
    if (initialHourParam === null) return undefined;
    const n = Number(initialHourParam);
    return Number.isInteger(n) && n >= 0 && n <= 23 ? n : undefined;
  });
  const [tzFilter, setTzFilter] = useState(initialTz);
  const [sortBy, setSortBy] = useState<QueueSortOption>("newest");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [offset, setOffset] = useState(0);

  const [adminOptions, setAdminOptions] = useState<SelectOption[]>([
    { value: "all", label: "All Assignees" },
    { value: "unassigned", label: "Unassigned Only" },
  ]);
  const [departmentOptions, setDepartmentOptions] = useState<SelectOption[]>([
    { value: "all", label: "All Departments" },
  ]);

  const [items, setItems] = useState<AdminIncidentListItem[]>([]);
  const [aiMetaById, setAiMetaById] = useState<Record<string, IncidentAiMeta>>({});
  const aiMetaCacheRef = useRef<Record<string, IncidentAiMeta>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [shouldStaggerRows, setShouldStaggerRows] = useState(true);

  const hydrateAiFields = useCallback(async (rows: AdminIncidentListItem[]) => {
    const missing = rows.filter(
      (row) =>
        row.ai_risk_score === undefined && !(row.id in aiMetaCacheRef.current),
    );
    if (missing.length === 0) {
      return;
    }

    setAiLoading(true);
    try {
      const results = await Promise.allSettled(
        missing.map((row) => getAdminIncidentDetail(row.id)),
      );
      const nextEntries: Record<string, IncidentAiMeta> = {};
      results.forEach((result, index) => {
        const incidentId = missing[index].id;
        if (result.status === "fulfilled") {
          const detail = result.value;
          nextEntries[incidentId] = {
            score: detail.ai_analysis?.score ?? detail.ai_risk_score ?? null,
            classification:
              detail.ai_analysis?.classification ??
              detail.ai_classification ??
              null,
          };
        } else {
          nextEntries[incidentId] = { score: null, classification: null };
        }
      });
      aiMetaCacheRef.current = { ...aiMetaCacheRef.current, ...nextEntries };
      setAiMetaById(aiMetaCacheRef.current);
    } finally {
      setAiLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!loading && items.length > 0 && shouldStaggerRows) {
      const id = window.setTimeout(() => setShouldStaggerRows(false), 600);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [loading, items.length, shouldStaggerRows]);

  // Load filter dropdown options (institution admins and departments).
  useEffect(() => {
    let active = true;
    const institutionId = user?.institution_id;
    const isDemo = Boolean(user?.is_demo);

    Promise.all([
      listActiveInstitutionAdmins().catch(() => []),
      isDemo
        ? getDemoDepartments().catch(() => [])
        : institutionId
          ? listInstitutionDepartments(institutionId).catch(() => [])
          : Promise.resolve([]),
    ]).then(([admins, departments]) => {
      if (!active) return;
      setAdminOptions([
        { value: "all", label: "All Assignees" },
        { value: "unassigned", label: "Unassigned Only" },
        ...admins.map((admin) => ({
          value: admin.id,
          label: admin.full_name,
        })),
      ]);
      setDepartmentOptions([
        { value: "all", label: "All Departments" },
        ...departments.map((dept) => ({
          value: dept.id,
          label: dept.name,
        })),
      ]);
    });

    return () => {
      active = false;
    };
  }, [user?.institution_id, user?.is_demo]);

  // Debounce text search slightly so typing filters naturally.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput !== appliedSearch) {
        setAppliedSearch(searchInput);
        setOffset(0);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, appliedSearch]);

  const fetchQueue = useCallback(async () => {
    return listAdminIncidents({
      status:
        statusFilter !== "all" ? (statusFilter as IncidentStatus) : undefined,
      severity:
        severityFilter !== "all"
          ? (severityFilter as IncidentSeverity)
          : undefined,
      type: typeFilter !== "all" ? (typeFilter as IncidentType) : undefined,
      assignee_id: assigneeFilter !== "all" ? assigneeFilter : undefined,
      department_id:
        departmentFilter !== "all" ? departmentFilter : undefined,
      date_from: dateFromFilter || undefined,
      date_to: dateToFilter || undefined,
      category: categoryFilter || undefined,
      weekday: weekdayFilter,
      hour: hourFilter,
      tz: tzFilter || undefined,
      search: appliedSearch.trim() || undefined,
      sort: sortBy === "severity" ? "severity" : "newest",
      limit,
      offset,
    });
  }, [
    statusFilter,
    severityFilter,
    typeFilter,
    assigneeFilter,
    departmentFilter,
    dateFromFilter,
    dateToFilter,
    categoryFilter,
    weekdayFilter,
    hourFilter,
    tzFilter,
    appliedSearch,
    sortBy,
    offset,
  ]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => fetchQueue(), { signal: controller.signal })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
        void hydrateAiFields(res.items);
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
  }, [fetchQueue, hydrateAiFields]);

  const handleManualRefresh = () => {
    setRefreshing(true);
    aiMetaCacheRef.current = {};
    fetchWithColdStartRecovery(() => fetchQueue())
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        setError(null);
        void hydrateAiFields(res.items);
      })
      .catch((err) => {
        setError(err);
      })
      .finally(() => {
        setRefreshing(false);
      });
  };

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setAppliedSearch(searchInput);
    setOffset(0);
  };

  const clearFilters = () => {
    setStatusFilter("all");
    setSeverityFilter("all");
    setTypeFilter("all");
    setAssigneeFilter("all");
    setDepartmentFilter("all");
    setDateFromFilter("");
    setDateToFilter("");
    setCategoryFilter("");
    setWeekdayFilter(undefined);
    setHourFilter(undefined);
    setTzFilter("");
    setSortBy("newest");
    setSearchInput("");
    setAppliedSearch("");
    setOffset(0);
    router.replace("/app/incidents");
  };

  if (error) {
    return <PortalErrorState error={error} onRetry={handleManualRefresh} />;
  }

  const getRowAi = (item: AdminIncidentListItem): IncidentAiMeta => {
    if (item.ai_risk_score !== undefined) {
      return {
        score: item.ai_risk_score ?? null,
        classification: item.ai_classification ?? null,
      };
    }
    return aiMetaById[item.id] ?? { score: null, classification: null };
  };

  const displayedItems =
    sortBy === "score"
      ? [...items].sort((a, b) => {
          const scoreA = getRowAi(a).score;
          const scoreB = getRowAi(b).score;
          return (scoreB ?? -1) - (scoreA ?? -1);
        })
      : items;

  const startIndex = total === 0 ? 0 : offset + 1;
  const endIndex = Math.min(offset + displayedItems.length, total);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Incident queue"
        description="Filter, assign, investigate, and resolve incidents reported inside your institution."
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={handleManualRefresh}
            disabled={refreshing || loading}
          >
            <RefreshCw className="size-4" strokeWidth={1.5} />
            Refresh
          </Button>
        }
      />

      {/* Filters Card */}
      <Card>
        <CardContent className="flex flex-col gap-4">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.5}
              />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by reference (INC-2026-...) or description keywords..."
                className="pl-9"
              />
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Button
                type="submit"
                variant="secondary"
                className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
              >
                Search
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={clearFilters}
                className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
              >
                Reset
              </Button>
            </div>
          </form>

          {/* Active analytics drill-down pills when opened from charts/heatmap */}
          {(dateFromFilter ||
            dateToFilter ||
            categoryFilter ||
            weekdayFilter !== undefined ||
            hourFilter !== undefined) && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/25 bg-sky-100/60 px-3 py-2 text-xs text-foreground">
              <span className="font-medium text-primary-dark">Analytics slice active:</span>
              {dateFromFilter && dateToFilter && (
                <Badge variant="outline">
                  Window: {dateFromFilter.slice(0, 10)} to {dateToFilter.slice(0, 10)}
                </Badge>
              )}
              {categoryFilter && (
                <Badge variant="outline">AI category: {categoryFilter}</Badge>
              )}
              {weekdayFilter !== undefined && (
                <Badge variant="outline">Day: {WEEKDAY_SHORT[weekdayFilter]}</Badge>
              )}
              {hourFilter !== undefined && (
                <Badge variant="outline">
                  Hour: {String(hourFilter).padStart(2, "0")}:00 ({tzFilter || "Asia/Kolkata"})
                </Badge>
              )}
              <Button type="button" variant="ghost" size="xs" onClick={clearFilters}>
                Clear slice
              </Button>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="filter-status" className="text-xs">
                Status
              </Label>
              <ControlledSelect
                id="filter-status"
                placeholder="All Statuses"
                value={statusFilter}
                options={STATUS_OPTIONS}
                onChange={(val) => {
                  setStatusFilter(val || "all");
                  setOffset(0);
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="filter-severity" className="text-xs">
                Severity
              </Label>
              <ControlledSelect
                id="filter-severity"
                placeholder="All Severities"
                value={severityFilter}
                options={SEVERITY_OPTIONS}
                onChange={(val) => {
                  setSeverityFilter(val || "all");
                  setOffset(0);
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="filter-type" className="text-xs">
                Type
              </Label>
              <ControlledSelect
                id="filter-type"
                placeholder="All Types"
                value={typeFilter}
                options={TYPE_OPTIONS}
                onChange={(val) => {
                  setTypeFilter(val || "all");
                  setOffset(0);
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="filter-assignee" className="text-xs">
                Assignee
              </Label>
              <ControlledSelect
                id="filter-assignee"
                placeholder="All Assignees"
                value={assigneeFilter}
                options={adminOptions}
                onChange={(val) => {
                  setAssigneeFilter(val || "all");
                  setOffset(0);
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="filter-department" className="text-xs">
                Department
              </Label>
              <ControlledSelect
                id="filter-department"
                placeholder="All Departments"
                value={departmentFilter}
                options={departmentOptions}
                onChange={(val) => {
                  setDepartmentFilter(val || "all");
                  setOffset(0);
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="filter-sort" className="text-xs">
                Sort order
              </Label>
              <ControlledSelect
                id="filter-sort"
                placeholder="Newest First"
                value={sortBy}
                options={SORT_OPTIONS}
                onChange={(val) => {
                  setSortBy((val as QueueSortOption) || "newest");
                  setOffset(0);
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Queue Table */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Matching incidents ({total})</CardTitle>
              <CardDescription>
                Showing {startIndex}–{endIndex} of {total} incident record
                {total === 1 ? "" : "s"}
              </CardDescription>
            </div>
            <Badge variant="outline">
              {aiLoading ? "Loading AI scores..." : "AI triage enabled"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <TableRowsSkeleton rows={6} />
          ) : displayedItems.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-muted-foreground">
                {statusFilter !== "all" ||
                severityFilter !== "all" ||
                typeFilter !== "all" ||
                assigneeFilter !== "all" ||
                departmentFilter !== "all" ||
                Boolean(appliedSearch) ||
                Boolean(dateFromFilter) ||
                Boolean(dateToFilter) ||
                Boolean(categoryFilter) ||
                weekdayFilter !== undefined ||
                hourFilter !== undefined
                  ? "No incidents match the selected filters."
                  : "No incidents have been reported for your institution yet."}
              </p>
              {(statusFilter !== "all" ||
                severityFilter !== "all" ||
                typeFilter !== "all" ||
                assigneeFilter !== "all" ||
                departmentFilter !== "all" ||
                Boolean(appliedSearch) ||
                Boolean(dateFromFilter) ||
                Boolean(dateToFilter) ||
                Boolean(categoryFilter) ||
                weekdayFilter !== undefined ||
                hourFilter !== undefined) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearFilters}
                  className="mt-3"
                >
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Reference</th>
                    <th className="py-2.5 pr-4 font-medium">Type and summary</th>
                    <th className="py-2.5 pr-4 font-medium">Severity</th>
                    <th className="py-2.5 pr-4 font-medium">AI score</th>
                    <th className="py-2.5 pr-4 font-medium">AI classification</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 pr-4 font-medium">Reporter and dept</th>
                    <th className="py-2.5 pr-4 font-medium">Assignee</th>
                    <th className="py-2.5 pr-4 font-medium">Reported</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {displayedItems.map((item, idx) => {
                    const ai = getRowAi(item);
                    return (
                    <MotionTableRow
                      key={item.id}
                      index={idx}
                      animateRow={shouldStaggerRows}
                      className="transition-colors duration-150 hover:bg-background"
                    >
                      <td className="py-3 pr-4 align-top font-mono text-xs font-medium text-primary">
                        <Link
                          href={`/app/incidents/${item.id}`}
                          className="hover:underline"
                        >
                          {item.reference}
                        </Link>
                      </td>
                      <td className="max-w-xs py-3 pr-4 align-top">
                        <div className="flex flex-col gap-1">
                          <TypeBadge type={item.type} />
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {item.description}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <SeverityBadge severity={item.severity} />
                      </td>
                      <td className="py-3 pr-4 align-top text-xs font-medium text-foreground">
                        {ai.score !== null ? (
                          `${ai.score} / 100`
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        {ai.score !== null && ai.classification ? (
                          <ThreatClassificationBadge
                            classification={ai.classification}
                          />
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="py-3 pr-4 align-top text-xs">
                        <p className="font-medium text-foreground">
                          {item.reporter_name}
                        </p>
                        <p className="text-muted-foreground">
                          {item.department_name ?? "No department"}
                        </p>
                      </td>
                      <td className="py-3 pr-4 align-top text-xs">
                        {item.assignee_name ? (
                          <span className="font-medium text-foreground">
                            {item.assignee_name}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top text-xs text-muted-foreground">
                        {formatPortalDateTime(item.created_at)}
                      </td>
                      <td className="py-3 text-right align-top">
                        <Link
                          href={`/app/incidents/${item.id}`}
                          className={buttonVariants({
                            variant: "outline",
                            size: "xs",
                          })}
                        >
                          Inspect
                        </Link>
                      </td>
                    </MotionTableRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          {!loading && total > limit && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
              <span>
                Page {Math.floor(offset / limit) + 1} of{" "}
                {Math.max(1, Math.ceil(total / limit))}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={offset + limit >= total}
                  onClick={() => setOffset(offset + limit)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminIncidentsPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <Suspense fallback={<TableRowsSkeleton rows={6} />}>
        <AdminIncidentsContent />
      </Suspense>
    </RoleGuard>
  );
}
