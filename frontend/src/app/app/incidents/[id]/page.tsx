"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Eye,
  FileImage,
  Link2,
  Lock,
  MessageSquarePlus,
  Network,
  UserCheck,
} from "lucide-react";
import { cn } from "cn";

import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { useMockIncidents } from "@/components/app/mock-incidents-context";
import { RoleGuard } from "@/components/app/role-guard";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUS_ORDER,
  MOCK_ANALYSTS,
  RESOLUTION_OUTCOMES,
  type IncidentResolution,
  type ResolutionOutcome,
} from "@/lib/mock-data";

const ANALYST_OPTIONS = MOCK_ANALYSTS.map((name) => ({
  value: name,
  label: name,
}));

const OUTCOME_OPTIONS = RESOLUTION_OUTCOMES.map((outcome) => ({
  value: outcome,
  label: outcome,
}));

function ResolutionCard({
  initialResolution,
  onSave,
}: {
  initialResolution: IncidentResolution;
  onSave: (resolution: IncidentResolution) => void;
}) {
  const [outcome, setOutcome] = useState<ResolutionOutcome | "">(
    initialResolution.outcome,
  );
  const [summary, setSummary] = useState(initialResolution.summary);
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({ outcome, summary: summary.trim() });
    setSaved(true);
  }

  return (
    <Card className="border-border/80 bg-card/90">
      <CardHeader className="border-b border-border/70 pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
          Resolution Panel
        </CardTitle>
        <CardDescription>
          Record outcome category and remediation summary (local prototype
          state).
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-4">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="resolution-outcome" className="text-xs">
              Outcome Category
            </Label>
            <Select
              items={OUTCOME_OPTIONS}
              value={outcome || null}
              onValueChange={(next) => {
                setOutcome((next as ResolutionOutcome) ?? "");
                setSaved(false);
              }}
            >
              <SelectTrigger
                id="resolution-outcome"
                className="h-9 w-full bg-input/25 text-xs"
              >
                <SelectValue placeholder="Select resolution outcome" />
              </SelectTrigger>
              <SelectContent align="start">
                {OUTCOME_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="resolution-summary" className="text-xs">
              Resolution Summary
            </Label>
            <textarea
              id="resolution-summary"
              rows={3}
              placeholder="Summarize approved containment steps, root cause, or follow-up actions..."
              value={summary}
              onChange={(e) => {
                setSummary(e.target.value);
                setSaved(false);
              }}
              className="w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            {saved ? (
              <span className="text-xs font-medium text-success">
                Resolution saved locally.
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">
                Status changes via stepper above.
              </span>
            )}
            <Button type="submit" size="sm" className="font-semibold">
              Save Resolution
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export default function AdminIncidentDetailPage() {
  const params = useParams<{ id: string }>();
  const {
    incidents,
    updateIncidentStatus,
    updateIncidentAssignee,
    addIncidentNote,
    saveIncidentResolution,
  } = useMockIncidents();

  const incident = incidents.find((item) => item.id === params.id);
  const [noteContent, setNoteContent] = useState("");
  const [noteInternalOnly, setNoteInternalOnly] = useState(true);

  if (!incident) {
    return (
      <RoleGuard allowedRoles={["admin", "super_admin"]}>
        <div className="mx-auto max-w-5xl">
          <Card className="border-border/80 bg-card/90">
            <CardHeader>
              <CardTitle>Incident Not Found</CardTitle>
              <CardDescription>
                Mock incident {params.id} was not found in local prototype state.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link
                href="/app/incidents"
                className={buttonVariants({ variant: "outline" })}
              >
                Back to Incidents
              </Link>
            </CardContent>
          </Card>
        </div>
      </RoleGuard>
    );
  }

  const currentStepIdx = INCIDENT_STATUS_ORDER.indexOf(incident.status);
  const relatedIncidents = incidents.filter((item) =>
    incident.relatedIncidentIds.includes(item.id),
  );

  function handleAddNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!incident || !noteContent.trim()) return;
    addIncidentNote(incident.id, noteContent, noteInternalOnly);
    setNoteContent("");
  }

  return (
    <RoleGuard allowedRoles={["admin", "super_admin"]}>
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      {/* Top Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/app/incidents"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "gap-1.5",
          )}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to Incident Queue
        </Link>
        <Badge
          variant="outline"
          className="border-warning/40 bg-warning/10 font-mono text-[11px] text-warning"
        >
          Local Mock State · No Backend Persistence
        </Badge>
      </div>

      {/* Incident Header & Assignee Selector */}
      <Card className="border-border/90 bg-card/95 shadow-lg">
        <CardHeader className="gap-4 border-b border-border/70 pb-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base font-semibold text-primary">
                  {incident.id}
                </span>
                <TypeBadge type={incident.type} />
                <SeverityBadge severity={incident.severity} />
                <StatusBadge status={incident.status} />
              </div>
              <CardTitle className="text-xl sm:text-2xl">
                {incident.title}
              </CardTitle>
              <CardDescription>
                Reported by{" "}
                <span className="text-foreground">{incident.reporterName}</span>{" "}
                ({incident.reporterRole}) · {incident.department} ·{" "}
                {incident.reportedAt}
              </CardDescription>
            </div>

            {/* Assignee Selector */}
            <div className="flex w-full flex-col gap-1.5 lg:w-64">
              <Label htmlFor="incident-assignee" className="text-xs">
                <UserCheck className="size-3.5 text-primary" aria-hidden="true" />
                Assigned Analyst
              </Label>
              <Select
                items={ANALYST_OPTIONS}
                value={incident.assignee}
                onValueChange={(next) => {
                  if (next) updateIncidentAssignee(incident.id, next);
                }}
              >
                <SelectTrigger
                  id="incident-assignee"
                  className="h-9 w-full bg-input/25 text-xs font-medium"
                >
                  <SelectValue placeholder="Assign analyst" />
                </SelectTrigger>
                <SelectContent align="end">
                  {ANALYST_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        {/* Interactive Status Stepper */}
        <CardContent className="pt-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Incident Status Stepper (Click to Update)
            </p>
            <span className="text-xs text-muted-foreground">
              Current: {INCIDENT_STATUS_LABELS[incident.status]}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {INCIDENT_STATUS_ORDER.map((step, index) => {
              const isCurrent = incident.status === step;
              const isCompleted = index < currentStepIdx;

              return (
                <button
                  key={step}
                  type="button"
                  onClick={() => updateIncidentStatus(incident.id, step)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-medium transition-all",
                    isCurrent
                      ? "border-primary bg-primary/15 text-primary ring-2 ring-primary/30"
                      : isCompleted
                        ? "border-success/40 bg-success/10 text-success hover:bg-success/15"
                        : "border-border/80 bg-muted/35 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                  )}
                >
                  <span className="font-mono text-[10px] opacity-80">
                    0{index + 1}
                  </span>
                  <span>{INCIDENT_STATUS_LABELS[step]}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Main 2-Column Investigation Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Evidence + Notes + Resolution */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          {/* Evidence Panel */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <CardTitle className="text-base">Evidence Panel</CardTitle>
              <CardDescription>
                Reporter submission details, URLs, and attached artifacts
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-4 text-sm">
              <div>
                <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Submitted Description
                </p>
                <p className="rounded-lg border border-border/70 bg-muted/30 p-3 leading-relaxed text-foreground">
                  {incident.description}
                </p>
              </div>

              <div>
                <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Suspicious URL
                </p>
                {incident.suspiciousUrl ? (
                  <div className="flex items-center gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 font-mono text-xs text-warning">
                    <Link2 className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="break-all">{incident.suspiciousUrl}</span>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No URL submitted by reporter.
                  </p>
                )}
              </div>

              <div>
                <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Screenshot Attachment Placeholder
                </p>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-muted/25 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-card text-primary">
                      <FileImage className="size-5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-xs font-medium text-foreground">
                        {incident.screenshotName ?? "No screenshot attached"}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {incident.screenshotName
                          ? "Mock attachment preview (sanitized storage arrives in P2)"
                          : "Reporter did not attach an image file"}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className="font-mono text-[10px] text-muted-foreground"
                  >
                    UI Placeholder
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Investigation Notes Thread */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquarePlus
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Investigation Notes ({incident.notes.length})
              </CardTitle>
              <CardDescription>
                Toggle note visibility between internal SOC-only and
                visible-to-reporter.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4 pt-4">
              {incident.notes.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border/80 p-4 text-center text-xs text-muted-foreground">
                  No investigation notes recorded yet. Add the first analyst
                  note below.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {incident.notes.map((note) => (
                    <div
                      key={note.id}
                      className={cn(
                        "rounded-lg border p-3.5 text-sm",
                        note.internalOnly
                          ? "border-warning/35 bg-warning/5"
                          : "border-primary/30 bg-primary/5",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {note.author}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "gap-1 font-mono text-[10px]",
                              note.internalOnly
                                ? "border-warning/45 bg-warning/15 text-warning"
                                : "border-primary/40 bg-primary/15 text-primary",
                            )}
                          >
                            {note.internalOnly ? (
                              <>
                                <Lock className="size-2.5" aria-hidden="true" />
                                Internal Only
                              </>
                            ) : (
                              <>
                                <Eye className="size-2.5" aria-hidden="true" />
                                Visible to Reporter
                              </>
                            )}
                          </Badge>
                        </div>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {note.createdAt}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                        {note.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleAddNote}
                className="flex flex-col gap-3 border-t border-border/70 pt-4"
              >
                <Label htmlFor="note-textarea" className="text-xs">
                  Add Investigation Note
                </Label>
                <textarea
                  id="note-textarea"
                  rows={3}
                  placeholder="Document triage observations, IOC checks, or guidance for the reporter..."
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  className="w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
                    <button
                      type="button"
                      onClick={() => setNoteInternalOnly(true)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        noteInternalOnly
                          ? "bg-warning/20 text-warning"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Lock className="size-3" aria-hidden="true" />
                      Internal Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteInternalOnly(false)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        !noteInternalOnly
                          ? "bg-primary/20 text-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Eye className="size-3" aria-hidden="true" />
                      Visible to Reporter
                    </button>
                  </div>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={!noteContent.trim()}
                    className="font-semibold"
                  >
                    Add Note
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Resolution Panel */}
          <ResolutionCard
            key={incident.id}
            initialResolution={incident.resolution}
            onSave={(resolution) =>
              saveIncidentResolution(incident.id, resolution)
            }
          />
        </div>

        {/* Right Column: AI Analysis + Related Incidents */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          {/* AI Analysis Panel */}
          <Card className="border-primary/35 bg-card/95">
            <CardHeader className="border-b border-border/70 pb-4">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Bot className="size-4 text-primary" aria-hidden="true" />
                  AI Analysis Panel
                </CardTitle>
                <Badge
                  variant="outline"
                  className="border-warning/40 bg-warning/10 font-mono text-[10px] text-warning"
                >
                  Mock Estimate
                </Badge>
              </div>
              <CardDescription>
                Prototype ML score and explanation signals (human approval
                required for actions)
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-4">
              <div className="rounded-lg border border-border/80 bg-muted/35 p-3.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs uppercase tracking-wider text-muted-foreground">
                    Risk Score
                  </span>
                  <span
                    className={cn(
                      "font-mono text-2xl font-bold",
                      incident.aiRiskScore >= 80
                        ? "text-danger"
                        : incident.aiRiskScore >= 50
                          ? "text-warning"
                          : "text-success",
                    )}
                  >
                    {incident.aiRiskScore}/100
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      incident.aiRiskScore >= 80
                        ? "bg-danger"
                        : incident.aiRiskScore >= 50
                          ? "bg-warning"
                          : "bg-success",
                    )}
                    style={{ width: `${incident.aiRiskScore}%` }}
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-foreground">
                  Key Explanation Signals
                </p>
                <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                  {incident.aiReasons.map((reason) => (
                    <li key={reason} className="flex gap-2">
                      <span className="text-primary">•</span>
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>

          {/* Related Incidents Placeholder Card */}
          <Card className="border-border/80 bg-card/90">
            <CardHeader className="border-b border-border/70 pb-4">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Network className="size-4 text-primary" aria-hidden="true" />
                  Related Incidents
                </CardTitle>
                <Badge
                  variant="outline"
                  className="font-mono text-[10px] text-muted-foreground"
                >
                  Graph Preview (P3)
                </Badge>
              </div>
              <CardDescription>
                Correlated mock reports sharing indicators or campaign patterns
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pt-4">
              {relatedIncidents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No correlated incidents linked yet. Automated threat graph
                  linking launches in Phase P3.
                </div>
              ) : (
                relatedIncidents.map((rel) => (
                  <Link
                    key={rel.id}
                    href={`/app/incidents/${rel.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/75 bg-muted/30 p-3 transition-colors hover:border-primary/40 hover:bg-muted/50"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-primary">{rel.id}</p>
                      <p className="truncate text-xs font-medium text-foreground">
                        {rel.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {rel.department}
                      </p>
                    </div>
                    <SeverityBadge severity={rel.severity} />
                  </Link>
                ))
              )}

              <Link
                href="/app/threat-graph"
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "mt-1 w-full",
                )}
              >
                Open Threat Graph Placeholder
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
    </RoleGuard>
  );
}
