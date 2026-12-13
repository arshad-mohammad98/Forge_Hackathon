"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Clock,
  Eye,
  Lock,
  MessageSquarePlus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { cn } from "cn";

import { AttachmentGallery } from "@/components/app/attachment-gallery";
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
import { ApiError } from "@/lib/api";
import {
  addAdminIncidentNote,
  type AdminIncidentDetail,
  assignAdminIncident,
  getAdminIncidentDetail,
  listActiveInstitutionAdmins,
  overrideIncidentSeverity,
  transitionIncidentStatus,
} from "@/lib/api/admin-incidents";
import {
  ALLOWED_INCIDENT_TRANSITIONS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUS_ORDER,
  type IncidentSeverity,
  type IncidentStatus,
  type NoteVisibility,
  RESOLUTION_OUTCOME_LABELS,
  type ResolutionOutcome,
} from "@/lib/api/types";
import type { AuthUser } from "@/lib/auth";

const SEVERITY_OPTIONS: SelectOption[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
];

const OUTCOME_OPTIONS: SelectOption[] = [
  { value: "confirmed_threat", label: RESOLUTION_OUTCOME_LABELS.confirmed_threat },
  {
    value: "resolved_with_action",
    label: RESOLUTION_OUTCOME_LABELS.resolved_with_action,
  },
  { value: "false_alarm", label: RESOLUTION_OUTCOME_LABELS.false_alarm },
  { value: "duplicate", label: RESOLUTION_OUTCOME_LABELS.duplicate },
  { value: "other", label: RESOLUTION_OUTCOME_LABELS.other },
];

const TRANSITION_BUTTON_LABELS: Partial<
  Record<IncidentStatus, string>
> = {
  under_review: "Move to Under Review",
  investigating: "Move to Investigating",
  resolved: "Resolve Incident",
  closed: "Close Incident",
};

function getEventDescription(ev: {
  event_type: string;
  from_value: string | null;
  to_value: string | null;
}): string {
  switch (ev.event_type) {
    case "created":
      return `Incident reported (${ev.to_value ?? "new"})`;
    case "assigned":
      return ev.to_value
        ? `Assigned to admin (${ev.to_value})`
        : "Incident unassigned";
    case "severity_changed":
      return `Severity changed from ${ev.from_value ?? "—"} to ${ev.to_value ?? "—"}`;
    case "status_changed":
      return `Status moved from ${ev.from_value ?? "—"} to ${ev.to_value ?? "—"}`;
    case "note_added":
      return `Investigation note added (${ev.to_value ?? "note"})`;
    case "resolved":
      return `Incident resolved (${ev.to_value ?? "resolved"})`;
    case "reopened":
      return `Incident reopened (${ev.from_value ?? "resolved"} -> ${ev.to_value ?? "investigating"})`;
    default:
      return ev.event_type;
  }
}

