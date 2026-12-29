"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Network,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "cn";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import {
  InvestigationPriorityBadge,
  RecommendationStatusBadge,
} from "@/components/app/ai-analyst/priority-badges";
import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  PortalErrorState,
  TableRowsSkeleton,
  formatPortalDateTime,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import {
  MotionCountUp,
  MotionFeedbackBanner,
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
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatApiError } from "@/lib/api/error-messages";
import {
  approveRecommendation,
  listApprovals,
  rejectRecommendation,
  requestRecommendationRevision,
  type ApprovalDecisionAction,
  type ApprovalQueueCounts,
  type ApprovalQueueItem,
  type ApprovalQueueTab,
  type InvestigationPriority,
} from "@/lib/api/investigations";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { TONE_CLASSES } from "@/lib/motion";

const TAB_ITEMS: Array<{ key: ApprovalQueueTab; label: string }> = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "revision_requested", label: "Revision requested" },
  { key: "all", label: "All decisions" },
];

const PRIORITY_OPTIONS: SelectOption[] = [
  { value: "all", label: "All priorities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const ACTION_MODAL_COPY: Record<
  ApprovalDecisionAction,
  { title: string; confirmLabel: string; requireReason: boolean; description: string }
> = {
  approve: {
    title: "Confirm advisory recommendation approval",
    confirmLabel: "Confirm approval",
    requireReason: false,
    description:
      "Approving records human administrator authorization in CampusGuard. It does not automatically block network traffic, change user passwords, or send external emails.",
  },
  reject: {
    title: "Confirm recommendation rejection",
    confirmLabel: "Confirm rejection",
    requireReason: true,
    description:
      "Provide a clear administrative reason explaining why this proposed recommendation is rejected. Both the decision and rationale are written to the immutable audit log.",
  },
  request_revision: {
    title: "Request revision on recommendation",
    confirmLabel: "Confirm revision request",
    requireReason: true,
    description:
      "Return this recommendation to the AI Security Analyst workspace so updated evidence or rationale can be prepared before approval.",
  },
};

function ApprovalsContent() {
  const searchParams = useSearchParams();
  const wakeState = useBackendReadiness();

  const initialTabParam = searchParams.get("status");
  const initialTab: ApprovalQueueTab =
    initialTabParam === "approved" ||
    initialTabParam === "rejected" ||
    initialTabParam === "revision_requested" ||
    initialTabParam === "all"
      ? initialTabParam
      : "pending";

  const [activeTab, setActiveTab] = useState<ApprovalQueueTab>(initialTab);
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const [items, setItems] = useState<ApprovalQueueItem[]>([]);
  const [counts, setCounts] = useState<ApprovalQueueCounts>({
    pending: 0,
    approved: 0,
    rejected: 0,
    revision_requested: 0,
    all: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Modal state
  const [pendingDecision, setPendingDecision] = useState<{
    item: ApprovalQueueItem;
    action: ApprovalDecisionAction;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [decisionSubmitting, setDecisionSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const fetchQueueSnapshot = useCallback(
    async (signal?: AbortSignal) => {
      return fetchWithColdStartRecovery(
        () =>
          listApprovals(
            {
              status: activeTab,
              priority:
                priorityFilter !== "all"
                  ? (priorityFilter as InvestigationPriority)
                  : undefined,
              search: appliedSearch.trim() || undefined,
              limit: 40,
              offset: 0,
            },
            signal,
          ),
        { signal },
      );
    },
    [activeTab, priorityFilter, appliedSearch],
  );

  const loadQueue = useCallback(
    async (signal?: AbortSignal) => {
      const res = await fetchQueueSnapshot(signal);
      setItems(res.items);
      setCounts(res.counts);
      setError(null);
    },
    [fetchQueueSnapshot],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchQueueSnapshot(controller.signal)
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setCounts(res.counts);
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
  }, [fetchQueueSnapshot]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    setFeedbackError(null);
    try {
      await loadQueue();
    } catch (err) {
      setFeedbackError(formatApiError(err, "Unable to refresh approval queue."));
    } finally {
      setRefreshing(false);
    }
  };

  const openDecisionModal = (
    item: ApprovalQueueItem,
    action: ApprovalDecisionAction,
  ) => {
    setModalError(null);
    setDecisionReason("");
    setPendingDecision({ item, action });
  };

  const handleConfirmDecision = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!pendingDecision || decisionSubmitting) return;

    const { item, action } = pendingDecision;
    const meta = ACTION_MODAL_COPY[action];
    const trimmedReason = decisionReason.trim();
    if (meta.requireReason && trimmedReason.length < 5) {
      setModalError("Enter a clear explanation of at least 5 characters.");
      return;
    }

    setModalError(null);
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setDecisionSubmitting(true);

    try {
      const basePayload = {
        confirm: true,
        expected_decision_version: item.decision_version,
      };
      if (action === "approve") {
        await approveRecommendation(item.id, {
          ...basePayload,
          reason: trimmedReason || undefined,
        });
        setFeedbackSuccess(
          `Recorded approval authorization for ${item.reference} (${item.title}).`,
        );
      } else if (action === "reject") {
        await rejectRecommendation(item.id, {
          ...basePayload,
          reason: trimmedReason,
        });
        setFeedbackSuccess(
          `Rejected recommendation ${item.reference} and logged rationale to Audit Logs.`,
        );
      } else {
        await requestRecommendationRevision(item.id, {
          ...basePayload,
          reason: trimmedReason,
        });
        setFeedbackSuccess(
          `Requested revision for ${item.reference} and notified investigation history.`,
        );
      }
      setPendingDecision(null);
      setDecisionReason("");
      await loadQueue();
    } catch (err) {
      setModalError(
        formatApiError(err, "Unable to record your review decision."),
      );
    } finally {
      setDecisionSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <BackendStartupBanner
          wakeState={wakeState}
          showImmediately={false}
          onRetry={() => {
            void retryBackendConnection().then((ok) => {
              if (ok) void loadQueue();
            });
          }}
        />
        <div className="skeleton-shimmer h-16 rounded-md" />
        <CardGridSkeleton count={3} />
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
          void loadQueue().finally(() => setLoading(false));
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Human approval queue"
        description="Review AI-suggested defensive actions, inspect supporting evidence, and record explicit administrator decisions."
        badge="Human-in-the-loop gate"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={refreshing}
              onClick={() => void handleManualRefresh()}
            >
              <RefreshCw
                className={cn(
                  "size-4",
                  refreshing && "animate-spin motion-reduce:animate-none",
                )}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              Refresh
            </Button>
            <Link
              href="/app/ai-analyst"
              className={buttonVariants({ variant: "default" })}
            >
              <Bot className="size-4" strokeWidth={1.6} aria-hidden="true" />
              Open AI analyst
            </Link>
          </>
        }
      />

      {/* Queue Overview Metrics */}
      <section className="grid gap-4 sm:grid-cols-3">
        <Card accent="amber" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">Pending review</CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.amber.iconBox}`}
              >
                <Clock3 className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-amber-dark">
              <MotionCountUp value={counts.pending} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Advisory responses awaiting explicit administrator decision
          </CardContent>
        </Card>

        <Card accent="teal" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">Approved authorizations</CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.teal.iconBox}`}
              >
                <CheckCircle2 className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-teal-dark">
              <MotionCountUp value={counts.approved} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Recorded human authorizations (never auto-executed in M5)
          </CardContent>
        </Card>

        <Card accent="coral" interactive>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-xs">
                Rejected or revision requested
              </CardDescription>
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-md ${TONE_CLASSES.coral.iconBox}`}
              >
                <XCircle className="size-4" strokeWidth={1.75} />
              </span>
            </div>
            <p className="text-3xl font-normal tracking-tight text-coral-dark">
              <MotionCountUp value={counts.rejected + counts.revision_requested} />
            </p>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {counts.rejected} rejected · {counts.revision_requested} revision requested
          </CardContent>
        </Card>
      </section>

      <MotionFeedbackBanner show={Boolean(feedbackError)} tone="danger">
        {feedbackError}
      </MotionFeedbackBanner>
      <MotionFeedbackBanner show={Boolean(feedbackSuccess)} tone="success">
        {feedbackSuccess}
      </MotionFeedbackBanner>

      {/* Tabs and Filters */}
      <Card>
        <CardContent className="space-y-4 pt-5">
          <div
            role="tablist"
            aria-label="Approval recommendation status"
            className="flex flex-wrap gap-2 border-b border-border pb-3"
          >
            {TAB_ITEMS.map((tab) => {
              const active = activeTab === tab.key;
              const badgeCount = counts[tab.key];
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-accent",
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[11px]",
                      active
                        ? "bg-surface/20 text-primary-foreground"
                        : "bg-sky-100 text-primary-dark",
                    )}
                  >
                    {badgeCount}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_220px]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedSearch(searchInput.trim());
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <Input
                  aria-label="Search approval recommendations"
                  placeholder="Search REC/INV reference or action title..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Button type="submit" variant="outline">
                Search
              </Button>
            </form>

            <ControlledSelect
              id="approval-priority-filter"
              placeholder="All priorities"
              value={priorityFilter}
              options={PRIORITY_OPTIONS}
              onChange={setPriorityFilter}
            />
          </div>
        </CardContent>
      </Card>

      {/* Queue Items */}
      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="font-serif text-lg font-semibold text-foreground">
              No recommendations in {TAB_ITEMS.find((t) => t.key === activeTab)?.label.toLowerCase()}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Open the AI Security Analyst to review an investigation and submit recommended defensive actions for approval.
            </p>
            <div className="mt-4 flex justify-center">
              <Link
                href="/app/ai-analyst"
                className={buttonVariants({ variant: "default" })}
              >
                Open AI analyst
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const firstIncidentId = item.source_incident_ids[0];
            return (
              <Card
                key={item.id}
                accent={
                  item.approval_status === "pending"
                    ? "amber"
                    : item.approval_status === "approved"
                      ? "teal"
                      : "coral"
                }
              >
                <CardHeader className="border-b border-border pb-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {item.reference}
                        </span>
                        <Badge variant="outline">
                          {item.investigation_reference} · v{item.investigation_version}
                        </Badge>
                        <InvestigationPriorityBadge priority={item.suggested_priority} />
                        <RecommendationStatusBadge status={item.approval_status} />
                        <Badge variant="secondary">Advisory only</Badge>
                      </div>
                      <h2 className="font-serif text-lg font-semibold text-foreground">
                        {item.title}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        From investigation: {item.investigation_title} · Created{" "}
                        {formatPortalDateTime(item.created_at)}
                        {item.submitted_at
                          ? ` · Submitted ${formatPortalDateTime(item.submitted_at)}`
                          : ""}
                      </p>
                    </div>

                    {item.approval_status === "pending" && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          disabled={item.requires_new_review}
                          onClick={() => openDecisionModal(item, "approve")}
                        >
                          <CheckCircle2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openDecisionModal(item, "request_revision")}
                        >
                          <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                          Request revision
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => openDecisionModal(item, "reject")}
                        >
                          <XCircle className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 pt-4">
                  {item.requires_new_review && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning-subtle/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <AlertTriangle
                          className="size-4 shrink-0 text-warning"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="font-medium text-foreground">
                          Supporting evidence changed since version {item.investigation_version}. Regenerate the investigation brief before approving.
                        </span>
                      </div>
                      <Link
                        href={`/app/ai-analyst?investigation=${encodeURIComponent(item.investigation_id)}`}
                        className="font-semibold text-primary hover:underline"
                      >
                        Open brief to regenerate
                      </Link>
                    </div>
                  )}

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2 rounded-md border border-border bg-background p-3.5 text-xs">
                      <p className="font-semibold text-foreground">
                        Proposed defensive response
                      </p>
                      <p className="leading-relaxed text-foreground">
                        {item.explanation}
                      </p>
                      <p className="pt-1 text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          Expected benefit:{" "}
                        </span>
                        {item.expected_benefit}
                      </p>
                      <p className="text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          Limitations:{" "}
                        </span>
                        {item.limitations}
                      </p>
                    </div>

                    <div className="space-y-2 rounded-md border border-border bg-background p-3.5 text-xs">
                      <p className="font-semibold text-foreground">
                        Supporting evidence summary
                      </p>
                      <p className="leading-relaxed text-muted-foreground">
                        {item.evidence_summary}
                      </p>
                      {item.affected_departments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-muted-foreground">Departments:</span>
                          {item.affected_departments.map((dept) => (
                            <Badge key={dept} variant="teal">
                              {dept}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {item.supporting_evidence_refs.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-muted-foreground">Evidence refs:</span>
                          {item.supporting_evidence_refs.map((ref) => (
                            <Badge key={ref} variant="outline">
                              {ref}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {item.submission_note && (
                        <p className="rounded border border-border bg-surface p-2 text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            Submitter note ({item.submitted_by_name ?? "Admin"}):
                          </span>{" "}
                          {item.submission_note}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Review History */}
                  {item.review_history.length > 0 && (
                    <div className="rounded-md border border-border bg-background p-3.5 text-xs">
                      <p className="mb-2 font-semibold text-foreground">
                        Review decision history ({item.review_history.length})
                      </p>
                      <div className="space-y-2">
                        {item.review_history.map((hist) => (
                          <div
                            key={hist.id}
                            className="flex flex-col gap-1 rounded border border-border bg-surface p-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div>
                              <span className="font-semibold text-foreground">
                                {hist.reviewer_name}
                              </span>{" "}
                              recorded{" "}
                              <span className="font-semibold text-foreground">
                                {hist.new_status.replace("_", " ")}
                              </span>{" "}
                              (v{hist.investigation_version} · seq #{hist.decision_seq})
                              {hist.reason && (
                                <p className="mt-0.5 text-muted-foreground">
                                  Rationale: {hist.reason}
                                </p>
                              )}
                            </div>
                            <span className="text-[11px] text-muted-foreground shrink-0">
                              {formatPortalDateTime(hist.created_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Cross-Module Navigation Links */}
                  <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3 text-xs">
                    <Link
                      href={`/app/ai-analyst?investigation=${encodeURIComponent(item.investigation_id)}`}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <Bot className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      View investigation brief
                    </Link>
                    {firstIncidentId && (
                      <Link
                        href={`/app/incidents/${firstIncidentId}`}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        <ShieldAlert className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                        Original incident ({item.source_incident_references[0] ?? "detail"})
                      </Link>
                    )}
                    <Link
                      href="/app/threat-graph"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <Network className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      Threat graph
                    </Link>
                    <Link
                      href="/app/audit-logs"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <ScrollText className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      Audit history
                      <ExternalLink className="size-3" strokeWidth={1.6} aria-hidden="true" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Explicit Confirmation Modal */}
      {pendingDecision && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="approval-modal-title"
        >
          <button
            type="button"
            aria-label="Close confirmation dialog"
            className="fixed inset-0 bg-ink/35"
            onClick={() => !decisionSubmitting && setPendingDecision(null)}
          />
          <div className="relative z-10 w-full max-w-lg rounded-lg border border-border bg-surface p-5 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-semibold text-primary">
                  {pendingDecision.item.reference} ·{" "}
                  {pendingDecision.item.investigation_reference}
                </p>
                <h3
                  id="approval-modal-title"
                  className="mt-1 font-serif text-lg font-semibold text-foreground"
                >
                  {ACTION_MODAL_COPY[pendingDecision.action].title}
                </h3>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Close confirmation dialog"
                disabled={decisionSubmitting}
                onClick={() => setPendingDecision(null)}
              >
                <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
              </Button>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {ACTION_MODAL_COPY[pendingDecision.action].description}
            </p>

            <div className="mt-3 rounded-md border border-border bg-background p-3 text-xs">
              <p className="font-semibold text-foreground">
                {pendingDecision.item.title}
              </p>
              <p className="mt-1 text-muted-foreground">
                {pendingDecision.item.explanation}
              </p>
            </div>

            <form onSubmit={handleConfirmDecision} className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="decision-reason-input" className="text-xs">
                  Reviewer reason{" "}
                  {ACTION_MODAL_COPY[pendingDecision.action].requireReason
                    ? "(required)"
                    : "(optional)"}
                </Label>
                <textarea
                  id="decision-reason-input"
                  rows={3}
                  maxLength={1000}
                  required={ACTION_MODAL_COPY[pendingDecision.action].requireReason}
                  placeholder={
                    ACTION_MODAL_COPY[pendingDecision.action].requireReason
                      ? "Explain why this recommendation is rejected or needs revision (at least 5 characters)..."
                      : "Optional rationale for the administrative audit record..."
                  }
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                  className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/35"
                />
              </div>

              <MotionFeedbackBanner show={Boolean(modalError)} tone="danger">
                {modalError}
              </MotionFeedbackBanner>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={decisionSubmitting}
                  onClick={() => setPendingDecision(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={
                    pendingDecision.action === "reject"
                      ? "destructive"
                      : "default"
                  }
                  disabled={decisionSubmitting}
                >
                  {decisionSubmitting
                    ? "Recording decision..."
                    : ACTION_MODAL_COPY[pendingDecision.action].confirmLabel}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ApprovalsPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <Suspense fallback={<CardGridSkeleton count={3} />}>
        <ApprovalsContent />
      </Suspense>
    </RoleGuard>
  );
}
