"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CheckSquare,
  Clock3,
  ExternalLink,
  FileSearch,
  History,
  ListFilter,
  Network,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "cn";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import {
  InvestigationPriorityBadge,
  InvestigationReviewStatusBadge,
  RecommendationStatusBadge,
} from "@/components/app/ai-analyst/priority-badges";
import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
  getClassificationVisuals,
} from "@/components/app/incident-badges";
import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  PortalErrorState,
  TableRowsSkeleton,
  formatPortalDateTime,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import { SafeUrlDisplay } from "@/components/app/safe-url-display";
import {
  MotionCountUp,
  MotionFeedbackBanner,
  MotionProgressBar,
} from "@/components/motion/primitives";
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
import {
  listAdminIncidents,
  type AdminIncidentListItem,
} from "@/lib/api/admin-incidents";
import { formatApiError } from "@/lib/api/error-messages";
import {
  createInvestigation,
  getInvestigationDetail,
  listInvestigations,
  regenerateInvestigation,
  submitRecommendationsForApproval,
  type EvidenceEntryPublic,
  type InvestigationDetailResponse,
  type InvestigationListItem,
  type InvestigationPriority,
  type InvestigationSourceType,
  type InvestigationSummaryMetrics,
} from "@/lib/api/investigations";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import {
  getThreatGraphSummary,
  type CampaignDetail,
} from "@/lib/api/threat-graph";
import { TONE_CLASSES } from "@/lib/motion";
import { pluralCount } from "@/lib/format";

