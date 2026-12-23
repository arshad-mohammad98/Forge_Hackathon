"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  Network,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { cn } from "cn";

import { SeverityBadge } from "@/components/app/incident-badges";
import { formatPortalDateTime } from "@/components/app/portal-states";
import { SafeUrlDisplay } from "@/components/app/safe-url-display";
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
import { formatApiError } from "@/lib/api/error-messages";
import {
  createDemoIncidentFromEvent,
  MONITORING_EVENT_TYPE_LABELS,
  MONITORING_STATUS_LABELS,
  type MonitoringEventItem,
  type MonitoringEventStatus,
  type MonitoringEventType,
  reviewMonitoringEvent,
} from "@/lib/api/security-monitoring";
import type { IncidentSeverity } from "@/lib/api/types";

interface EventTimelinePanelProps {
  events: MonitoringEventItem[];
  totalMatching: number;
  limit: number;
  offset: number;
  availableDepartments: string[];
  canCreateDemoIncident: boolean;
  demoRestrictionNotice: string | null;
  search: string;
  dateFrom: string;
  dateTo: string;
  department: string;
  eventType: string;
  severity: string;
  reviewStatus: string;
  onSearchChange: (val: string) => void;
  onDateFromChange: (val: string) => void;
  onDateToChange: (val: string) => void;
  onDepartmentChange: (val: string) => void;
  onEventTypeChange: (val: string) => void;
  onSeverityChange: (val: string) => void;
  onReviewStatusChange: (val: string) => void;
  onResetFilters: () => void;
  onPageChange: (nextOffset: number) => void;
  onEventUpdated: (updated: MonitoringEventItem) => void;
  onDemoIncidentCreated: () => void;
}

const EVENT_TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All categories" },
  { value: "exposure", label: "Exposure simulation" },
  { value: "after_hours", label: "After-hours activity" },
  { value: "auth_velocity", label: "Authentication velocity" },
  { value: "network_anomaly", label: "Network anomaly" },
];

const SEVERITY_OPTIONS: SelectOption[] = [
  { value: "all", label: "All severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All review statuses" },
  { value: "open", label: "Needs review" },
  { value: "reviewed", label: "Reviewed" },
  { value: "dismissed", label: "Dismissed" },
];

function getReviewStatusVariant(
  status: MonitoringEventStatus,
): "warning" | "success" | "secondary" {
  if (status === "reviewed") return "success";
  if (status === "open") return "warning";
  return "secondary";
}

