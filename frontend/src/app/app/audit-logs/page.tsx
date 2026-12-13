"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Download, RefreshCw, ScrollText, Search } from "lucide-react";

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
import {
  type AuditLogItem,
  exportAuditLogsCsv,
  listAuditLogs,
} from "@/lib/api/audit";

const ENTITY_TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Entities" },
  { value: "incident", label: "Incident" },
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
    fetchLogs()
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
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
    fetchLogs()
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
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge
            variant="outline"
            className="border-primary/35 bg-primary/10 font-mono text-[11px] uppercase tracking-wider text-primary"
          >
            Immutable Audit Trail
          </Badge>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            Audit Logs
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Read-only record of authentication, approval, incident triage, and administrative actions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            disabled={refreshing || loading}
          >
            <RefreshCw
              className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleExportCsv()}
            disabled={exporting}
          >
            <Download className="size-3.5" />
            {exporting ? "Exporting..." : "Export CSV"}
          </Button>
        </div>
      </div>

      {exportError && (
        <p className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-2.5 text-xs text-danger">
          {exportError}
        </p>
      )}

      {/* Filters */}
      <Card className="border-border/80 bg-card/90">
        <CardContent className="pt-5">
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
                  Actor (Email or ID)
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
                  Entity Type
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
                  From Date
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
                  To Date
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
              <Button type="submit" size="sm" variant="secondary">
                <Search className="size-3.5" />
                Apply Filters
              </Button>
              <Button
                type="button"
                size="sm"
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
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Audit Entries ({total})
              </CardTitle>
              <CardDescription>
                Showing {startIndex}–{endIndex} of {total} entry
                {total === 1 ? "" : " entries"} (newest first; CSV capped at 5,000 rows)
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-mono text-[11px]">
              Append-Only
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <TableRowsSkeleton rows={8} />
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <ScrollText
                className="size-8 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                No audit entries match your filters
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
              >
                Clear Filters
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border/70 text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                    <th className="py-2.5 pr-4 font-medium">Action</th>
                    <th className="py-2.5 pr-4 font-medium">Actor</th>
                    <th className="py-2.5 pr-4 font-medium">Entity</th>
                    <th className="py-2.5 pr-4 font-medium">Metadata</th>
                    <th className="py-2.5 font-medium">Source IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {items.map((entry) => (
                    <tr
                      key={entry.id}
                      className="transition-colors hover:bg-muted/25"
                    >
                      <td className="whitespace-nowrap py-3 pr-4 align-top font-mono text-[11px] text-muted-foreground">
                        {formatPortalDateTime(entry.created_at)}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <Badge
                          variant="outline"
                          className="border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
                        >
                          {entry.action}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 align-top text-xs">
                        {entry.actor_email ? (
                          <div>
                            <p className="font-medium text-foreground">
                              {entry.actor_name ?? entry.actor_email}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground">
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
                        <span className="block max-w-[140px] truncate text-[11px] text-muted-foreground">
                          {entry.entity_id}
                        </span>
                      </td>
                      <td className="max-w-xs py-3 pr-4 align-top">
                        <code className="block break-all rounded border border-border/60 bg-muted/30 px-2 py-1 font-mono text-[11px] text-muted-foreground">
                          {JSON.stringify(entry.metadata ?? {})}
                        </code>
                      </td>
                      <td className="whitespace-nowrap py-3 align-top font-mono text-[11px] text-muted-foreground">
                        {entry.ip_address ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && total > limit && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-xs text-muted-foreground">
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
