"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { cn } from "cn";

import { AttachmentGallery } from "@/components/app/attachment-gallery";
import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { PageHeader } from "@/components/app/page-header";
import {
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import { SafeUrlDisplay } from "@/components/app/safe-url-display";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import {
  addReporterNote,
  getReporterIncidentDetail,
  type ReporterIncidentDetail,
} from "@/lib/api/incidents";
import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUS_ORDER,
  RESOLUTION_OUTCOME_LABELS,
} from "@/lib/api/types";

function ReporterIncidentDetailContent() {
  const params = useParams<{ id: string }>();
  const incidentId = params.id;

  const [incident, setIncident] = useState<ReporterIncidentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [noteBody, setNoteBody] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [submittingNote, setSubmittingNote] = useState(false);

  const reloadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getReporterIncidentDetail(incidentId);
      setIncident(data);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [incidentId]);

  useEffect(() => {
    let active = true;
    getReporterIncidentDetail(incidentId)
      .then((data) => {
        if (active) {
          setIncident(data);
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
  }, [incidentId]);

  const handleAddNote = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = noteBody.trim();
    if (!trimmed) {
      setNoteError("Enter a follow-up note before sending.");
      return;
    }
    setNoteError(null);
    setSubmittingNote(true);
    try {
      await addReporterNote(incidentId, trimmed);
      setNoteBody("");
      const updated = await getReporterIncidentDetail(incidentId);
      setIncident(updated);
    } catch (err) {
      setNoteError(
        err instanceof ApiError ? err.detail : "Failed to submit follow-up note.",
      );
    } finally {
      setSubmittingNote(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <TableRowsSkeleton rows={4} />
      </div>
    );
  }

  if (error || !incident) {
    return (
      <PortalErrorState
        error={error}
        backHref="/app/reports"
        backLabel="Back to My Reports"
        onRetry={() => void reloadDetail()}
      />
    );
  }

  const currentStepIdx = INCIDENT_STATUS_ORDER.indexOf(incident.status);
  const isClosed = incident.status === "closed";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Incident ${incident.reference}`}
        description={`Submitted ${formatPortalDateTime(incident.created_at)}${incident.assignee_name ? ` · Assigned analyst: ${incident.assignee_name}` : " · Awaiting analyst assignment"}`}
        actions={
          <Link
            href="/app/reports"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to my reports
          </Link>
        }
      />

      {/* Summary & Horizontal Status Stepper */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={incident.type} />
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
          </div>
        </CardHeader>

        <CardContent>
          <p className="mb-3 text-xs font-medium text-muted-foreground">
            Investigation progress
          </p>
          <ol className="flex flex-wrap items-center gap-y-3 sm:flex-nowrap">
            {INCIDENT_STATUS_ORDER.map((step, idx) => {
              const isDone = idx < currentStepIdx;
              const isCurrent = step === incident.status;
              return (
                <li
                  key={step}
                  className={cn(
                    "flex items-center",
                    idx < INCIDENT_STATUS_ORDER.length - 1 ? "flex-1" : "",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "flex size-3.5 shrink-0 items-center justify-center rounded-full border",
                        isDone
                          ? "border-primary bg-primary"
                          : isCurrent
                            ? "border-2 border-primary bg-surface ring-2 ring-primary/25"
                            : "border-border bg-surface",
                      )}
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        "whitespace-nowrap text-xs",
                        isCurrent
                          ? "font-semibold text-primary"
                          : isDone
                            ? "font-medium text-foreground"
                            : "text-muted-foreground",
                      )}
                    >
                      {INCIDENT_STATUS_LABELS[step]}
                    </span>
                  </div>
                  {idx < INCIDENT_STATUS_ORDER.length - 1 && (
                    <div
                      className="mx-3 hidden h-px flex-1 bg-border sm:block"
                      aria-hidden="true"
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {/* Left: Evidence + Notes */}
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Submitted evidence</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Description
                </p>
                <p className="whitespace-pre-wrap rounded-md border border-border bg-background p-3.5 text-sm leading-relaxed text-foreground">
                  {incident.description}
                </p>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Suspicious URL
                </p>
                <SafeUrlDisplay url={incident.suspicious_url} />
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Attachments ({incident.attachments.length})
                </p>
                <AttachmentGallery
                  incidentId={incident.id}
                  attachments={incident.attachments}
                />
              </div>
            </CardContent>
          </Card>

          {/* Reporter-Visible Notes & Follow-Up */}
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Updates and follow-up notes</CardTitle>
              <CardDescription>
                Messages shared between you and the campus security team.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {incident.notes.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  No updates or follow-up notes yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {incident.notes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-md border border-border bg-background p-3.5"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground">
                          {note.author_name}
                        </span>
                        <span className="text-muted-foreground">
                          {formatPortalDateTime(note.created_at)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm text-foreground">
                        {note.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {isClosed ? (
                <div className="rounded-md border border-border bg-background p-3 text-xs text-muted-foreground">
                  This incident is closed; follow-up notes are disabled. Submit a
                  new incident if the issue recurs.
                </div>
              ) : (
                <form
                  onSubmit={handleAddNote}
                  className="flex flex-col gap-2.5 border-t border-border pt-4"
                >
                  {noteError && (
                    <div
                      role="alert"
                      className="rounded-md border border-danger/30 bg-danger-subtle p-2.5 text-xs text-danger"
                    >
                      {noteError}
                    </div>
                  )}
                  <textarea
                    rows={3}
                    placeholder="Add extra context or reply to the security analyst (plain text, max 5000 chars)..."
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35 focus-visible:outline-none"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      disabled={submittingNote || !noteBody.trim()}
                    >
                      {submittingNote ? "Sending..." : "Send follow-up note"}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Resolution + Public Status Timeline */}
        <div className="flex flex-col gap-6">
          {incident.resolution_summary && (
            <Card>
              <CardHeader className="border-b border-border">
                <CardTitle>Resolution outcome</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {incident.resolution_outcome && (
                  <Badge variant="success">
                    {RESOLUTION_OUTCOME_LABELS[incident.resolution_outcome]}
                  </Badge>
                )}
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                  {incident.resolution_summary}
                </p>
                {incident.resolved_at && (
                  <p className="text-xs text-muted-foreground">
                    Resolved: {formatPortalDateTime(incident.resolved_at)}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Status timeline</CardTitle>
              <CardDescription>
                Status transitions and resolution updates
              </CardDescription>
            </CardHeader>
            <CardContent>
              {incident.timeline.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Awaiting initial triage review.
                </p>
              ) : (
                <ol className="flex flex-col gap-2.5">
                  {incident.timeline.map((evt) => (
                    <li
                      key={evt.id}
                      className="rounded-md border border-border bg-background p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium capitalize text-foreground">
                          {evt.event_type.replace("_", " ")}
                        </span>
                        <span className="text-muted-foreground">
                          {formatPortalDateTime(evt.created_at)}
                        </span>
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        {evt.from_value
                          ? `${evt.from_value} -> ${evt.to_value}`
                          : evt.to_value}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function ReadOnlyReportDetailPage() {
  return (
    <RoleGuard allowedRoles={["student", "faculty"]}>
      <ReporterIncidentDetailContent />
    </RoleGuard>
  );
}
