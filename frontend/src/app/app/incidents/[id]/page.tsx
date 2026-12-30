"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Bot, RefreshCw, Sparkles } from "lucide-react";
import { cn } from "cn";

import { AttachmentGallery } from "@/components/app/attachment-gallery";
import {
  AnalysisCategoryBadge,
  getClassificationVisuals,
  SeverityBadge,
  StatusBadge,
  ThreatClassificationBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import {
  MotionCountUp,
  MotionFeedbackBanner,
  MotionProgressBar,
} from "@/components/motion/primitives";
import { IncidentStatusStepper } from "@/components/app/incident-status-stepper";
import { PageHeader } from "@/components/app/page-header";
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
  reanalyzeAdminIncident,
  transitionIncidentStatus,
} from "@/lib/api/admin-incidents";
import { createInvestigation } from "@/lib/api/investigations";
import { formatApiError } from "@/lib/api/error-messages";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import {
  ALLOWED_INCIDENT_TRANSITIONS,
  INCIDENT_STATUS_LABELS,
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

const TRANSITION_BUTTON_LABELS: Partial<Record<IncidentStatus, string>> = {
  under_review: "Move to under review",
  investigating: "Move to investigating",
  resolved: "Resolve incident",
  closed: "Close incident",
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
    case "ai_reanalyzed":
      return `AI analysis re-run (${ev.to_value ?? "updated"})`;
    default:
      return ev.event_type;
  }
}

function AdminIncidentDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const incidentId = params?.id ?? "";

  const [incident, setIncident] = useState<AdminIncidentDetail | null>(null);
  const [admins, setAdmins] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [selectedAssignee, setSelectedAssignee] = useState("unassigned");
  const [assigning, setAssigning] = useState(false);
  const [assignMessage, setAssignMessage] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  const [selectedSeverity, setSelectedSeverity] =
    useState<IncidentSeverity>("medium");
  const [severityReason, setSeverityReason] = useState("");
  const [updatingSeverity, setUpdatingSeverity] = useState(false);
  const [severityMessage, setSeverityMessage] = useState<string | null>(null);
  const [severityError, setSeverityError] = useState<string | null>(null);

  const [transitioning, setTransitioning] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [resolutionOutcome, setResolutionOutcome] =
    useState<ResolutionOutcome>("resolved_with_action");
  const [resolutionSummary, setResolutionSummary] = useState("");

  const [noteBody, setNoteBody] = useState("");
  const [noteVisibility, setNoteVisibility] =
    useState<NoteVisibility>("internal");
  const [submittingNote, setSubmittingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteMessage, setNoteMessage] = useState<string | null>(null);

  const [reanalyzing, setReanalyzing] = useState(false);
  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [reanalyzeMessage, setReanalyzeMessage] = useState<string | null>(null);
  const [reanalyzeError, setReanalyzeError] = useState<string | null>(null);
  const summaryRefetchAttemptedRef = useRef<string | null>(null);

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
      const detail = await fetchWithColdStartRecovery(() =>
        getAdminIncidentDetail(incidentId),
      );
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
    summaryRefetchAttemptedRef.current = null;
    let active = true;
    const controller = new AbortController();

    fetchWithColdStartRecovery(
      () =>
        Promise.all([
          getAdminIncidentDetail(incidentId),
          listActiveInstitutionAdmins().catch(() => [] as AuthUser[]),
        ]),
      { signal: controller.signal },
    )
      .then(([detail, adminList]) => {
        if (!active) return;
        setIncident(detail);
        setAdmins(adminList);
        syncFormFieldsFromDetail(detail);
        setError(null);
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [incidentId, syncFormFieldsFromDetail]);

  // Refetch once after 5 seconds when background AI summary is not yet populated.
  const currentSummary = incident
    ? (incident.ai_analysis?.summary ?? incident.ai_summary)
    : null;
  useEffect(() => {
    if (!incident || currentSummary) return;
    if (summaryRefetchAttemptedRef.current === incident.id) return;

    summaryRefetchAttemptedRef.current = incident.id;
    let active = true;
    const timer = window.setTimeout(() => {
      getAdminIncidentDetail(incident.id)
        .then((fresh) => {
          if (!active) return;
          setIncident(fresh);
          syncFormFieldsFromDetail(fresh);
        })
        .catch(() => {
          // Non-fatal background poll retry; admin can manually trigger re-run.
        });
    }, 5000);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [incident, currentSummary, syncFormFieldsFromDetail]);

  const handleReanalyze = async () => {
    if (!incident) return;
    setReanalyzeError(null);
    setReanalyzeMessage(null);
    setReanalyzing(true);
    try {
      const updated = await reanalyzeAdminIncident(incident.id);
      setIncident(updated);
      syncFormFieldsFromDetail(updated);
      setReanalyzeMessage("Threat analysis and explanation updated.");
    } catch (err) {
      setReanalyzeError(
        formatApiError(err, "Unable to re-run threat analysis.", {
          rateLimit: "Rate limit reached. Try re-running analysis later.",
        }),
      );
    } finally {
      setReanalyzing(false);
    }
  };

  const handleGenerateBrief = async () => {
    if (!incident || generatingBrief) return;
    setReanalyzeError(null);
    setGeneratingBrief(true);
    try {
      const created = await createInvestigation({
        source_type: "incident",
        incident_id: incident.id,
        time_range: "90d",
      });
      router.push(`/app/ai-analyst?investigation=${encodeURIComponent(created.id)}`);
    } catch (err) {
      setReanalyzeError(
        formatApiError(err, "Unable to generate investigation brief."),
      );
      setGeneratingBrief(false);
    }
  };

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
        err instanceof ApiError ? err.message : "Unable to update assignment.",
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
      setSeverityError(
        "Provide a reason (at least 3 characters) to override severity.",
      );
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

    if (targetStatus === "resolved" && resolutionSummary.trim().length < 5) {
      setStatusError(
        "Enter a resolution summary (at least 5 characters) before resolving.",
      );
      return;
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
      setNoteError("Enter note text before posting.");
      return;
    }

    setSubmittingNote(true);
    try {
      await addAdminIncidentNote(incident.id, trimmed, noteVisibility);
      setNoteBody("");
      setNoteMessage(
        noteVisibility === "internal"
          ? "Internal note recorded."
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
        backLabel="Back to incident queue"
        onRetry={() => void loadDetail()}
      />
    );
  }

  const allowedNext = ALLOWED_INCIDENT_TRANSITIONS[incident.status] ?? [];
  const nonResolutionTransitions = allowedNext.filter((s) => s !== "resolved");
  const canResolveNow = allowedNext.includes("resolved");

  const assigneeOptions: SelectOption[] = [
    { value: "unassigned", label: "Unassigned" },
    ...admins.map((admin) => ({
      value: admin.id,
      label: `${admin.full_name} (${admin.email})`,
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Incident ${incident.reference}`}
        description={`Reported ${formatPortalDateTime(incident.created_at)} by ${incident.reporter_name} (${incident.department_name ?? "No department"})`}
        actions={
          <>
            <Link
              href="/app/incidents"
              className={buttonVariants({ variant: "outline" })}
            >
              Back to queue
            </Link>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadDetail()}
              disabled={refreshing}
            >
              <RefreshCw className="size-4" strokeWidth={1.5} />
              Refresh
            </Button>
          </>
        }
      />

      {/* Two-column Incident Workspace */}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {/* Main Column: Summary, Evidence, AI Analysis, Notes, Resolution */}
        <div className="flex flex-col gap-6">
          {/* Summary */}
          <Card>
            <CardHeader className="border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Summary</CardTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <TypeBadge type={incident.type} />
                  <SeverityBadge severity={incident.severity} />
                  <StatusBadge status={incident.status} />
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <IncidentStatusStepper
                status={incident.status}
                label="Lifecycle progress"
              />

              <dl className="grid gap-3 border-t border-border pt-4 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Reporter</dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {incident.reporter_name}
                  </dd>
                  <dd className="font-mono text-muted-foreground">
                    {incident.reporter_email}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Role and department</dt>
                  <dd className="mt-0.5 capitalize text-foreground">
                    {incident.reporter_role}
                  </dd>
                  <dd className="text-muted-foreground">
                    {incident.department_name ?? "No department"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Last updated</dt>
                  <dd className="mt-0.5 text-foreground">
                    {formatPortalDateTime(incident.updated_at)}
                  </dd>
                  <dd className="text-muted-foreground">
                    Assignee: {incident.assignee_name ?? "Unassigned"}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {/* Evidence */}
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Submitted evidence and attachments</CardTitle>
              <CardDescription>
                Untrusted reporter input rendered strictly as plain text with safe URL copy and authenticated previews.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Incident description
                </p>
                <div className="whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3.5 text-sm leading-relaxed text-foreground">
                  {incident.description}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Suspicious URL
                </p>
                <SafeUrlDisplay url={incident.suspicious_url} />
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Screenshots ({incident.attachments.length})
                </p>
                <AttachmentGallery
                  incidentId={incident.id}
                  attachments={incident.attachments}
                />
              </div>
            </CardContent>
          </Card>

          {/* AI Assessment */}
          {(() => {
            const aiCategory =
              incident.ai_analysis?.category ?? incident.category ?? null;
            const aiScore =
              incident.ai_analysis?.score ?? incident.ai_risk_score ?? null;
            const aiThreatScore =
              incident.ai_analysis?.threat_score ?? incident.threat_score ?? null;
            const aiClassification =
              incident.ai_analysis?.classification ??
              incident.ai_classification ??
              null;
            const aiSignals =
              incident.ai_analysis?.signals ?? incident.ai_signals ?? [];
            const aiSummary =
              incident.ai_analysis?.summary ?? incident.ai_summary ?? null;
            const aiModelVersion =
              incident.ai_analysis?.model_version ??
              incident.ai_model_version ??
              null;
            const aiDisclaimer =
              incident.ai_analysis?.disclaimer ??
              incident.ai_disclaimer ??
              "Automated estimate combining pattern rules and machine learning. Treat results as advisory guidance only; an authorized administrator must approve actions.";
            const visuals = getClassificationVisuals(aiClassification);

            return (
              <Card accent={aiScore !== null ? visuals.cardAccent : "neutral"}>
                <CardHeader className="border-b border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-1">
                      <CardTitle>AI threat analysis</CardTitle>
                      <CardDescription>
                        The system only suggests. Administrators decide.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/app/ai-analyst?source_type=incident&incident_id=${encodeURIComponent(incident.id)}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Bot className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                        Open AI Analyst
                      </Link>
                      <Button
                        type="button"
                        size="sm"
                        variant="default"
                        disabled={generatingBrief}
                        onClick={() => void handleGenerateBrief()}
                      >
                        <Sparkles className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                        {generatingBrief
                          ? "Generating brief..."
                          : "Generate investigation brief"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={reanalyzing}
                        onClick={() => void handleReanalyze()}
                      >
                        <RefreshCw
                          className={cn(
                            "size-3.5",
                            reanalyzing && "animate-spin motion-reduce:animate-none",
                          )}
                          strokeWidth={1.5}
                        />
                        {reanalyzing ? "Re-running..." : "Re-run analysis"}
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="flex flex-col gap-5">
                  <MotionFeedbackBanner show={Boolean(reanalyzeError)} tone="danger">
                    {reanalyzeError}
                  </MotionFeedbackBanner>
                  <MotionFeedbackBanner show={Boolean(reanalyzeMessage)} tone="success">
                    {reanalyzeMessage}
                  </MotionFeedbackBanner>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-md border border-border bg-background p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Risk score and classification
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {aiCategory && (
                            <AnalysisCategoryBadge category={aiCategory} />
                          )}
                          {aiScore !== null ? (
                            <ThreatClassificationBadge classification={aiClassification} />
                          ) : (
                            <Badge variant="secondary">Not evaluated</Badge>
                          )}
                        </div>
                      </div>
                      <p className="mt-2 text-lg font-semibold text-foreground">
                        {aiScore !== null ? (
                          <>
                            <MotionCountUp value={aiScore} duration={0.5} /> / 100
                          </>
                        ) : (
                          "—"
                        )}
                      </p>
                      {aiScore !== null && (
                        <div className="mt-2">
                          <MotionProgressBar
                            percent={aiScore}
                            barClassName={visuals.barClassName}
                          />
                        </div>
                      )}
                      {typeof aiThreatScore === "number" && aiThreatScore > 0 && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Threatening-language score: {aiThreatScore} / 100
                        </p>
                      )}
                    </div>

                    <div className="rounded-md border border-border bg-background p-3.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        Initial severity triage
                      </span>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={incident.severity} />
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Assigned by the system. You can override it.
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                      Summary explanation
                    </p>
                    {aiSummary ? (
                      <p className="rounded-md border border-border bg-background p-3.5 text-sm leading-relaxed text-foreground">
                        {aiSummary}
                      </p>
                    ) : (
                      <p className="rounded-md border border-border bg-background p-3.5 text-sm text-muted-foreground">
                        Explanation is being prepared. Click Re-run analysis if this report was created before AI triage was active.
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-medium text-muted-foreground">
                      Detected signals ({aiSignals.length})
                    </p>
                    {aiSignals.length === 0 ? (
                      <p className="rounded-md border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground">
                        No automated risk signals were recorded for this incident.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-md border border-border">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-border bg-background text-muted-foreground">
                              <th className="px-3 py-2 font-medium">Signal</th>
                              <th className="px-3 py-2 font-medium">Evidence</th>
                              <th className="px-3 py-2 text-right font-medium">
                                Weight
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border bg-surface">
                            {aiSignals.map((sig, idx) => (
                              <tr key={`${sig.code}-${idx}`}>
                                <td className="px-3 py-2.5 align-top font-medium text-foreground">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span>{sig.label}</span>
                                    {sig.source && (
                                      <Badge variant="outline" className="capitalize">
                                        {sig.source}
                                      </Badge>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 align-top text-muted-foreground">
                                  {sig.evidence}
                                </td>
                                <td className="px-3 py-2.5 text-right align-top font-mono text-foreground">
                                  {sig.weight}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
                    <p>{aiDisclaimer}</p>
                    <p>Model version: {aiModelVersion ?? "Not recorded"}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })()}

          {/* Investigation Notes Thread */}
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>
                Investigation notes ({incident.notes.length})
              </CardTitle>
              <CardDescription>
                Toggle note visibility carefully. Internal notes are never shown to reporters.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {incident.notes.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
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
                          "rounded-md border p-3.5 text-sm",
                          isInternal
                            ? "border-warning/35 bg-warning-subtle/50"
                            : "border-border bg-background",
                        )}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={isInternal ? "warning" : "default"}
                            >
                              {isInternal
                                ? "Internal only"
                                : "Visible to reporter"}
                            </Badge>
                            <span className="text-xs font-medium text-foreground">
                              {note.author_name}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground">
                              ({note.author_email})
                            </span>
                          </div>
                          <span className="text-xs text-muted-foreground">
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
                className="flex flex-col gap-3 border-t border-border pt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="admin-note-body">Add investigation note</Label>
                  <div className="flex items-center gap-1 rounded-md border border-border bg-background p-1">
                    <button
                      type="button"
                      onClick={() => setNoteVisibility("internal")}
                      className={cn(
                        "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors duration-150",
                        noteVisibility === "internal"
                          ? "bg-warning-subtle text-warning"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Internal only
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteVisibility("reporter_visible")}
                      className={cn(
                        "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors duration-150",
                        noteVisibility === "reporter_visible"
                          ? "bg-accent-subtle text-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Visible to reporter
                    </button>
                  </div>
                </div>

                <textarea
                  id="admin-note-body"
                  rows={3}
                  maxLength={5000}
                  placeholder={
                    noteVisibility === "internal"
                      ? "Write an internal security note (hidden from reporter)..."
                      : "Write an update that will be shown to the reporter..."
                  }
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/35"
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
                      ? "Saving..."
                      : noteVisibility === "internal"
                        ? "Post internal note"
                        : "Send reporter-visible note"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Resolution */}
          <Card>
            <CardHeader className="border-b border-border">
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Resolution</CardTitle>
                {incident.resolved_at && (
                  <span className="text-xs text-muted-foreground">
                    Resolved {formatPortalDateTime(incident.resolved_at)}
                  </span>
                )}
              </div>
              <CardDescription>
                Resolving requires an outcome classification and investigation summary visible to the reporter.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {incident.status === "resolved" || incident.status === "closed" ? (
                <div className="flex flex-col gap-3 rounded-md border border-border bg-background p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Outcome:
                    </span>
                    <Badge variant="success">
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
                    <Label htmlFor="resolution-outcome">Resolution outcome</Label>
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
                      Resolution summary (visible to reporter)
                    </Label>
                    <textarea
                      id="resolution-summary"
                      rows={4}
                      maxLength={5000}
                      placeholder="Summarize findings, remediation taken, and guidance for the reporter..."
                      value={resolutionSummary}
                      onChange={(e) => setResolutionSummary(e.target.value)}
                      className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/35"
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" disabled={transitioning}>
                      {transitioning ? "Resolving..." : "Resolve incident"}
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Move the incident status to Investigating before recording a
                  final resolution.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column (320px): Status, Assignee, Severity, Timeline */}
        <div className="flex flex-col gap-6">
          {/* Status Actions */}
          <Card>
            <CardHeader className="border-b border-border">
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Status</CardTitle>
                <StatusBadge status={incident.status} />
              </div>
              <CardDescription>
                Allowed lifecycle transitions from the current state.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {allowedNext.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  This incident is closed and locked against further status transitions.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {nonResolutionTransitions.map((nextStatus) => (
                    <Button
                      key={nextStatus}
                      type="button"
                      variant={
                        incident.status === "resolved" &&
                        nextStatus === "investigating"
                          ? "outline"
                          : "default"
                      }
                      disabled={transitioning}
                      onClick={() => void handleTransition(nextStatus)}
                      className="w-full justify-center"
                    >
                      {incident.status === "resolved" &&
                      nextStatus === "investigating"
                        ? "Reopen investigation"
                        : TRANSITION_BUTTON_LABELS[nextStatus] ??
                          `Move to ${INCIDENT_STATUS_LABELS[nextStatus]}`}
                    </Button>
                  ))}
                  {canResolveNow && (
                    <p className="text-xs text-muted-foreground">
                      Complete the Resolution section in the main column to mark this incident resolved.
                    </p>
                  )}
                </div>
              )}

              {statusError && (
                <div
                  role="alert"
                  className="rounded-md border border-danger/30 bg-danger-subtle p-2.5 text-xs text-danger"
                >
                  {statusError}
                </div>
              )}
              {statusMessage && (
                <div className="rounded-md border border-success/30 bg-success-subtle p-2.5 text-xs text-success">
                  {statusMessage}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Assignee */}
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Assignee</CardTitle>
              <CardDescription>
                Active administrators within your institution.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAssignSubmit} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="incident-assignee">Assigned admin</Label>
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
                  variant="outline"
                  disabled={
                    assigning ||
                    selectedAssignee === (incident.assignee_id ?? "unassigned")
                  }
                >
                  {assigning ? "Saving..." : "Update assignment"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Severity */}
          <Card>
            <CardHeader className="border-b border-border">
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Severity</CardTitle>
                <SeverityBadge severity={incident.severity} />
              </div>
              <CardDescription>
                Override severity with an auditable justification.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleSeveritySubmit}
                className="flex flex-col gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="override-severity">Severity level</Label>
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
                  <Label htmlFor="severity-reason">Override reason</Label>
                  <Input
                    id="severity-reason"
                    maxLength={1000}
                    placeholder="Reason for severity adjustment..."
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
                  {updatingSeverity ? "Updating..." : "Override severity"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Timeline */}
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Timeline ({incident.events.length})</CardTitle>
              <CardDescription>
                Chronological events recorded for this incident
              </CardDescription>
            </CardHeader>
            <CardContent>
              {incident.events.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No timeline events recorded.
                </p>
              ) : (
                <ol className="flex flex-col gap-3 border-l border-border pl-4">
                  {incident.events.map((ev) => (
                    <li key={ev.id} className="relative text-xs">
                      <span className="absolute -left-[21px] top-1 size-2 rounded-full border border-primary bg-surface" />
                      <p className="font-medium text-foreground">
                        {getEventDescription(ev)}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        {ev.actor_name ? `${ev.actor_name} · ` : ""}
                        {formatPortalDateTime(ev.created_at)}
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

export default function AdminIncidentDetailPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminIncidentDetailContent />
    </RoleGuard>
  );
}