const PRIORITY_FILTER_OPTIONS: SelectOption[] = [
  { value: "all", label: "All priorities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const SOURCE_MODE_OPTIONS: SelectOption[] = [
  { value: "campaign", label: "Potential campaign (Threat graph)" },
  { value: "incident", label: "Single incident & correlated peers" },
  { value: "incident_set", label: "Custom incident selection" },
];

function EvidenceSection({
  title,
  subtitle,
  items,
  emptyText,
}: {
  title: string;
  subtitle: string;
  items: EvidenceEntryPublic[];
  emptyText: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-background p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <Badge variant="outline">{items.length}</Badge>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((ev) => (
            <div
              key={ev.id}
              className="rounded-md border border-border bg-surface p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">{ev.label}</span>
                  {ev.incident_reference && (
                    <Badge variant="secondary">{ev.incident_reference}</Badge>
                  )}
                  {ev.department_name && (
                    <Badge variant="teal">{ev.department_name}</Badge>
                  )}
                </div>
                {ev.weight !== null && ev.weight !== undefined && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    score/wt: {ev.weight}
                  </span>
                )}
              </div>
              <p className="mt-1.5 leading-relaxed text-muted-foreground">
                {ev.summary}
              </p>
              {ev.sanitized_indicator && (
                <div className="mt-2">
                  <SafeUrlDisplay url={ev.sanitized_indicator} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AiAnalystContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const wakeState = useBackendReadiness();

  const initialInvId = searchParams.get("investigation") ?? "";
  const initialSourceType = searchParams.get("source_type");
  const initialCampaignId = searchParams.get("campaign_id") ?? "";
  const initialIncidentId = searchParams.get("incident_id") ?? "";

  // Summary + list
  const [investigations, setInvestigations] = useState<InvestigationListItem[]>([]);
  const [summary, setSummary] = useState<InvestigationSummaryMetrics>({
    active_investigations: 0,
    high_priority_investigations: 0,
    pending_recommendations: 0,
    reviewed_investigations: 0,
    draft_recommendations: 0,
  });
  const [selectedId, setSelectedId] = useState<string>(initialInvId);
  const [detail, setDetail] = useState<InvestigationDetailResponse | null>(null);

  // Catalog options for A (incident), B (campaign), C (incident_set)
  const [campaigns, setCampaigns] = useState<CampaignDetail[]>([]);
  const [incidents, setIncidents] = useState<AdminIncidentListItem[]>([]);

  // Generator controls
  const [sourceType, setSourceType] = useState<InvestigationSourceType>(
    initialSourceType === "campaign" || initialCampaignId
      ? "campaign"
      : initialSourceType === "incident_set"
        ? "incident_set"
        : "incident",
  );
  const [selectedIncidentId, setSelectedIncidentId] = useState(initialIncidentId);
  const [selectedCampaignId, setSelectedCampaignId] = useState(initialCampaignId);
  const [selectedMultiIds, setSelectedMultiIds] = useState<string[]>([]);
  const [allowExternalAi, setAllowExternalAi] = useState(false);

  // Filters & drawers
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [showVersionHistory, setShowVersionHistory] = useState(false);

  // Loading & feedback states
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [submittingRecs, setSubmittingRecs] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Recommendation review selections
  const [checkedRecIds, setCheckedRecIds] = useState<string[]>([]);
  const [submissionNote, setSubmissionNote] = useState("");
  const createLockRef = useRef(false);

  const fetchWorkspaceSnapshot = useCallback(
    async (focusId?: string, signal?: AbortSignal) => {
      const [invRes, graphSum, incListRes] = await fetchWithColdStartRecovery(
        () =>
          Promise.all([
            listInvestigations(
              {
                priority:
                  priorityFilter !== "all"
                    ? (priorityFilter as InvestigationPriority)
                    : undefined,
                search: appliedSearch.trim() || undefined,
                limit: 30,
                offset: 0,
              },
              signal,
            ),
            getThreatGraphSummary({ time_range: "90d" }, signal).catch(
              () => null,
            ),
            listAdminIncidents({ limit: 40, offset: 0, sort: "newest" }).catch(
              () => null,
            ),
          ]),
        { signal },
      );

      const targetId = focusId || selectedId || invRes.items[0]?.id || "";
      const brief = targetId
        ? await getInvestigationDetail(targetId, signal)
        : null;
      return { invRes, graphSum, incListRes, targetId, brief };
    },
    [priorityFilter, appliedSearch, selectedId],
  );

  const applyWorkspaceSnapshot = useCallback(
    (snap: Awaited<ReturnType<typeof fetchWorkspaceSnapshot>>) => {
      const { invRes, graphSum, incListRes, targetId, brief } = snap;
      setInvestigations(invRes.items);
      setSummary(invRes.summary);
      if (graphSum?.top_campaigns) {
        setCampaigns(graphSum.top_campaigns);
        setSelectedCampaignId(
          (prev) => prev || (graphSum.top_campaigns[0]?.id ?? ""),
        );
      }
      if (incListRes?.items) {
        setIncidents(incListRes.items);
        setSelectedIncidentId(
          (prev) => prev || (incListRes.items[0]?.id ?? ""),
        );
      }
      if (targetId && brief) {
        setSelectedId(targetId);
        setDetail(brief);
        setCheckedRecIds(
          brief.recommendations
            .filter(
              (r) =>
                r.approval_status === "draft" ||
                r.approval_status === "revision_requested",
            )
            .map((r) => r.id),
        );
      } else {
        setDetail(null);
      }
      setError(null);
    },
    [],
  );

  const loadWorkspaceData = useCallback(
    async (focusId?: string, signal?: AbortSignal) => {
      const snap = await fetchWorkspaceSnapshot(focusId, signal);
      applyWorkspaceSnapshot(snap);
    },
    [fetchWorkspaceSnapshot, applyWorkspaceSnapshot],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchWorkspaceSnapshot(initialInvId || undefined, controller.signal)
      .then((snap) => {
        if (!active) return;
        applyWorkspaceSnapshot(snap);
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
    // Initial mount & filter updates cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priorityFilter, appliedSearch]);

  const handleSelectInvestigation = useCallback(async (id: string) => {
    setSelectedId(id);
    setMobileHistoryOpen(false);
    setActionError(null);
    setActionSuccess(null);
    setShowVersionHistory(false);
    setDetailLoading(true);
    try {
      const brief = await getInvestigationDetail(id);
      setDetail(brief);
      setCheckedRecIds(
        brief.recommendations
          .filter(
            (r) =>
              r.approval_status === "draft" ||
              r.approval_status === "revision_requested",
          )
          .map((r) => r.id),
      );
      router.replace(`/app/ai-analyst?investigation=${encodeURIComponent(id)}`, {
        scroll: false,
      });
    } catch (err) {
      setActionError(formatApiError(err, "Unable to load investigation brief."));
    } finally {
      setDetailLoading(false);
    }
  }, [router]);

  const handleGenerateBrief = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (createLockRef.current || creating) return;
    setActionError(null);
    setActionSuccess(null);

    if (sourceType === "incident" && !selectedIncidentId) {
      setActionError("Select an authorized incident first.");
      return;
    }
    if (sourceType === "campaign" && !selectedCampaignId) {
      setActionError("Select a potential campaign from Threat Graph first.");
      return;
    }
    if (sourceType === "incident_set" && selectedMultiIds.length === 0) {
      setActionError("Select at least one incident to combine into an investigation.");
      return;
    }

    createLockRef.current = true;
    setCreating(true);
    try {
      const created = await createInvestigation({
        source_type: sourceType,
        incident_id: sourceType === "incident" ? selectedIncidentId : undefined,
        campaign_id: sourceType === "campaign" ? selectedCampaignId : undefined,
        incident_ids:
          sourceType === "incident_set" ? selectedMultiIds : undefined,
        time_range: sourceType === "campaign" ? "90d" : "30d",
        allow_external_ai: allowExternalAi,
      });
      setSelectedId(created.id);
      setDetail(created);
      setCheckedRecIds(
        created.recommendations
          .filter((r) => r.approval_status === "draft")
          .map((r) => r.id),
      );
      setActionSuccess(
        `Generated ${created.reference} using ${created.analysis_method}.`,
      );
      await loadWorkspaceData(created.id);
      router.replace(
        `/app/ai-analyst?investigation=${encodeURIComponent(created.id)}`,
        { scroll: false },
      );
    } catch (err) {
      setActionError(
        formatApiError(err, "Unable to generate investigation brief."),
      );
    } finally {
      setCreating(false);
      createLockRef.current = false;
    }
  };

  const handleRegenerate = async () => {
    if (!detail || regenerating) return;
    setActionError(null);
    setActionSuccess(null);
    setRegenerating(true);
    try {
      const updated = await regenerateInvestigation(detail.id, {
        allow_external_ai: allowExternalAi,
        time_range: "90d",
      });
      setDetail(updated);
      setCheckedRecIds(
        updated.recommendations
          .filter((r) => r.approval_status === "draft")
          .map((r) => r.id),
      );
      setActionSuccess(
        `Regenerated ${updated.reference} (version ${updated.version}) preserving earlier versions.`,
      );
      await loadWorkspaceData(updated.id);
    } catch (err) {
      setActionError(formatApiError(err, "Failed to regenerate investigation."));
    } finally {
      setRegenerating(false);
    }
  };

  const handleSubmitForApproval = async () => {
    if (!detail || submittingRecs) return;
    if (checkedRecIds.length === 0) {
      setActionError("Select at least one draft or revision-requested recommendation to submit.");
      return;
    }
    setActionError(null);
    setActionSuccess(null);
    setSubmittingRecs(true);
    try {
      const submitted = await submitRecommendationsForApproval(detail.id, {
        recommendation_ids: checkedRecIds,
        submission_note: submissionNote.trim() || undefined,
      });
      setSubmissionNote("");
      setActionSuccess(
        `Submitted ${pluralCount(submitted.length, "recommendation")} to the Human Approval Queue.`,
      );
      await loadWorkspaceData(detail.id);
    } catch (err) {
      setActionError(
        formatApiError(err, "Unable to submit recommendations for approval."),
      );
    } finally {
      setSubmittingRecs(false);
    }
  };

  const toggleMultiIncident = (incId: string) => {
    setSelectedMultiIds((prev) =>
      prev.includes(incId)
        ? prev.filter((id) => id !== incId)
        : prev.length >= 25
          ? prev
          : [...prev, incId],
    );
  };

  const toggleRecommendationSelection = (recId: string) => {
    setCheckedRecIds((prev) =>
      prev.includes(recId) ? prev.filter((id) => id !== recId) : [...prev, recId],
    );
  };

  const incidentSelectOptions: SelectOption[] = useMemo(
    () =>
      incidents.map((inc) => ({
        value: inc.id,
        label: `${inc.reference} · ${inc.type.replace("_", " ")} (${inc.severity})`,
      })),
    [incidents],
  );

  const campaignSelectOptions: SelectOption[] = useMemo(
    () =>
      campaigns.map((camp) => ({
        value: camp.id,
        label: `${camp.title} (${camp.incident_count} reports, ${camp.department_count} depts)`,
      })),
    [campaigns],
  );

  const submittableRecs = useMemo(
    () =>
      (detail?.recommendations ?? []).filter(
        (r) =>
          r.approval_status === "draft" ||
          r.approval_status === "revision_requested",
      ),
    [detail],
  );

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <BackendStartupBanner
          wakeState={wakeState}
          showImmediately={false}
          onRetry={() => {
            void retryBackendConnection().then((ok) => {
              if (ok) void loadWorkspaceData(selectedId || undefined);
            });
          }}
        />
        <div className="skeleton-shimmer h-16 rounded-md" />
        <CardGridSkeleton count={4} />
        <TableRowsSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <PortalErrorState
        error={error}
        onRetry={() => {
          setLoading(true);
          void loadWorkspaceData(selectedId || undefined).finally(() =>
            setLoading(false),
          );
        }}
      />
    );
  }

  const historySidebarBody = (
    <div className="flex flex-col gap-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setAppliedSearch(searchInput.trim());
        }}
        className="flex items-center gap-1.5"
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <Input
            aria-label="Search investigations"
            placeholder="Search INV ref or title..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-8 text-xs"
          />
        </div>
        <Button type="submit" size="sm" variant="outline">
          Go
        </Button>
      </form>

      <div className="space-y-1">
        <Label htmlFor="priority-filter" className="text-xs text-muted-foreground">
          Priority filter
        </Label>
        <ControlledSelect
          id="priority-filter"
          placeholder="All priorities"
          value={priorityFilter}
          options={PRIORITY_FILTER_OPTIONS}
          onChange={setPriorityFilter}
        />
      </div>

      <div className="space-y-2 pt-1">
        {investigations.length === 0 ? (
          <div className="rounded-md border border-dashed border-border bg-background p-4 text-center text-xs text-muted-foreground">
            No investigations match your current filters. Generate one above from an incident or Threat Graph campaign.
          </div>
        ) : (
          investigations.map((item) => {
            const active = item.id === detail?.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => void handleSelectInvestigation(item.id)}
                className={cn(
                  "w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary-tint/50 shadow-sm"
                    : "border-border bg-background hover:bg-accent",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-mono text-xs font-semibold text-primary">
                    {item.reference} · v{item.version}
                  </span>
                  <InvestigationReviewStatusBadge
                    status={item.review_status}
                    isOutdated={item.is_outdated}
                  />
                </div>
                <p className="mt-1 line-clamp-2 text-xs font-semibold text-foreground">
                  {item.title}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <InvestigationPriorityBadge priority={item.priority} />
                  <span className="text-[11px] text-muted-foreground">
                    {pluralCount(item.source_incident_count, "incident")}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  {item.pending_recommendation_count} pending · {item.approved_recommendation_count} approved
                </p>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  const mlOverview = detail?.ml_risk_scores;
  const clsVis = getClassificationVisuals(detail?.threat_classification);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="AI security analyst"
        description="Review evidence, understand related reports and prepare response recommendations."
        badge="Advisory M5"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setActionError(null);
                void loadWorkspaceData(selectedId || undefined);
              }}
            >
              <RefreshCw className="size-4" strokeWidth={1.6} aria-hidden="true" />
              Refresh
            </Button>
            <Link
              href="/app/approvals"
              className={buttonVariants({ variant: "default" })}
            >
              <CheckSquare className="size-4" strokeWidth={1.6} aria-hidden="true" />
              Open approval queue ({summary.pending_recommendations})
            </Link>
          </>
        }
      />

      {/* Top Summary Metrics */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card accent="blue" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Active investigations
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.blue.iconBox}`}
              >
                <FileSearch className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-primary-dark">
              <MotionCountUp value={summary.active_investigations} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Open and outdated investigation briefs awaiting completion
          </CardContent>
        </Card>

        <Card accent="coral" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                High-priority investigations
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.coral.iconBox}`}
              >
                <ShieldAlert className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-coral-dark">
              <MotionCountUp value={summary.high_priority_investigations} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            High and critical severity briefs prioritized for triage
          </CardContent>
        </Card>

        <Card accent="amber" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Pending recommendations
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.amber.iconBox}`}
              >
                <Clock3 className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-amber-dark">
              <MotionCountUp value={summary.pending_recommendations} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {pluralCount(summary.draft_recommendations, "draft proposal")} awaiting submission
          </CardContent>
        </Card>

        <Card accent="teal" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Reviewed investigations
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.teal.iconBox}`}
              >
                <CheckCircle2 className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-teal-dark">
              <MotionCountUp value={summary.reviewed_investigations} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Briefs with completed human approval decisions
          </CardContent>
        </Card>
      </section>

      {/* Investigation Creator Bar */}
      <Card accent="blue">
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="size-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                Generate new investigation brief
              </CardTitle>
              <CardDescription>
                Select an existing incident, a potential campaign from Threat Graph, or a custom incident group. Evidence is loaded strictly on the backend.
              </CardDescription>
            </div>
            <Link
              href="/app/threat-graph"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Network className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Open Threat graph
            </Link>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <form onSubmit={handleGenerateBrief} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-12">
              <div className="space-y-1.5 lg:col-span-4">
                <Label htmlFor="source-mode-select" className="text-xs">
                  Investigation source
                </Label>
                <ControlledSelect
                  id="source-mode-select"
                  placeholder="Choose investigation source"
                  value={sourceType}
                  options={SOURCE_MODE_OPTIONS}
                  onChange={(val) => setSourceType(val as InvestigationSourceType)}
                />
              </div>

              {sourceType === "campaign" && (
                <div className="space-y-1.5 lg:col-span-5">
                  <Label htmlFor="campaign-select" className="text-xs">
                    Potential campaign (from Threat Graph M4)
                  </Label>
                  {campaignSelectOptions.length > 0 ? (
                    <ControlledSelect
                      id="campaign-select"
                      placeholder="Select a detected potential campaign"
                      value={selectedCampaignId}
                      options={campaignSelectOptions}
                      onChange={setSelectedCampaignId}
                    />
                  ) : (
                    <p className="rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
                      No potential campaigns detected yet in this window. Use an individual incident instead.
                    </p>
                  )}
                </div>
              )}

              {sourceType === "incident" && (
                <div className="space-y-1.5 lg:col-span-5">
                  <Label htmlFor="incident-select" className="text-xs">
                    Authorized institution incident
                  </Label>
                  {incidentSelectOptions.length > 0 ? (
                    <ControlledSelect
                      id="incident-select"
                      placeholder="Select incident to investigate"
                      value={selectedIncidentId}
                      options={incidentSelectOptions}
                      onChange={setSelectedIncidentId}
                    />
                  ) : (
                    <p className="rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
                      No incidents recorded in this institution yet.
                    </p>
                  )}
                </div>
              )}

              {sourceType === "incident_set" && (
                <div className="space-y-1.5 lg:col-span-5">
                  <Label className="text-xs">
                    Select related incidents ({selectedMultiIds.length} chosen)
                  </Label>
                  <div className="max-h-32 overflow-y-auto rounded-md border border-border bg-background p-2 text-xs">
                    {incidents.slice(0, 12).map((inc) => (
                      <label
                        key={inc.id}
                        className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-accent"
                      >
                        <input
                          type="checkbox"
                          checked={selectedMultiIds.includes(inc.id)}
                          onChange={() => toggleMultiIncident(inc.id)}
                        />
                        <span className="font-mono font-semibold text-foreground">
                          {inc.reference}
                        </span>
                        <span className="truncate text-muted-foreground">
                          {inc.type.replace("_", " ")} · {inc.severity}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col justify-end gap-2 lg:col-span-3">
                {detail?.external_ai_eligibility?.permitted ? (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={allowExternalAi}
                      onChange={(e) => setAllowExternalAi(e.target.checked)}
                    />
                    <span>Optional redacted Gemini synthesis</span>
                  </label>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    Mode: Local evidence analysis ({detail?.external_ai_eligibility?.reason ?? "privacy & workspace isolation active"})
                  </span>
                )}
                <Button type="submit" disabled={creating} className="w-full">
                  <Sparkles className="size-4" strokeWidth={1.6} aria-hidden="true" />
                  {creating ? "Generating brief..." : "Generate investigation brief"}
                </Button>
              </div>
            </div>

            <MotionFeedbackBanner show={Boolean(actionError)} tone="danger">
              {actionError}
            </MotionFeedbackBanner>
            <MotionFeedbackBanner show={Boolean(actionSuccess)} tone="success">
              {actionSuccess}
            </MotionFeedbackBanner>
          </form>
        </CardContent>
      </Card>

      {/* Mobile History Drawer Toggle */}
      <div className="flex items-center justify-between gap-2 lg:hidden">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setMobileHistoryOpen(true)}
        >
          <ListFilter className="size-4" strokeWidth={1.6} aria-hidden="true" />
          Investigation history ({investigations.length})
        </Button>
        {detail && (
          <span className="font-mono text-xs text-muted-foreground">
            Viewing {detail.reference} v{detail.version}
          </span>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="grid gap-6 lg:grid-cols-[330px_1fr] lg:items-start">
        {/* Desktop History Sidebar */}
        <aside className="hidden lg:block" aria-label="Investigation history sidebar">
          <Card>
            <CardHeader className="border-b border-border py-3.5">
              <CardTitle className="text-sm">
                Investigation history ({investigations.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Ordered by priority and recency
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[75vh] overflow-y-auto pt-4">
              {historySidebarBody}
            </CardContent>
          </Card>
        </aside>

        {/* Main Investigation Area */}
        <main className="min-w-0 space-y-6">
          {detailLoading ? (
            <TableRowsSkeleton rows={6} />
          ) : !detail ? (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="font-serif text-lg font-semibold text-foreground">
                  No investigation selected yet
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choose an existing brief on the left or generate one above from a campaign or incident report.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Stale Evidence Warning Banner */}
              {detail.is_outdated && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning-subtle/70 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-foreground">
                        Supporting evidence has changed since version {detail.version} was prepared
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {detail.outdated_reason || "Incident records or correlated indicators updated."} Regenerate to refresh scores and submit new recommendations for review.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    disabled={regenerating}
                    onClick={() => void handleRegenerate()}
                  >
                    <RefreshCw
                      className={cn(
                        "size-3.5",
                        regenerating && "animate-spin motion-reduce:animate-none",
                      )}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    {regenerating ? "Regenerating..." : "Regenerate brief"}
                  </Button>
                </div>
              )}

              {/* Brief Overview Card */}
              <Card accent="blue">
                <CardHeader className="border-b border-border">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {detail.reference}
                        </span>
                        <Badge variant="outline">Version {detail.version}</Badge>
                        <InvestigationPriorityBadge priority={detail.priority} />
                        <InvestigationReviewStatusBadge
                          status={detail.review_status}
                          isOutdated={detail.is_outdated}
                        />
                        <Badge variant="teal">{detail.analysis_method}</Badge>
                      </div>
                      <h2 className="mt-2 font-serif text-xl font-semibold text-foreground">
                        {detail.title}
                      </h2>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Generated {formatPortalDateTime(detail.updated_at)} · Source:{" "}
                        {detail.source_type.replace("_", " ")} ({pluralCount(detail.source_incident_references.length, "incident")}) · Model basis: {detail.model_version}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {detail.version_history.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowVersionHistory((v) => !v)}
                        >
                          <History className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                          {showVersionHistory
                            ? "Hide previous versions"
                            : `Prior versions (${detail.version_history.length})`}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={regenerating}
                        onClick={() => void handleRegenerate()}
                      >
                        <RefreshCw
                          className={cn(
                            "size-3.5",
                            regenerating && "animate-spin motion-reduce:animate-none",
                          )}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        {regenerating ? "Regenerating..." : "Regenerate brief"}
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-5 pt-5">
                  {showVersionHistory && detail.version_history.length > 0 && (
                    <div className="rounded-md border border-border bg-sky-100/40 p-3.5 text-xs">
                      <p className="font-semibold text-foreground">
                        Preserved previous versions
                      </p>
                      <div className="mt-2 space-y-2">
                        {detail.version_history.map((snap) => (
                          <div
                            key={snap.version}
                            className="rounded border border-border bg-surface p-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">
                                Version {snap.version} · {snap.analysis_method}
                              </span>
                              <span className="text-muted-foreground">
                                {formatPortalDateTime(snap.generated_at)}
                              </span>
                            </div>
                            <p className="mt-1 text-muted-foreground">
                              {snap.executive_summary}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Advisory notice */}
                  <div className="rounded-md border border-border bg-sky-100/60 px-3.5 py-2.5 text-xs text-muted-foreground">
                    {detail.advisory_notice}
                  </div>

                  {/* Executive Summary */}
                  <div>
                    <h3 className="text-xs font-semibold text-muted-foreground">
                      Executive summary
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-foreground">
                      {detail.executive_summary}
                    </p>
                  </div>

                  {/* Priority Explanation & ML Scores */}
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-md border border-border bg-background p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          Why this priority?
                        </span>
                        <span className="font-mono text-xs font-semibold text-primary">
                          Triage score: {detail.priority_score} / 100
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        {detail.why_this_priority}
                      </p>
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        Priority rubric summarizes severity, ML scores, spread, and recency; it is not a verified probability of compromise.
                      </p>
                    </div>

                    <div className="rounded-md border border-border bg-background p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          Existing ML risk scores
                        </span>
                        <Badge variant={clsVis.badgeVariant}>{clsVis.label}</Badge>
                      </div>
                      <p className="mt-2 text-lg font-semibold text-foreground">
                        {mlOverview?.highest_risk_score !== null &&
                        mlOverview?.highest_risk_score !== undefined
                          ? `Highest: ${mlOverview.highest_risk_score} / 100`
                          : "Pending score"}
                        {mlOverview?.average_risk_score !== null &&
                          mlOverview?.average_risk_score !== undefined && (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">
                              (Avg {mlOverview.average_risk_score})
                            </span>
                          )}
                      </p>
                      {typeof mlOverview?.highest_risk_score === "number" && (
                        <div className="mt-2">
                          <MotionProgressBar
                            percent={mlOverview.highest_risk_score}
                            barClassName={clsVis.barClassName}
                          />
                        </div>
                      )}
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        {mlOverview?.scored_incident_count ?? 0} of {mlOverview?.total_incident_count ?? 0} source reports scored by CampusGuard classifiers.
                      </p>
                    </div>
                  </div>

                  {/* Scope Metadata Grid */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-md border border-border bg-background p-3 text-xs">
                      <span className="text-muted-foreground">Affected departments</span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {detail.affected_departments.length === 0 ? (
                          <span className="font-medium text-foreground">None listed</span>
                        ) : (
                          detail.affected_departments.map((dept) => (
                            <Badge key={dept} variant="teal">
                              {dept}
                            </Badge>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="rounded-md border border-border bg-background p-3 text-xs">
                      <span className="text-muted-foreground">Reporting window</span>
                      <p className="mt-1.5 font-medium text-foreground">
                        {detail.reporting_window_start
                          ? formatPortalDateTime(detail.reporting_window_start)
                          : "—"}
                      </p>
                      <p className="text-muted-foreground">
                        to{" "}
                        {detail.reporting_window_end
                          ? formatPortalDateTime(detail.reporting_window_end)
                          : "—"}
                      </p>
                    </div>

                    <div className="rounded-md border border-border bg-background p-3 text-xs">
                      <span className="text-muted-foreground">Shared reported indicators</span>
                      {detail.shared_indicators.length === 0 ? (
                        <p className="mt-1.5 font-medium text-foreground">
                          No external domain/URL shared
                        </p>
                      ) : (
                        <div className="mt-1.5 space-y-1">
                          {detail.shared_indicators.slice(0, 3).map((ind) => (
                            <SafeUrlDisplay key={ind} url={ind} />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Strictly Separated Evidence Sections */}
              <Card>
                <CardHeader className="border-b border-border">
                  <CardTitle className="text-base">
                    Evidence breakdown (observed facts vs. ML vs. inferred correlation)
                  </CardTitle>
                  <CardDescription>
                    Observed facts, automated classifier scores, and heuristic graph relationships are kept separated for transparent verification.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-4">
                  <EvidenceSection
                    title="1. Observed facts"
                    subtitle="Direct metadata, severities, and redacted artifacts from authorized incident rows"
                    items={detail.observed_facts}
                    emptyText="No observed incident records attached."
                  />
                  <EvidenceSection
                    title="2. Machine learning classifications"
                    subtitle="Advisory risk estimates from trained CampusGuard URL and message classifiers"
                    items={detail.ml_classifications}
                    emptyText="No ML classifications recorded."
                  />
                  <EvidenceSection
                    title="3. Inferred relationships and correlation indicators"
                    subtitle="Deterministic heuristic links derived from M4 Threat Graph (never confirmed attribution)"
                    items={[
                      ...detail.inferred_relationships,
                      ...detail.correlation_indicators,
                    ]}
                    emptyText="No cross-incident correlation links observed."
                  />

                  {/* Related Incidents Table */}
                  <div className="rounded-lg border border-border bg-background p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">
                          Related incidents timeline ({detail.related_incidents.length})
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Open individual incident records for raw administrative review
                        </p>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {detail.related_incidents.map((rel) => (
                        <div
                          key={rel.id}
                          className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-semibold text-foreground">
                                {rel.reference}
                              </span>
                              <TypeBadge type={rel.type} />
                              <SeverityBadge severity={rel.severity} />
                              <StatusBadge status={rel.status} />
                              {rel.ai_risk_score !== null && (
                                <Badge variant="outline">
                                  ML risk {rel.ai_risk_score}/100
                                </Badge>
                              )}
                            </div>
                            <p className="text-muted-foreground">
                              {rel.relationship_summary} · {rel.department_name || "Unassigned"} ·{" "}
                              {formatPortalDateTime(rel.created_at)}
                            </p>
                          </div>
                          <Link
                            href={`/app/incidents/${rel.id}`}
                            className={buttonVariants({ variant: "outline", size: "sm" })}
                          >
                            Inspect incident
                            <ExternalLink className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                          </Link>
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Potential Impact, False Positives & Uncertainty */}
              <div className="grid gap-4 md:grid-cols-2">
                <Card accent="amber">
                  <CardHeader>
                    <CardTitle className="text-base">Potential impact</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm text-foreground">
                    <p className="leading-relaxed">{detail.potential_impact}</p>
                    <div className="border-t border-border pt-3">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Possible false-positive explanations
                      </p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                        {detail.possible_false_positives.map((fp, i) => (
                          <li key={i}>{fp}</li>
                        ))}
                      </ul>
                    </div>
                  </CardContent>
                </Card>

                <Card accent="teal">
                  <CardHeader>
                    <CardTitle className="text-base">
                      Uncertainty and limitations
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm text-foreground">
                    <p className="leading-relaxed">{detail.uncertainty_limitations}</p>
                    <div className="rounded-md border border-border bg-background p-3 text-xs text-muted-foreground">
                      <p className="font-semibold text-foreground">
                        Analysis generation method
                      </p>
                      <p className="mt-1">{detail.analysis_method}</p>
                      <p className="mt-1">{detail.external_ai_eligibility.reason}</p>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Recommendation Area */}
              <Card accent="violet">
                <CardHeader className="border-b border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">
                        Recommended defensive actions ({detail.recommendations.length})
                      </CardTitle>
                      <CardDescription>
                        Review suggested advisory actions, select items for human authorization, and submit them to the Approval Queue. No external actions run automatically.
                      </CardDescription>
                    </div>
                    <Link
                      href="/app/approvals"
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      Open approval queue
                      <ExternalLink className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                    </Link>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 pt-4">
                  <div className="space-y-3">
                    {detail.recommendations.map((rec) => {
                      const canSelect =
                        (rec.approval_status === "draft" ||
                          rec.approval_status === "revision_requested") &&
                        !detail.is_outdated;
                      const isChecked = checkedRecIds.includes(rec.id);
                      return (
                        <div
                          key={rec.id}
                          className={cn(
                            "rounded-lg border p-4 transition-colors",
                            isChecked && canSelect
                              ? "border-primary/50 bg-primary-tint/30"
                              : "border-border bg-background",
                          )}
                        >
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <label className="flex items-start gap-2.5">
                              {canSelect && (
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() =>
                                    toggleRecommendationSelection(rec.id)
                                  }
                                  aria-label={`Select ${rec.title}`}
                                  className="mt-1"
                                />
                              )}
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-primary">
                                    {rec.reference}
                                  </span>
                                  <span className="text-sm font-semibold text-foreground">
                                    {rec.title}
                                  </span>
                                </div>
                                <p className="text-xs leading-relaxed text-muted-foreground">
                                  {rec.explanation}
                                </p>
                              </div>
                            </label>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <InvestigationPriorityBadge
                                priority={rec.suggested_priority}
                              />
                              <RecommendationStatusBadge
                                status={rec.approval_status}
                              />
                            </div>
                          </div>

                          <div className="mt-3 grid gap-2 border-t border-border pt-3 text-xs sm:grid-cols-2">
                            <div>
                              <span className="font-medium text-foreground">
                                Expected benefit:{" "}
                              </span>
                              <span className="text-muted-foreground">
                                {rec.expected_benefit}
                              </span>
                            </div>
                            <div>
                              <span className="font-medium text-foreground">
                                Limitations:{" "}
                              </span>
                              <span className="text-muted-foreground">
                                {rec.limitations}
                              </span>
                            </div>
                          </div>

                          {rec.supporting_evidence_refs.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] text-muted-foreground">
                                Supporting evidence:
                              </span>
                              {rec.supporting_evidence_refs.map((ref) => (
                                <Badge key={ref} variant="outline">
                                  {ref}
                                </Badge>
                              ))}
                            </div>
                          )}

                          {rec.latest_decision_reason && (
                            <p className="mt-2 rounded bg-surface px-2.5 py-1.5 text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground">
                                Latest decision note ({rec.decided_by_name ?? "Admin"}):
                              </span>{" "}
                              {rec.latest_decision_reason}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {submittableRecs.length > 0 && !detail.is_outdated && (
                    <div className="flex flex-col gap-3 rounded-lg border border-border bg-sky-100/40 p-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="rec-submit-note" className="text-xs">
                          Submission note for approval reviewer (optional)
                        </Label>
                        <Input
                          id="rec-submit-note"
                          maxLength={500}
                          placeholder="Add brief context explaining why these defensive actions should be reviewed..."
                          value={submissionNote}
                          onChange={(e) => setSubmissionNote(e.target.value)}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          {pluralCount(checkedRecIds.length, "recommendation")} selected for queue submission.
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href="/app/approvals"
                            className={buttonVariants({ variant: "outline" })}
                          >
                            Open approval queue
                          </Link>
                          <Button
                            type="button"
                            disabled={submittingRecs || checkedRecIds.length === 0}
                            onClick={() => void handleSubmitForApproval()}
                          >
                            <CheckSquare
                              className="size-4"
                              strokeWidth={1.6}
                              aria-hidden="true"
                            />
                            {submittingRecs
                              ? "Submitting..."
                              : "Submit for approval"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </main>
      </div>

      {/* Mobile History Drawer */}
      {mobileHistoryOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Investigation history drawer"
        >
          <button
            type="button"
            aria-label="Close history drawer"
            className="fixed inset-0 bg-ink/30"
            onClick={() => setMobileHistoryOpen(false)}
          />
          <div className="fixed inset-x-0 bottom-0 flex max-h-[82vh] flex-col rounded-t-xl border-t border-border bg-surface shadow-lg">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="text-sm font-semibold text-foreground">
                Investigation history ({investigations.length})
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Close history drawer"
                onClick={() => setMobileHistoryOpen(false)}
              >
                <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
              </Button>
            </div>
            <div className="overflow-y-auto p-4">{historySidebarBody}</div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AiAnalystPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <Suspense fallback={<CardGridSkeleton count={4} />}>
        <AiAnalystContent />
      </Suspense>
    </RoleGuard>
  );
}
