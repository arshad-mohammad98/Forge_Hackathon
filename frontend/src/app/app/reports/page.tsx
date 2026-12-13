"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PlusCircle, RefreshCw, ShieldAlert } from "lucide-react";
import { cn } from "cn";

import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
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
    fetchMine(statusFilter, typeFilter, offset)
      .then((res) => {
        if (active) {
          setItems(res.items);
          setTotal(res.total);
          setError(null);
        }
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
  }, [fetchMine, statusFilter, typeFilter, offset]);

  const handleReload = async () => {
    setLoading(true);
    try {
      const res = await fetchMine(statusFilter, typeFilter, offset);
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
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            My Submitted Reports
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track status progression, analyst updates, and follow-up notes on
            your submissions.
          </p>
        </div>
        <Link
          href="/app/report"
          className={cn(
            buttonVariants({ variant: "default" }),
            "w-fit gap-2 font-semibold",
          )}
        >
          <PlusCircle className="size-4" />
          Report Incident
        </Link>
      </div>

      <Card className="border-border/80 bg-card/90">
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="text-lg">
                Reports History ({total})
              </CardTitle>
              <CardDescription>
                Filter your submitted reports by status or category.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-40">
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
              <div className="w-44">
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
                size="sm"
                variant="outline"
                onClick={() => void handleReload()}
                disabled={loading}
                className="gap-1.5"
              >
                <RefreshCw
                  className={cn("size-3.5", loading && "animate-spin")}
                />
                Refresh
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          {loading ? (
            <TableRowsSkeleton rows={5} />
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 p-10 text-center">
              <ShieldAlert
                className="mx-auto mb-2 size-7 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                No incident reports found
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try clearing filters or submit a new threat report.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border/80 font-mono text-[11px] uppercase text-muted-foreground">
                      <th className="py-2.5 pr-4">Reference</th>
                      <th className="py-2.5 pr-4">Type</th>
                      <th className="py-2.5 pr-4">Summary</th>
                      <th className="py-2.5 pr-4">Severity</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 pr-4">Assignee</th>
                      <th className="py-2.5">Submitted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {items.map((inc) => (
                      <tr key={inc.id} className="hover:bg-muted/25">
                        <td className="whitespace-nowrap py-3 pr-4">
                          <Link
                            href={`/app/reports/${inc.id}`}
                            className="font-mono text-xs font-semibold text-primary hover:underline"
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
                            className="line-clamp-1 text-xs text-foreground hover:text-primary"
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
                        <td className="whitespace-nowrap py-3 font-mono text-xs text-muted-foreground">
                          {formatPortalDateTime(inc.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {total > limit && (
                <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-4 text-xs text-muted-foreground">
                  <span>
                    Showing {offset + 1}–
                    {Math.min(offset + items.length, total)} of {total}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={offset === 0}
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
