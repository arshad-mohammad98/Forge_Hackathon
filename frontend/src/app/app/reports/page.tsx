"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PlusCircle, RefreshCw } from "lucide-react";

import {
  SeverityBadge,
  StatusBadge,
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
import { ControlledSelect, type SelectOption } from "@/components/register/form-controls";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  listMyIncidents,
  type ReporterIncidentSummary,
} from "@/lib/api/incidents";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  type IncidentStatus,
  type IncidentType,
} from "@/lib/api/types";

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "new", label: INCIDENT_STATUS_LABELS.new },
  { value: "under_review", label: INCIDENT_STATUS_LABELS.under_review },
  { value: "investigating", label: INCIDENT_STATUS_LABELS.investigating },
  { value: "resolved", label: INCIDENT_STATUS_LABELS.resolved },
  { value: "closed", label: INCIDENT_STATUS_LABELS.closed },
];

const TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Types" },
  { value: "phishing", label: INCIDENT_TYPE_LABELS.phishing },
  { value: "suspicious_login", label: INCIDENT_TYPE_LABELS.suspicious_login },
  { value: "malware", label: INCIDENT_TYPE_LABELS.malware },
  { value: "data_exposure", label: INCIDENT_TYPE_LABELS.data_exposure },
  { value: "other", label: INCIDENT_TYPE_LABELS.other },
];

function MyReportsContent() {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const [items, setItems] = useState<ReporterIncidentSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [shouldStaggerRows, setShouldStaggerRows] = useState(true);

  useEffect(() => {
    if (!loading && items.length > 0 && shouldStaggerRows) {
      const id = window.setTimeout(() => setShouldStaggerRows(false), 600);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [loading, items.length, shouldStaggerRows]);

  const fetchMine = useCallback(
    async (nextStatus: string, nextType: string, nextOffset: number) =>
      listMyIncidents({
        status:
          nextStatus !== "all" ? (nextStatus as IncidentStatus) : undefined,
        type: nextType !== "all" ? (nextType as IncidentType) : undefined,
        limit,
        offset: nextOffset,
      }),
    [],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () => fetchMine(statusFilter, typeFilter, offset),
      { signal: controller.signal },
    )
      .then((res) => {
        if (active) {
          setItems(res.items);
          setTotal(res.total);
          setError(null);
        }
      })
      .catch((err) => {
        if (active && !(err instanceof Error && err.name === "AbortError")) {
          setError(err);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [fetchMine, statusFilter, typeFilter, offset]);

  const handleReload = async () => {
    setLoading(true);
    try {
      const res = await fetchWithColdStartRecovery(() =>
        fetchMine(statusFilter, typeFilter, offset),
      );
      setItems(res.items);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  if (error && items.length === 0) {
    return (
      <PortalErrorState
        error={error}
        backHref="/app"
        backLabel="Back to Dashboard"
        onRetry={() => void handleReload()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="My reports"
        description="Track status progression, analyst updates, and follow-up notes on your submissions."
        actions={
          <Link
            href="/app/report"
            className={buttonVariants({ variant: "default" })}
          >
            <PlusCircle className="size-4" strokeWidth={1.5} />
            Report incident
          </Link>
        }
      />

      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle>Reports history ({total})</CardTitle>
              <CardDescription>
                Filter your submitted reports by status or category.
              </CardDescription>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="w-full sm:w-40">
                <ControlledSelect
                  id="my-reports-status"
                  placeholder="Status"
                  value={statusFilter}
                  options={STATUS_OPTIONS}
                  onChange={(val) => {
                    setStatusFilter(val || "all");
                    setOffset(0);
                    setLoading(true);
                  }}
                />
              </div>
              <div className="w-full sm:w-44">
                <ControlledSelect
                  id="my-reports-type"
                  placeholder="Type"
                  value={typeFilter}
                  options={TYPE_OPTIONS}
                  onChange={(val) => {
                    setTypeFilter(val || "all");
                    setOffset(0);
                    setLoading(true);
                  }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleReload()}
                disabled={loading}
                className="w-full sm:w-auto"
              >
                <RefreshCw className="size-4" strokeWidth={1.5} aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <TableRowsSkeleton rows={5} />
          ) : items.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-muted-foreground">
                {statusFilter !== "all" || typeFilter !== "all"
                  ? "No incident reports match the selected filters."
                  : "You have not submitted any security reports yet."}
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {(statusFilter !== "all" || typeFilter !== "all") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setStatusFilter("all");
                      setTypeFilter("all");
                      setOffset(0);
                      setLoading(true);
                    }}
                  >
                    Clear filters
                  </Button>
                )}
                <Link
                  href="/app/report"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {statusFilter !== "all" || typeFilter !== "all"
                    ? "Report incident"
                    : "Submit your first report"}
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2.5 pr-4 font-medium">Reference</th>
                      <th className="py-2.5 pr-4 font-medium">Type</th>
                      <th className="py-2.5 pr-4 font-medium">Summary</th>
                      <th className="py-2.5 pr-4 font-medium">Severity</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 pr-4 font-medium">Assignee</th>
                      <th className="py-2.5 font-medium">Submitted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.map((inc, idx) => (
                      <MotionTableRow
                        key={inc.id}
                        index={idx}
                        animateRow={shouldStaggerRows}
                        className="transition-colors duration-150 hover:bg-background"
                      >
                        <td className="whitespace-nowrap py-3 pr-4">
                          <Link
                            href={`/app/reports/${inc.id}`}
                            className="font-mono text-xs font-medium text-primary hover:underline"
                          >
                            {inc.reference}
                          </Link>
                        </td>
                        <td className="py-3 pr-4">
                          <TypeBadge type={inc.type} />
                        </td>
                        <td className="max-w-xs py-3 pr-4">
                          <Link
                            href={`/app/reports/${inc.id}`}
                            className="line-clamp-1 text-sm text-foreground hover:text-primary"
                          >
                            {inc.description}
                          </Link>
                        </td>
                        <td className="py-3 pr-4">
                          <SeverityBadge severity={inc.severity} />
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={inc.status} />
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4 text-xs text-muted-foreground">
                          {inc.assignee_name || "Unassigned"}
                        </td>
                        <td className="whitespace-nowrap py-3 text-xs text-muted-foreground">
                          {formatPortalDateTime(inc.created_at)}
                        </td>
                      </MotionTableRow>
                    ))}
                  </tbody>
                </table>
              </div>

              {total > limit && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-muted-foreground">
                  <span>
                    Showing {offset + 1}–
                    {Math.min(offset + items.length, total)} of {total}
                  </span>
                  <div className="flex w-full gap-2 sm:w-auto">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={offset === 0}
                      className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
                      onClick={() => {
                        setLoading(true);
                        setOffset((prev) => Math.max(0, prev - limit));
                      }}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={offset + limit >= total}
                      className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
                      onClick={() => {
                        setLoading(true);
                        setOffset((prev) => prev + limit);
                      }}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function MyReportsPage() {
  return (
    <RoleGuard allowedRoles={["student", "faculty"]}>
      <MyReportsContent />
    </RoleGuard>
  );
}
