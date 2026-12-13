"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Lock,
  MessageSquarePlus,
  ShieldCheck,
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
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/app/reports"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "gap-1.5",
          )}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to My Reports
        </Link>
        <Badge
          variant="outline"
          className="border-primary/35 bg-primary/10 font-mono text-xs text-primary"
        >
          {incident.reference}
        </Badge>
      </div>

      {/* Header + Status Stepper */}
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <TypeBadge type={incident.type} />
                <SeverityBadge severity={incident.severity} />
                <StatusBadge status={incident.status} />
              </div>
              <CardTitle className="mt-2 text-xl">
                Incident {incident.reference}
              </CardTitle>
              <CardDescription className="mt-1">
                Submitted {formatPortalDateTime(incident.created_at)}
                {incident.assignee_name
                  ? ` · Assigned analyst: ${incident.assignee_name}`
                  : " · Awaiting analyst assignment"}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Investigation Progress
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {INCIDENT_STATUS_ORDER.map((step, idx) => {
              const reached = idx <= currentStepIdx;
              const isCurrent = step === incident.status;
              return (
                <div
                  key={step}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-center font-mono text-xs transition-colors",
                    isCurrent
                      ? "border-primary bg-primary/15 font-semibold text-primary"
                      : reached
                        ? "border-success/40 bg-success/10 text-success"
                        : "border-border/70 bg-muted/20 text-muted-foreground",
                  )}
                >
                  {INCIDENT_STATUS_LABELS[step]}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Evidence + Notes */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/60">
              <CardTitle className="text-base">Submitted Evidence</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-5">
              <div>
                <p className="mb-1.5 font-mono text-[11px] uppercase text-muted-foreground">
                  Description
                </p>
                <p className="whitespace-pre-wrap rounded-lg border border-border/75 bg-muted/25 p-3.5 text-sm leading-relaxed text-foreground">
                  {incident.description}
                </p>
              </div>

              <div>
                <p className="mb-1.5 font-mono text-[11px] uppercase text-muted-foreground">
                  Suspicious URL
                </p>
                <SafeUrlDisplay url={incident.suspicious_url} />
              </div>

              <div>
                <p className="mb-2 font-mono text-[11px] uppercase text-muted-foreground">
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
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/60">
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquarePlus className="size-4 text-primary" />
                Updates &amp; Follow-up Notes
              </CardTitle>
              <CardDescription>
                Messages shared between you and the campus security team.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-5">
              {incident.notes.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-4 text-center text-xs text-muted-foreground">
                  No updates or follow-up notes yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {incident.notes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-lg border border-border/80 bg-muted/25 p-3.5"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground">
                          {note.author_name}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {formatPortalDateTime(note.created_at)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm text-foreground/95">
                        {note.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {isClosed ? (
                <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/35 p-3 text-xs text-muted-foreground">
                  <Lock className="size-4 shrink-0" />
                  <span>
                    This incident is closed; follow-up notes are disabled.
                    Submit a new incident if the issue recurs.
                  </span>
                </div>
              ) : (
                <form
                  onSubmit={handleAddNote}
                  className="flex flex-col gap-2.5 border-t border-border/60 pt-4"
                >
                  {noteError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded border border-danger/45 bg-danger/10 p-2.5 text-xs text-danger"
                    >
                      <AlertCircle className="size-3.5 shrink-0" />
                      <span>{noteError}</span>
                    </div>
                  )}
                  <textarea
                    rows={3}
                    placeholder="Add extra context or reply to the security analyst (plain text, max 5000 chars)..."
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    className="w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={submittingNote || !noteBody.trim()}
                      className="font-semibold"
                    >
                      {submittingNote ? "Sending..." : "Send Follow-up Note"}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Resolution + Public Status Timeline */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          {incident.resolution_summary && (
            <Card className="border-success/40 bg-card/90">
              <CardHeader className="border-b border-border/60">
                <CardTitle className="flex items-center gap-2 text-base text-success">
                  <ShieldCheck className="size-4" />
                  Resolution Outcome
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-4 text-sm">
                {incident.resolution_outcome && (
                  <Badge
                    variant="outline"
                    className="border-success/45 bg-success/10 font-mono text-xs text-success"
                  >
                    {RESOLUTION_OUTCOME_LABELS[incident.resolution_outcome]}
                  </Badge>
                )}
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                  {incident.resolution_summary}
                </p>
                {incident.resolved_at && (
                  <p className="font-mono text-[11px] text-muted-foreground">
                    Resolved: {formatPortalDateTime(incident.resolved_at)}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/60">
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock className="size-4 text-primary" />
                Status Timeline
              </CardTitle>
              <CardDescription>
                Status transitions and resolution updates
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {incident.timeline.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Awaiting initial triage review.
                </p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {incident.timeline.map((evt) => (
                    <li
                      key={evt.id}
                      className="rounded-lg border border-border/75 bg-muted/25 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold uppercase text-primary">
                          {evt.event_type.replace("_", " ")}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {formatPortalDateTime(evt.created_at)}
                        </span>
                      </div>
                      <p className="mt-1 text-foreground">
                        {evt.from_value
                          ? `${evt.from_value} → ${evt.to_value}`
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
