"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Filter, Search, ShieldAlert } from "lucide-react";

import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { useMockIncidents } from "@/components/app/mock-incidents-context";
import { RoleGuard } from "@/components/app/role-guard";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
} from "@/lib/mock-data";

const STATUS_FILTER_OPTIONS: { value: "all" | IncidentStatus; label: string }[] = [
  { value: "all", label: "All Statuses" },
  { value: "new", label: INCIDENT_STATUS_LABELS.new },
  { value: "under_review", label: INCIDENT_STATUS_LABELS.under_review },
  { value: "investigating", label: INCIDENT_STATUS_LABELS.investigating },
  { value: "resolved", label: INCIDENT_STATUS_LABELS.resolved },
  { value: "closed", label: INCIDENT_STATUS_LABELS.closed },
];

const SEVERITY_FILTER_OPTIONS: {
  value: "all" | IncidentSeverity;
  label: string;
}[] = [
  { value: "all", label: "All Severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const TYPE_FILTER_OPTIONS: { value: "all" | IncidentType; label: string }[] = [
  { value: "all", label: "All Types" },
  { value: "phishing", label: INCIDENT_TYPE_LABELS.phishing },
  { value: "suspicious_login", label: INCIDENT_TYPE_LABELS.suspicious_login },
  { value: "malware", label: INCIDENT_TYPE_LABELS.malware },
  { value: "data_exposure", label: INCIDENT_TYPE_LABELS.data_exposure },
  { value: "other", label: INCIDENT_TYPE_LABELS.other },
];

export default function AdminIncidentsPage() {
  const router = useRouter();
  const { incidents } = useMockIncidents();

  const [statusFilter, setStatusFilter] = useState<"all" | IncidentStatus>(
    "all",
  );
  const [severityFilter, setSeverityFilter] = useState<
    "all" | IncidentSeverity
  >("all");
  const [typeFilter, setTypeFilter] = useState<"all" | IncidentType>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredIncidents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (statusFilter !== "all" && inc.status !== statusFilter) return false;
      if (severityFilter !== "all" && inc.severity !== severityFilter)
        return false;
      if (typeFilter !== "all" && inc.type !== typeFilter) return false;
      if (query) {
        const matches =
          inc.id.toLowerCase().includes(query) ||
          inc.title.toLowerCase().includes(query) ||
          inc.department.toLowerCase().includes(query) ||
          inc.assignee.toLowerCase().includes(query);
        if (!matches) return false;
      }
      return true;
    });
  }, [incidents, searchQuery, severityFilter, statusFilter, typeFilter]);

  function resetFilters() {
    setStatusFilter("all");
    setSeverityFilter("all");
    setTypeFilter("all");
    setSearchQuery("");
  }

  return (
    <RoleGuard allowedRoles={["admin", "super_admin"]}>
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Institution Incident Queue
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Filter campus threat reports by status, severity, or type. Select any
          row to investigate and triage.
        </p>
      </div>

      {/* Filters Bar */}
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Filter className="size-4 text-primary" aria-hidden="true" />
            Filter Incidents
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              placeholder="Search ID, title, dept..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>

          <Select
            items={STATUS_FILTER_OPTIONS}
            value={statusFilter}
            onValueChange={(val) =>
              setStatusFilter((val as "all" | IncidentStatus) ?? "all")
            }
          >
            <SelectTrigger className="h-8 w-full bg-input/25 text-xs">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent align="start">
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            items={SEVERITY_FILTER_OPTIONS}
            value={severityFilter}
            onValueChange={(val) =>
              setSeverityFilter((val as "all" | IncidentSeverity) ?? "all")
            }
          >
            <SelectTrigger className="h-8 w-full bg-input/25 text-xs">
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent align="start">
              {SEVERITY_FILTER_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            items={TYPE_FILTER_OPTIONS}
            value={typeFilter}
            onValueChange={(val) =>
              setTypeFilter((val as "all" | IncidentType) ?? "all")
            }
          >
            <SelectTrigger className="h-8 w-full bg-input/25 text-xs">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent align="start">
              {TYPE_FILTER_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {/* Incidents Table */}
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="flex flex-row items-center justify-between border-b border-border/70 pb-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              Incidents ({filteredIncidents.length})
            </CardTitle>
            <CardDescription>
              Local mock state — updates on detail pages persist across this
              session
            </CardDescription>
          </div>
          {(statusFilter !== "all" ||
            severityFilter !== "all" ||
            typeFilter !== "all" ||
            searchQuery) && (
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
              Clear filters
            </Button>
          )}
        </CardHeader>

        <CardContent className="p-0">
          {filteredIncidents.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No incidents match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/35 text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-3 font-medium">ID</th>
                    <th className="px-4 py-3 font-medium">Incident</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Severity</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Assignee</th>
                    <th className="hidden px-4 py-3 font-medium lg:table-cell">
                      Reported
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredIncidents.map((inc) => (
                    <tr
                      key={inc.id}
                      onClick={() => router.push(`/app/incidents/${inc.id}`)}
                      className="cursor-pointer transition-colors hover:bg-muted/40"
                    >
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs font-medium text-primary">
                        <Link
                          href={`/app/incidents/${inc.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline"
                        >
                          {inc.id}
                        </Link>
                      </td>
                      <td className="max-w-xs px-4 py-3.5">
                        <p className="truncate font-medium text-foreground">
                          {inc.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {inc.department}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <TypeBadge type={inc.type} />
                      </td>
                      <td className="px-4 py-3.5">
                        <SeverityBadge severity={inc.severity} />
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={inc.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-muted-foreground">
                        {inc.assignee}
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3.5 font-mono text-xs text-muted-foreground lg:table-cell">
                        {inc.reportedAt}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
    </RoleGuard>
  );
}