function EventDetailCard({
  selected,
  canCreateDemoIncident,
  demoRestrictionNotice,
  showCloseButton,
  onCloseMobile,
  onEventUpdated,
  onDemoIncidentCreated,
}: {
  selected: MonitoringEventItem;
  canCreateDemoIncident: boolean;
  demoRestrictionNotice: string | null;
  showCloseButton: boolean;
  onCloseMobile: () => void;
  onEventUpdated: (updated: MonitoringEventItem) => void;
  onDemoIncidentCreated: () => void;
}) {
  const [reviewNote, setReviewNote] = useState(selected.review_note ?? "");
  const [dismissReason, setDismissReason] = useState(selected.dismiss_reason ?? "");
  const [showDismissForm, setShowDismissForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [creatingIncident, setCreatingIncident] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const handleMarkReviewed = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setActionMsg(null);
    setActionErr(null);
    try {
      const updated = await reviewMonitoringEvent(selected.id, {
        action: "review",
        note: reviewNote.trim() || undefined,
      });
      onEventUpdated(updated);
      setActionMsg(
        `Event ${updated.reference} marked reviewed. You can now escalate it to a demonstration incident in Demo mode.`,
      );
    } catch (err) {
      setActionErr(formatApiError(err, "Unable to update event review state."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (dismissReason.trim().length < 5) {
      setActionErr(
        "Please enter at least 5 characters explaining why this event is dismissed.",
      );
      return;
    }
    setSubmitting(true);
    setActionMsg(null);
    setActionErr(null);
    try {
      const updated = await reviewMonitoringEvent(selected.id, {
        action: "dismiss",
        note: reviewNote.trim() || undefined,
        dismiss_reason: dismissReason.trim(),
      });
      onEventUpdated(updated);
      setShowDismissForm(false);
      setActionMsg(`Dismissed ${updated.reference}.`);
    } catch (err) {
      setActionErr(formatApiError(err, "Unable to dismiss event."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateDemoIncident = async () => {
    if (creatingIncident || !canCreateDemoIncident) return;
    setCreatingIncident(true);
    setActionMsg(null);
    setActionErr(null);
    try {
      const res = await createDemoIncidentFromEvent(selected.id);
      onEventUpdated(res.event);
      onDemoIncidentCreated();
      setActionMsg(res.message);
    } catch (err) {
      setActionErr(
        formatApiError(err, "Unable to create linked demonstration incident."),
      );
    } finally {
      setCreatingIncident(false);
    }
  };

  const aiAnalystHref = selected.linked_investigation_id
    ? `/app/ai-analyst?investigation=${encodeURIComponent(selected.linked_investigation_id)}`
    : selected.linked_incident_id
      ? `/app/ai-analyst?source_type=incident&incident_id=${encodeURIComponent(selected.linked_incident_id)}`
      : null;

  return (
    <div
      aria-label="Selected security monitoring event detail"
      className="flex flex-col gap-4 rounded-lg border border-border bg-background p-4"
    >
      <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs text-muted-foreground">
              {selected.reference}
            </span>
            <SeverityBadge severity={selected.severity as IncidentSeverity} />
            <Badge variant={getReviewStatusVariant(selected.review_status)}>
              {MONITORING_STATUS_LABELS[selected.review_status]}
            </Badge>
          </div>
          <h3 className="mt-1.5 text-base font-semibold text-foreground">
            {selected.title}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {MONITORING_EVENT_TYPE_LABELS[selected.event_type as MonitoringEventType]} ·{" "}
            {selected.department_name} ·{" "}
            {formatPortalDateTime(selected.event_timestamp)}
          </p>
        </div>
        {showCloseButton && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            aria-label="Close event details"
            onClick={onCloseMobile}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      <div className="space-y-3 text-sm">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Event explanation
          </p>
          <p className="mt-1 text-sm leading-relaxed text-foreground">
            {selected.explanation}
          </p>
        </div>

        <div className="rounded-md border border-border bg-surface p-3">
          <p className="text-xs font-medium text-muted-foreground">
            Statistical / rule basis (non-ML)
          </p>
          <p className="mt-1 text-xs leading-relaxed text-foreground">
            {selected.statistical_basis}
          </p>
          {selected.observed_value !== null &&
            selected.baseline_value !== null && (
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span>Observed: {selected.observed_value}</span>
                <span>Expected: {selected.baseline_value}</span>
                {selected.z_score !== null && (
                  <span>
                    Deviation:{" "}
                    {selected.z_score >= 0
                      ? `+${selected.z_score}`
                      : selected.z_score}{" "}
                    sigma
                  </span>
                )}
              </div>
            )}
        </div>

        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Supporting synthetic evidence
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {selected.evidence.map((line) => (
              <li
                key={line}
                className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
              >
                {line.includes("http") ? (
                  <SafeUrlDisplay url={line} />
                ) : (
                  line
                )}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Recommended administrator action
          </p>
          <p className="mt-1 text-xs leading-relaxed text-foreground">
            {selected.recommended_action}
          </p>
        </div>
      </div>

      {/* Review & Dismiss workflow */}
      <form
        onSubmit={handleMarkReviewed}
        className="space-y-3 border-t border-border pt-3"
      >
        <div className="space-y-1">
          <Label htmlFor="m7-review-note" className="text-xs">
            Review note
          </Label>
          <textarea
            id="m7-review-note"
            rows={2}
            maxLength={1000}
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder="Document investigation findings or verification note..."
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {showDismissForm && (
          <div className="space-y-1.5 rounded-md border border-border bg-surface p-3">
            <Label htmlFor="m7-dismiss-reason" className="text-xs">
              Dismissal reason (required, min 5 characters)
            </Label>
            <Input
              id="m7-dismiss-reason"
              value={dismissReason}
              onChange={(e) => setDismissReason(e.target.value)}
              placeholder="e.g., Confirmed planned maintenance simulation"
            />
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={submitting}
                onClick={handleDismiss}
              >
                {submitting ? "Dismissing..." : "Confirm dismiss"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowDismissForm(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {actionErr && (
          <p role="alert" className="text-xs text-danger">
            {actionErr}
          </p>
        )}
        {actionMsg && (
          <p
            role="status"
            className="flex items-center gap-1.5 text-xs text-success"
          >
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            {actionMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting
              ? "Saving..."
              : selected.review_status === "reviewed"
                ? "Update review note"
                : "Mark as reviewed"}
          </Button>

          {selected.review_status !== "dismissed" && !showDismissForm && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={submitting || Boolean(selected.linked_incident_id)}
              onClick={() => setShowDismissForm(true)}
            >
              Dismiss event
            </Button>
          )}
        </div>
      </form>

      {/* M2 / M4 / M5 Escalation & Linking */}
      <div className="space-y-2.5 border-t border-border pt-3">
        <p className="text-xs font-semibold text-foreground">
          Demonstration incident &amp; investigation links
        </p>

        {selected.linked_incident_id ? (
          <div className="space-y-2 rounded-md border border-primary/25 bg-primary-tint/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-primary-dark">
                Linked incident: {selected.linked_incident_reference}
              </span>
              {selected.linked_investigation_reference && (
                <Badge variant="violet">
                  Investigation: {selected.linked_investigation_reference}
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/app/incidents/${selected.linked_incident_id}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                View incident
              </Link>
              {aiAnalystHref && (
                <Link
                  href={aiAnalystHref}
                  className={buttonVariants({ variant: "default", size: "sm" })}
                >
                  <Bot className="size-3.5" aria-hidden="true" />
                  {selected.linked_investigation_id
                    ? "Open investigation brief"
                    : "Open AI Security Analyst"}
                </Link>
              )}
              <Link
                href="/app/threat-graph"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Network className="size-3.5" aria-hidden="true" />
                Threat graph
              </Link>
            </div>
          </div>
        ) : canCreateDemoIncident ? (
          <div className="space-y-2">
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={creatingIncident || selected.review_status !== "reviewed"}
              onClick={handleCreateDemoIncident}
            >
              {creatingIncident
                ? "Creating demonstration incident..."
                : "Create demonstration incident"}
            </Button>
            {selected.review_status !== "reviewed" && (
              <p className="text-xs text-muted-foreground">
                Mark this simulated event as reviewed first before escalating it into an isolated demonstration incident.
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-md border border-border bg-surface p-2.5 text-xs text-muted-foreground">
            <p>{demoRestrictionNotice}</p>
            <Link
              href="/demo"
              className="mt-1 inline-block font-medium text-primary underline underline-offset-4"
            >
              Try incident escalation in Interactive Demo
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export function EventTimelinePanel({
  events,
  totalMatching,
  limit,
  offset,
  availableDepartments,
  canCreateDemoIncident,
  demoRestrictionNotice,
  search,
  dateFrom,
  dateTo,
  department,
  eventType,
  severity,
  reviewStatus,
  onSearchChange,
  onDateFromChange,
  onDateToChange,
  onDepartmentChange,
  onEventTypeChange,
  onSeverityChange,
  onReviewStatusChange,
  onResetFilters,
  onPageChange,
  onEventUpdated,
  onDemoIncidentCreated,
}: EventTimelinePanelProps) {
  const [selectedEventId, setSelectedEventId] = useState<string>(
    events[0]?.id ?? "",
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const selected =
    events.find((e) => e.id === selectedEventId) ?? events[0] ?? null;

  const deptOptions: SelectOption[] = [
    { value: "all", label: "All departments" },
    ...availableDepartments.map((d) => ({ value: d, label: d })),
  ];

  const renderDetailCard = () => {
    if (!selected) {
      return (
        <div className="flex h-full min-h-64 items-center justify-center rounded-lg border border-border bg-background p-6 text-center text-sm text-muted-foreground">
          Select a simulated event from the timeline to inspect evidence and actions.
        </div>
      );
    }
    return (
      <EventDetailCard
        key={selected.id}
        selected={selected}
        canCreateDemoIncident={canCreateDemoIncident}
        demoRestrictionNotice={demoRestrictionNotice}
        showCloseButton={mobileDetailOpen}
        onCloseMobile={() => setMobileDetailOpen(false)}
        onEventUpdated={onEventUpdated}
        onDemoIncidentCreated={onDemoIncidentCreated}
      />
    );
  };

  const totalPages = Math.max(1, Math.ceil(totalMatching / limit));
  const currentPage = Math.floor(offset / limit) + 1;

  return (
    <Card id="event-timeline" accent="coral" className="scroll-mt-20">
      <CardHeader className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-5 text-primary" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <CardTitle>Interactive security event timeline</CardTitle>
              <CardDescription>
                Chronological simulated campus telemetry ({totalMatching} matching event{totalMatching === 1 ? "" : "s"}). Never affects real institutional reports outside Demo workspaces.
              </CardDescription>
            </div>
          </div>
          <Badge variant="default">Simulated Campus Telemetry</Badge>
        </div>

        {/* Filters */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <Label htmlFor="m7-search" className="text-xs">
              Search reference or indicator
            </Label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
              <Input
                id="m7-search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="MON-..., domain, keyword"
                className="pl-8"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="m7-dept-filter" className="text-xs">
              Department
            </Label>
            <div className="mt-1">
              <ControlledSelect
                id="m7-dept-filter"
                value={department}
                onChange={onDepartmentChange}
                options={deptOptions}
                placeholder="All departments"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="m7-type-filter" className="text-xs">
              Event category
            </Label>
            <div className="mt-1">
              <ControlledSelect
                id="m7-type-filter"
                value={eventType}
                onChange={onEventTypeChange}
                options={EVENT_TYPE_OPTIONS}
                placeholder="All categories"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <Label htmlFor="m7-sev-filter" className="text-xs">
              Severity
            </Label>
            <div className="mt-1">
              <ControlledSelect
                id="m7-sev-filter"
                value={severity}
                onChange={onSeverityChange}
                options={SEVERITY_OPTIONS}
                placeholder="All severities"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="m7-status-filter" className="text-xs">
              Review status
            </Label>
            <div className="mt-1">
              <ControlledSelect
                id="m7-status-filter"
                value={reviewStatus}
                onChange={onReviewStatusChange}
                options={STATUS_OPTIONS}
                placeholder="All review statuses"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="m7-date-from" className="text-xs">
              Event date from
            </Label>
            <Input
              id="m7-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => onDateFromChange(e.target.value)}
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="m7-date-to" className="text-xs">
              Event date to
            </Label>
            <Input
              id="m7-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => onDateToChange(e.target.value)}
              className="mt-1"
            />
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onResetFilters}
              className="h-9 w-full"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Clear filters
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Event list */}
          <div className="space-y-3 lg:col-span-6">
            {events.length === 0 ? (
              <div className="rounded-lg border border-border bg-background p-6 text-center text-sm text-muted-foreground">
                No simulated security events match these filter criteria.
              </div>
            ) : (
              <ul className="space-y-2.5" role="list">
                {events.map((ev) => {
                  const active = selected?.id === ev.id;
                  return (
                    <li key={ev.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEventId(ev.id);
                          setMobileDetailOpen(true);
                        }}
                        className={cn(
                          "w-full rounded-lg border p-3.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary bg-primary-tint/70 shadow-sm"
                            : "border-border bg-surface hover:bg-background",
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-mono text-xs text-muted-foreground">
                            {ev.reference}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <SeverityBadge severity={ev.severity} />
                            <Badge variant={getReviewStatusVariant(ev.review_status)}>
                              {MONITORING_STATUS_LABELS[ev.review_status]}
                            </Badge>
                            {ev.linked_incident_reference && (
                              <Badge variant="default">
                                {ev.linked_incident_reference}
                              </Badge>
                            )}
                          </div>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-foreground">
                          {ev.title}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {MONITORING_EVENT_TYPE_LABELS[ev.event_type]} ·{" "}
                          {ev.department_name} ·{" "}
                          {formatPortalDateTime(ev.event_timestamp)}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Pagination */}
            {totalMatching > limit && (
              <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                <span>
                  Page {currentPage} of {totalPages} ({totalMatching} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={offset === 0}
                    onClick={() => onPageChange(Math.max(0, offset - limit))}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={offset + limit >= totalMatching}
                    onClick={() => onPageChange(offset + limit)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Desktop details panel */}
          <div className="hidden lg:col-span-6 lg:block">
            {renderDetailCard()}
          </div>
        </div>

        {/* Mobile detail modal/sheet */}
        {mobileDetailOpen && selected && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Simulated event details"
            className="fixed inset-0 z-50 overflow-y-auto bg-foreground/25 p-4 lg:hidden"
          >
            <div className="mx-auto max-w-lg rounded-lg bg-surface p-1 shadow-lg">
              {renderDetailCard()}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