function AdminIncidentDetailContent() {
  const params = useParams<{ id: string }>();
  const incidentId = params?.id ?? "";

  const [incident, setIncident] = useState<AdminIncidentDetail | null>(null);
  const [admins, setAdmins] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Assignment form state
  const [selectedAssignee, setSelectedAssignee] = useState("unassigned");
  const [assigning, setAssigning] = useState(false);
  const [assignMessage, setAssignMessage] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Severity override form state
  const [selectedSeverity, setSelectedSeverity] =
    useState<IncidentSeverity>("medium");
  const [severityReason, setSeverityReason] = useState("");
  const [updatingSeverity, setUpdatingSeverity] = useState(false);
  const [severityMessage, setSeverityMessage] = useState<string | null>(null);
  const [severityError, setSeverityError] = useState<string | null>(null);

  // Status transition & resolution state
  const [transitioning, setTransitioning] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [resolutionOutcome, setResolutionOutcome] =
    useState<ResolutionOutcome>("resolved_with_action");
  const [resolutionSummary, setResolutionSummary] = useState("");

  // Investigation note composer state
  const [noteBody, setNoteBody] = useState("");
  const [noteVisibility, setNoteVisibility] =
    useState<NoteVisibility>("internal");
  const [submittingNote, setSubmittingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteMessage, setNoteMessage] = useState<string | null>(null);

  const syncFormFieldsFromDetail = useCallback((detail: AdminIncidentDetail) => {
    setSelectedAssignee(detail.assignee_id ?? "unassigned");
    setSelectedSeverity(detail.severity);
    if (detail.resolution_outcome) {
      setResolutionOutcome(detail.resolution_outcome);
    }
    if (detail.resolution_summary) {
      setResolutionSummary(detail.resolution_summary);
    }
  }, []);

  const loadDetail = useCallback(async () => {
    if (!incidentId) return;
    setRefreshing(true);
    try {
      const detail = await getAdminIncidentDetail(incidentId);
      setIncident(detail);
      syncFormFieldsFromDetail(detail);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [incidentId, syncFormFieldsFromDetail]);

  useEffect(() => {
    if (!incidentId) return;
    let active = true;

    Promise.all([
      getAdminIncidentDetail(incidentId),
      listActiveInstitutionAdmins().catch(() => [] as AuthUser[]),
    ])
      .then(([detail, adminList]) => {
        if (!active) return;
        setIncident(detail);
        setAdmins(adminList);
        syncFormFieldsFromDetail(detail);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [incidentId, syncFormFieldsFromDetail]);

  const handleAssignSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!incident) return;
    setAssignError(null);
    setAssignMessage(null);
    setAssigning(true);
    try {
      const updated = await assignAdminIncident(
        incident.id,
        selectedAssignee === "unassigned" ? null : selectedAssignee,
      );
      setIncident(updated);
      syncFormFieldsFromDetail(updated);
      setAssignMessage(
        updated.assignee_name
          ? `Assigned to ${updated.assignee_name}.`
          : "Incident unassigned.",
      );
      window.dispatchEvent(new Event("cybershield:notifications-updated"));
    } catch (err) {
      setAssignError(
        err instanceof ApiError
          ? err.message
          : "Unable to update assignment.",
      );
    } finally {
      setAssigning(false);
    }
  };

  const handleSeveritySubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!incident) return;
    setSeverityError(null);
    setSeverityMessage(null);

    if (severityReason.trim().length < 3) {
      setSeverityError("Provide a reason (at least 3 characters) to override severity.");
      return;
    }

    setUpdatingSeverity(true);
    try {
      const updated = await overrideIncidentSeverity(
        incident.id,
        selectedSeverity,
        severityReason,
      );
      setIncident(updated);
      syncFormFieldsFromDetail(updated);
      setSeverityReason("");
      setSeverityMessage(`Severity updated to ${updated.severity}.`);
    } catch (err) {
      setSeverityError(
        err instanceof ApiError ? err.message : "Failed to override severity.",
      );
    } finally {
      setUpdatingSeverity(false);
    }
  };

  const handleTransition = async (targetStatus: IncidentStatus) => {
    if (!incident) return;
    setStatusError(null);
    setStatusMessage(null);

    if (targetStatus === "resolved") {
      if (resolutionSummary.trim().length < 5) {
        setStatusError(
          "Please enter a resolution summary (at least 5 characters) before resolving.",
        );
        return;
      }
    }

    setTransitioning(true);
    try {
      const updated = await transitionIncidentStatus(incident.id, {
        status: targetStatus,
        ...(targetStatus === "resolved"
          ? {
              resolution_summary: resolutionSummary.trim(),
              resolution_outcome: resolutionOutcome,
            }
          : {}),
      });
      setIncident(updated);
      syncFormFieldsFromDetail(updated);
      setStatusMessage(
        `Status updated to ${INCIDENT_STATUS_LABELS[updated.status]}.`,
      );
      window.dispatchEvent(new Event("cybershield:notifications-updated"));
    } catch (err) {
      setStatusError(
        err instanceof ApiError
          ? err.message
          : "Unable to transition incident status.",
      );
    } finally {
      setTransitioning(false);
    }
  };

  const handleNoteSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!incident) return;
    setNoteError(null);
    setNoteMessage(null);

    const trimmed = noteBody.trim();
    if (!trimmed) {
      setNoteError("Please enter note text before posting.");
      return;
    }

    setSubmittingNote(true);
    try {
      await addAdminIncidentNote(incident.id, trimmed, noteVisibility);
      setNoteBody("");
      setNoteMessage(
        noteVisibility === "internal"
          ? "Internal analyst note recorded."
          : "Reporter-visible note sent.",
      );
      await loadDetail();
      window.dispatchEvent(new Event("cybershield:notifications-updated"));
    } catch (err) {
      setNoteError(
        err instanceof ApiError ? err.message : "Unable to add note.",
      );
    } finally {
      setSubmittingNote(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <TableRowsSkeleton rows={8} />
      </div>
    );
  }

  if (error || !incident) {
    return (
      <PortalErrorState
        error={error ?? new ApiError(404, "Incident not found.")}
        backHref="/app/incidents"
        backLabel="Back to Incident Queue"
        onRetry={() => void loadDetail()}
      />
    );
  }

  const allowedNext = ALLOWED_INCIDENT_TRANSITIONS[incident.status] ?? [];
  const nonResolutionTransitions = allowedNext.filter((s) => s !== "resolved");
  const canResolveNow = allowedNext.includes("resolved");
  const currentStepIndex = INCIDENT_STATUS_ORDER.indexOf(incident.status);

  const assigneeOptions: SelectOption[] = [
    { value: "unassigned", label: "Unassigned" },
    ...admins.map((admin) => ({
      value: admin.id,
      label: `${admin.full_name} (${admin.email})`,
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Top Navigation & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/app/incidents"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <ArrowLeft className="size-3.5" />
          Back to Incident Queue
        </Link>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadDetail()}
          disabled={refreshing}
        >
          <RefreshCw
            className={cn("size-3.5", refreshing && "animate-spin")}
          />
          Refresh Detail
        </Button>
      </div>

      {/* Incident Header Card */}
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-lg font-semibold text-primary">
                {incident.reference}
              </span>
              <TypeBadge type={incident.type} />
              <SeverityBadge severity={incident.severity} />
              <StatusBadge status={incident.status} />
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              Reported {formatPortalDateTime(incident.created_at)}
            </span>
          </div>

          <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
            <div>
              <span className="text-foreground/70">Reporter:</span>{" "}
              <span className="font-medium text-foreground">
                {incident.reporter_name}
              </span>{" "}
              <span className="font-mono">({incident.reporter_email})</span>
            </div>
            <div>
              <span className="text-foreground/70">Role / Dept:</span>{" "}
              <span className="capitalize text-foreground">
                {incident.reporter_role}
              </span>{" "}
              ·{" "}
              <span className="text-foreground">
                {incident.department_name ?? "No department"}
              </span>
            </div>
            <div>
              <span className="text-foreground/70">Current Assignee:</span>{" "}
              <span className="font-medium text-foreground">
                {incident.assignee_name ?? "Unassigned"}
              </span>
            </div>
          </div>
        </CardHeader>

        {/* Status Stepper + Transition Buttons */}
        <CardContent className="flex flex-col gap-4 pt-5">
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Incident Lifecycle Workflow
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {INCIDENT_STATUS_ORDER.map((step, idx) => {
                const isCurrent = step === incident.status;
                const isCompleted = idx < currentStepIndex;
                return (
                  <div
                    key={step}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs transition-colors",
                      isCurrent
                        ? "border-primary bg-primary/15 font-semibold text-primary"
                        : isCompleted
                          ? "border-success/40 bg-success/10 text-success"
                          : "border-border/70 bg-muted/20 text-muted-foreground",
                    )}
                  >
                    <span className="block font-mono text-[10px] opacity-75">
                      Step {idx + 1}
                    </span>
                    {INCIDENT_STATUS_LABELS[step]}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/75 bg-muted/20 px-4 py-3">
            <div className="text-xs text-muted-foreground">
              {allowedNext.length === 0 ? (
                <span>
                  This incident is closed and locked against further status transitions.
                </span>
              ) : (
                <span>
                  Available workflow actions from{" "}
                  <strong className="text-foreground">
                    {INCIDENT_STATUS_LABELS[incident.status]}
                  </strong>
                  :
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {nonResolutionTransitions.map((nextStatus) => (
                <Button
                  key={nextStatus}
                  type="button"
                  size="sm"
                  variant={nextStatus === "investigating" && incident.status === "resolved" ? "outline" : "default"}
                  disabled={transitioning}
                  onClick={() => void handleTransition(nextStatus)}
                >
                  {incident.status === "resolved" && nextStatus === "investigating"
                    ? "Reopen Investigation"
                    : TRANSITION_BUTTON_LABELS[nextStatus] ??
                      `Move to ${INCIDENT_STATUS_LABELS[nextStatus]}`}
                </Button>
              ))}
              {canResolveNow && (
                <Badge
                  variant="outline"
                  className="border-success/40 bg-success/10 text-xs text-success"
                >
                  Use Resolution Panel below to resolve
                </Badge>
              )}
            </div>
          </div>

          {statusError && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/45 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{statusError}</span>
            </div>
          )}

          {statusMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-3.5 py-2 text-xs text-success">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Workspace Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Evidence, Resolution, Notes, Timeline */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {/* Evidence & Attachments */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <CardTitle className="text-base">
                Submitted Evidence &amp; Attachments
              </CardTitle>
              <CardDescription>
                Untrusted reporter input rendered strictly as plain text with safe URL copy and authenticated previews.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-4">
              <div>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Incident Description
                </p>
                <div className="whitespace-pre-wrap break-words rounded-lg border border-border/75 bg-muted/25 p-3.5 text-sm leading-relaxed text-foreground">
                  {incident.description}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Suspicious URL
                </p>
                <SafeUrlDisplay url={incident.suspicious_url} />
              </div>

              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Screenshots ({incident.attachments.length})
                </p>
                <AttachmentGallery
                  incidentId={incident.id}
                  attachments={incident.attachments}
                />
              </div>
            </CardContent>
          </Card>

          {/* Resolution Panel */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-success" />
                  <CardTitle className="text-base">Resolution Panel</CardTitle>
                </div>
                {incident.resolved_at && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Resolved {formatPortalDateTime(incident.resolved_at)}
                  </span>
                )}
              </div>
              <CardDescription>
                Resolving requires a classification outcome and investigation summary visible to the reporter.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {incident.status === "resolved" || incident.status === "closed" ? (
                <div className="flex flex-col gap-3 rounded-lg border border-success/35 bg-success/5 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Outcome:
                    </span>
                    <Badge
                      variant="outline"
                      className="border-success/40 bg-success/15 text-success"
                    >
                      {incident.resolution_outcome
                        ? RESOLUTION_OUTCOME_LABELS[incident.resolution_outcome]
                        : "Recorded"}
                    </Badge>
                  </div>
                  <div className="whitespace-pre-wrap break-words text-sm text-foreground">
                    {incident.resolution_summary ?? "No summary recorded."}
                  </div>
                </div>
              ) : canResolveNow ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleTransition("resolved");
                  }}
                  className="flex flex-col gap-4"
                >
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="resolution-outcome">Resolution Outcome</Label>
                    <ControlledSelect
                      id="resolution-outcome"
                      placeholder="Select outcome"
                      value={resolutionOutcome}
                      options={OUTCOME_OPTIONS}
                      onChange={(val) =>
                        setResolutionOutcome(
                          (val as ResolutionOutcome) || "resolved_with_action",
                        )
                      }
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="resolution-summary">
                      Resolution Summary (Reporter Visible)
                    </Label>
                    <textarea
                      id="resolution-summary"
                      rows={4}
                      maxLength={5000}
                      placeholder="Summarize findings, remediation taken, and guidance for the reporter..."
                      value={resolutionSummary}
                      onChange={(e) => setResolutionSummary(e.target.value)}
                      className="w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
                    />
                  </div>

                  <Button type="submit" disabled={transitioning}>
                    {transitioning ? "Resolving..." : "Resolve Incident"}
                  </Button>
                </form>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Advance the incident status to{" "}
                  <strong className="text-foreground">Investigating</strong> to
                  record a resolution outcome and summary.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Investigation Notes Thread */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <div className="flex items-center gap-2">
                <MessageSquarePlus className="size-4 text-primary" />
                <CardTitle className="text-base">
                  Investigation Notes ({incident.notes.length})
                </CardTitle>
              </div>
              <CardDescription>
                Toggle note visibility carefully. Internal notes are amber-highlighted and never exposed to reporters.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-4">
              {incident.notes.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border/75 py-6 text-center text-xs text-muted-foreground">
                  No investigation notes recorded yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {incident.notes.map((note) => {
                    const isInternal = note.visibility === "internal";
                    return (
                      <div
                        key={note.id}
                        className={cn(
                          "rounded-lg border p-3.5 text-sm",
                          isInternal
                            ? "border-warning/45 bg-warning/10"
                            : "border-primary/35 bg-primary/5",
                        )}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {isInternal ? (
                              <Badge
                                variant="outline"
                                className="border-warning/50 bg-warning/15 text-[11px] text-warning"
                              >
                                <Lock className="mr-1 size-3" />
                                Internal Only
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-primary/45 bg-primary/15 text-[11px] text-primary"
                              >
                                <Eye className="mr-1 size-3" />
                                Reporter Visible
                              </Badge>
                            )}
                            <span className="text-xs font-medium text-foreground">
                              {note.author_name}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              ({note.author_email})
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {formatPortalDateTime(note.created_at)}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                          {note.body}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Add Note Form */}
              <form
                onSubmit={handleNoteSubmit}
                className="flex flex-col gap-3 border-t border-border/70 pt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="admin-note-body">Add Investigation Note</Label>
                  <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/30 p-1">
                    <button
                      type="button"
                      onClick={() => setNoteVisibility("internal")}
                      className={cn(
                        "flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        noteVisibility === "internal"
                          ? "bg-warning/20 text-warning"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Lock className="size-3" />
                      Internal Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteVisibility("reporter_visible")}
                      className={cn(
                        "flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        noteVisibility === "reporter_visible"
                          ? "bg-primary/20 text-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Eye className="size-3" />
                      Visible to Reporter
                    </button>
                  </div>
                </div>

                <textarea
                  id="admin-note-body"
                  rows={3}
                  maxLength={5000}
                  placeholder={
                    noteVisibility === "internal"
                      ? "Write an internal SOC note (hidden from student/faculty reporter)..."
                      : "Write an update that will be shown to the reporter..."
                  }
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  className="w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
                />

                {noteError && (
                  <p className="text-xs text-danger">{noteError}</p>
                )}
                {noteMessage && (
                  <p className="text-xs text-success">{noteMessage}</p>
                )}

                <div className="flex justify-end">
                  <Button type="submit" disabled={submittingNote}>
                    {submittingNote
                      ? "Saving Note..."
                      : noteVisibility === "internal"
                        ? "Post Internal Note"
                        : "Send Reporter-Visible Note"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Event Timeline */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <div className="flex items-center gap-2">
                <Clock className="size-4 text-primary" />
                <CardTitle className="text-base">
                  Incident Event Timeline ({incident.events.length})
                </CardTitle>
              </div>
              <CardDescription>
                Chronological lifecycle changes recorded for this incident
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {incident.events.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No timeline events recorded.
                </p>
              ) : (
                <ol className="flex flex-col gap-3 border-l border-border/80 pl-4">
                  {incident.events.map((ev) => (
                    <li key={ev.id} className="relative text-xs">
                      <span className="absolute -left-[21px] top-1 size-2.5 rounded-full border border-primary bg-background" />
                      <p className="font-medium text-foreground">
                        {getEventDescription(ev)}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        {ev.actor_name ? `by ${ev.actor_name} · ` : ""}
                        <span className="font-mono">
                          {formatPortalDateTime(ev.created_at)}
                        </span>
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Sidebar: Assignment, Severity Override, AI Placeholder */}
        <div className="flex flex-col gap-6 lg:col-span-4">
          {/* Assignee Selector */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <div className="flex items-center gap-2">
                <UserCheck className="size-4 text-primary" />
                <CardTitle className="text-base">Assignment</CardTitle>
              </div>
              <CardDescription>
                Assign to an active administrator in your institution.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              <form onSubmit={handleAssignSubmit} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="incident-assignee">Assigned Admin</Label>
                  <ControlledSelect
                    id="incident-assignee"
                    placeholder="Select assignee"
                    value={selectedAssignee}
                    options={assigneeOptions}
                    onChange={(val) => setSelectedAssignee(val || "unassigned")}
                  />
                </div>

                {assignError && (
                  <p className="text-xs text-danger">{assignError}</p>
                )}
                {assignMessage && (
                  <p className="text-xs text-success">{assignMessage}</p>
                )}

                <Button
                  type="submit"
                  variant="secondary"
                  disabled={
                    assigning ||
                    selectedAssignee === (incident.assignee_id ?? "unassigned")
                  }
                >
                  {assigning ? "Saving..." : "Update Assignment"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Severity Override */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <CardTitle className="text-base">Severity Override</CardTitle>
              <CardDescription>
                Adjust initial rule-based severity with an auditable justification.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              <form
                onSubmit={handleSeveritySubmit}
                className="flex flex-col gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="override-severity">Severity Level</Label>
                  <ControlledSelect
                    id="override-severity"
                    placeholder="Select severity"
                    value={selectedSeverity}
                    options={SEVERITY_OPTIONS}
                    onChange={(val) =>
                      setSelectedSeverity(
                        (val as IncidentSeverity) || incident.severity,
                      )
                    }
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="severity-reason">Override Reason</Label>
                  <Input
                    id="severity-reason"
                    maxLength={1000}
                    placeholder="Explain why severity is being updated..."
                    value={severityReason}
                    onChange={(e) => setSeverityReason(e.target.value)}
                  />
                </div>

                {severityError && (
                  <p className="text-xs text-danger">{severityError}</p>
                )}
                {severityMessage && (
                  <p className="text-xs text-success">{severityMessage}</p>
                )}

                <Button
                  type="submit"
                  variant="outline"
                  disabled={
                    updatingSeverity || selectedSeverity === incident.severity
                  }
                >
                  {updatingSeverity ? "Updating..." : "Override Severity"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Labeled AI Analysis Placeholder */}
          <Card className="border-primary/30 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bot className="size-4 text-primary" />
                  <CardTitle className="text-base">AI Analysis</CardTitle>
                </div>
                <Badge
                  variant="outline"
                  className="border-primary/40 bg-primary/10 font-mono text-[11px] text-primary"
                >
                  Phase P3
                </Badge>
              </div>
              <CardDescription>
                AI analysis arrives in P3
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5 pt-4 text-xs text-muted-foreground">
              <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-3 leading-relaxed">
                AI analysis arrives in P3. Automated ML threat classification, LLM investigation summaries, and related-incident graph links are intentionally withheld in P2 rather than displaying synthetic scores on real records.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function AdminIncidentDetailPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminIncidentDetailContent />
    </RoleGuard>
  );
}
