"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Download, RefreshCw } from "lucide-react";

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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { pluralCount } from "@/lib/format";
import {
  type AuditLogItem,
  exportAuditLogsCsv,
  listAuditLogs,
} from "@/lib/api/audit";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";

const ENTITY_TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Entities" },
  { value: "incident", label: "Incident" },
  { value: "investigation", label: "Investigation" },
  { value: "response_recommendation", label: "Recommendation Approval" },
  { value: "monitoring_event", label: "Security Monitoring Event" },
  { value: "monitoring_exposure", label: "Simulated Exposure" },
  { value: "monitoring_workspace", label: "Monitoring Scenario" },
  { value: "digital_twin_simulation", label: "Digital Twin Simulation" },
  { value: "user", label: "User" },
  { value: "announcement", label: "Announcement" },
  { value: "institution", label: "Institution" },
  { value: "admin_invitation", label: "Admin Invitation" },
];

function toStartOfDayIso(dateStr: string): string | undefined {
  return dateStr ? `${dateStr}T00:00:00Z` : undefined;
}

function toEndOfDayIso(dateStr: string): string | undefined {
  return dateStr ? `${dateStr}T23:59:59Z` : undefined;
}

function AuditLogsContent() {
  const limit = 20;

  const [actionInput, setActionInput] = useState("");
  const [actorInput, setActorInput] = useState("");
  const [entityType, setEntityType] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [appliedFilters, setAppliedFilters] = useState<{
    action: string;
    actor: string;
    entityType: string;
    dateFrom: string;
    dateTo: string;
  }>({
    action: "",
    actor: "",
    entityType: "all",
    dateFrom: "",
    dateTo: "",
  });

  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [shouldStaggerRows, setShouldStaggerRows] = useState(true);

  useEffect(() => {
    if (!loading && items.length > 0 && shouldStaggerRows) {
      const id = window.setTimeout(() => setShouldStaggerRows(false), 600);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [loading, items.length, shouldStaggerRows]);

  const fetchLogs = useCallback(async () => {
    return listAuditLogs({
      action: appliedFilters.action || undefined,
      actor: appliedFilters.actor || undefined,
      entity_type:
        appliedFilters.entityType !== "all"
          ? appliedFilters.entityType
          : undefined,
      date_from: toStartOfDayIso(appliedFilters.dateFrom),
      date_to: toEndOfDayIso(appliedFilters.dateTo),
      limit,
      offset,
    });
  }, [appliedFilters, offset]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => fetchLogs(), {
      signal: controller.signal,
    })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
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
  }, [fetchLogs]);

  const handleApplyFilters = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setExportError(null);
    setAppliedFilters({
      action: actionInput.trim(),
      actor: actorInput.trim(),
      entityType,
      dateFrom,
      dateTo,
    });
    setOffset(0);
  };

  const handleResetFilters = () => {
    setActionInput("");
    setActorInput("");
    setEntityType("all");
    setDateFrom("");
    setDateTo("");
    setAppliedFilters({
      action: "",
      actor: "",
      entityType: "all",
      dateFrom: "",
      dateTo: "",
    });
    setOffset(0);
    setExportError(null);
  };

  const handleManualRefresh = () => {
    setRefreshing(true);
    fetchWithColdStartRecovery(() => fetchLogs())
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        setError(err);
      })
      .finally(() => {
        setRefreshing(false);
      });
  };

  const handleExportCsv = async () => {
    setExportError(null);
    setExporting(true);
    try {
      const blob = await exportAuditLogsCsv({
        action: appliedFilters.action || undefined,
        actor: appliedFilters.actor || undefined,
        entity_type:
          appliedFilters.entityType !== "all"
            ? appliedFilters.entityType
            : undefined,
        date_from: toStartOfDayIso(appliedFilters.dateFrom),
        date_to: toEndOfDayIso(appliedFilters.dateTo),
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "audit-logs.csv";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(
        err instanceof ApiError
          ? err.message
          : "Unable to export audit logs CSV.",
      );
    } finally {
      setExporting(false);
    }
  };

  if (error) {
    return <PortalErrorState error={error} onRetry={handleManualRefresh} />;
  }

  const startIndex = total === 0 ? 0 : offset + 1;
  const endIndex = Math.min(offset + items.length, total);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Audit logs"
        description="Read-only record of authentication, approval, incident triage, and administrative actions."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={handleManualRefresh}
              disabled={refreshing || loading}
            >
              <RefreshCw className="size-4" strokeWidth={1.5} />
              Refresh
            </Button>
            <Button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={exporting}
            >
              <Download className="size-4" strokeWidth={1.5} />
              {exporting ? "Exporting..." : "Export CSV"}
            </Button>
          </>
        }
      />

      {exportError && (
        <p className="rounded-md border border-danger/30 bg-danger-subtle px-4 py-2.5 text-xs text-danger">
          {exportError}
        </p>
      )}

      {/* Filters */}
      <Card>
        <CardContent>
          <form onSubmit={handleApplyFilters} className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="audit-action" className="text-xs">
                  Action
                </Label>
                <Input
                  id="audit-action"
                  value={actionInput}
                  onChange={(e) => setActionInput(e.target.value)}
                  placeholder="e.g. incident.resolved"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="audit-actor" className="text-xs">
                  Actor (email or ID)
                </Label>
                <Input
                  id="audit-actor"
                  value={actorInput}
                  onChange={(e) => setActorInput(e.target.value)}
                  placeholder="admin@demo-it.edu"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="audit-entity-type" className="text-xs">
                  Entity type
                </Label>
                <ControlledSelect
                  id="audit-entity-type"
                  placeholder="All Entities"
                  value={entityType}
                  options={ENTITY_TYPE_OPTIONS}
                  onChange={(val) => {
                    const nextEntity = val || "all";
                    setEntityType(nextEntity);
                    setAppliedFilters((prev) => ({
                      ...prev,
                      entityType: nextEntity,
                    }));
                    setOffset(0);
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="audit-date-from" className="text-xs">
                  From date
                </Label>
                <Input
                  id="audit-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="audit-date-to" className="text-xs">
                  To date
                </Label>
                <Input
                  id="audit-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="secondary">
                Apply filters
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleResetFilters}
              >
                Reset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Audit Table */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Audit entries ({total})</CardTitle>
              <CardDescription>
                Showing {startIndex}–{endIndex} of{" "}
                {pluralCount(total, "entry", "entries")} (newest first; CSV capped
                at 5,000 rows)
              </CardDescription>
            </div>
            <Badge variant="secondary">Read-only</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <TableRowsSkeleton rows={8} />
          ) : items.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-muted-foreground">
                No audit entries match your filters.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                className="mt-3"
              >
                Clear filters
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                    <th className="py-2.5 pr-4 font-medium">Action</th>
                    <th className="py-2.5 pr-4 font-medium">Actor</th>
                    <th className="py-2.5 pr-4 font-medium">Entity</th>
                    <th className="py-2.5 pr-4 font-medium">Metadata</th>
                    <th className="py-2.5 font-medium">Source IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((entry, idx) => (
                    <MotionTableRow
                      key={entry.id}
                      index={idx}
                      animateRow={shouldStaggerRows}
                      className="transition-colors duration-150 hover:bg-background"
                    >
                      <td className="whitespace-nowrap py-3 pr-4 align-top text-xs text-muted-foreground">
                        {formatPortalDateTime(entry.created_at)}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <Badge variant="secondary">{entry.action}</Badge>
                      </td>
                      <td className="py-3 pr-4 align-top text-xs">
                        {entry.actor_email ? (
                          <div>
                            <p className="font-medium text-foreground">
                              {entry.actor_name ?? entry.actor_email}
                            </p>
                            <p className="font-mono text-xs text-muted-foreground">
                              {entry.actor_email}
                            </p>
                          </div>
                        ) : (
                          <span className="font-mono text-muted-foreground">
                            {entry.actor_user_id ?? "system"}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top font-mono text-xs">
                        <span className="text-foreground">
                          {entry.entity_type}
                        </span>
                        <span className="block max-w-[140px] truncate text-xs text-muted-foreground">
                          {entry.entity_id}
                        </span>
                      </td>
                      <td className="max-w-xs py-3 pr-4 align-top">
                        <code className="block break-all rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-muted-foreground">
                          {JSON.stringify(entry.metadata ?? {})}
                        </code>
                      </td>
                      <td className="whitespace-nowrap py-3 align-top font-mono text-xs text-muted-foreground">
                        {entry.ip_address ?? "—"}
                      </td>
                    </MotionTableRow>
                  ))}
                </tbody>
              </table>
            </div>
          )}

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

export default function AuditLogsPage() {
  return (
    <RoleGuard allowedRoles={["admin", "super_admin"]}>
      <AuditLogsContent />
    </RoleGuard>
  );
}
