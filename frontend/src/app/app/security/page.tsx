"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw, ShieldCheck } from "lucide-react";
import { cn } from "cn";

import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import {
  ControlledSelect,
  type SelectOption,
} from "@/components/register/form-controls";
import {
  MotionCountUp,
  MotionFeedbackBanner,
  MotionProgressBar,
  MotionTableRow,
} from "@/components/motion/primitives";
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
import { formatApiError } from "@/lib/api/error-messages";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import {
  getScanModelInfo,
  type ModelInfoResponse,
  type ModelMetricBlock,
} from "@/lib/api/scan";
import {
  getLoginAnomalySummary,
  listLoginAnomalies,
  type LoginAnomalyItem,
  type LoginAnomalySummaryResponse,
  reviewLoginAnomaly,
  runLoginAnomalyScan,
} from "@/lib/api/security";
import type { AnomalyStatus } from "@/lib/api/types";

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "open", label: "Open" },
  { value: "reviewed", label: "Reviewed" },
  { value: "dismissed", label: "Dismissed" },
];

const MIN_SCORE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Scores" },
  { value: "35", label: "Score 35+ (Advisory)" },
  { value: "70", label: "Score 70+ (Critical)" },
];

const ANOMALY_STATUS_VARIANTS: Record<
  AnomalyStatus,
  "warning" | "success" | "secondary"
> = {
  open: "warning",
  reviewed: "success",
  dismissed: "secondary",
};

const ANOMALY_STATUS_LABELS: Record<AnomalyStatus, string> = {
  open: "Open",
  reviewed: "Reviewed",
  dismissed: "Dismissed",
};

function formatMetricPct(value: number | undefined): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function ConfusionMatrixCard({
  title,
  block,
}: {
  title: string;
  block: ModelMetricBlock;
}) {
  const labels = block.labels_order ?? ["legitimate", "phishing"];
  const matrix = block.confusion_matrix ?? [];

  return (
    <div className="rounded-md border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {block.row_counts?.total !== undefined && (
          <span className="text-xs text-muted-foreground">
            {block.row_counts.total.toLocaleString()} rows (
            {(block.row_counts.test ?? 0).toLocaleString()} test)
          </span>
        )}
      </div>

      {block.dataset_name && (
        <p className="mt-1 text-xs text-muted-foreground">
          Dataset: {block.dataset_name}
        </p>
      )}

      <dl className="mt-3 grid grid-cols-4 gap-2 text-xs">
        <div className="rounded-md border border-border bg-surface p-2">
          <dt className="text-muted-foreground">Accuracy</dt>
          <dd className="mt-0.5 font-semibold text-foreground">
            {formatMetricPct(block.accuracy)}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-surface p-2">
          <dt className="text-muted-foreground">Precision</dt>
          <dd className="mt-0.5 font-semibold text-foreground">
            {formatMetricPct(block.precision)}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-surface p-2">
          <dt className="text-muted-foreground">Recall</dt>
          <dd className="mt-0.5 font-semibold text-foreground">
            {formatMetricPct(block.recall)}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-surface p-2">
          <dt className="text-muted-foreground">F1</dt>
          <dd className="mt-0.5 font-semibold text-foreground">
            {formatMetricPct(block.f1)}
          </dd>
        </div>
      </dl>

      {matrix.length >= 2 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-1.5 pr-2 text-left font-medium">
                  Actual \ Predicted
                </th>
                <th className="px-2 py-1.5 text-right font-medium capitalize">
                  {labels[0] ?? "legitimate"}
                </th>
                <th className="pl-2 py-1.5 text-right font-medium capitalize">
                  {labels[1] ?? "phishing"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="py-1.5 pr-2 font-medium capitalize text-foreground">
                  {labels[0] ?? "legitimate"}
                </td>
                <td className="px-2 py-1.5 text-right font-mono text-foreground">
                  {matrix[0]?.[0]?.toLocaleString() ?? "—"}
                </td>
                <td className="pl-2 py-1.5 text-right font-mono text-muted-foreground">
                  {matrix[0]?.[1]?.toLocaleString() ?? "—"}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pr-2 font-medium capitalize text-foreground">
                  {labels[1] ?? "phishing"}
                </td>
                <td className="px-2 py-1.5 text-right font-mono text-muted-foreground">
                  {matrix[1]?.[0]?.toLocaleString() ?? "—"}
                </td>
                <td className="pl-2 py-1.5 text-right font-mono text-foreground">
                  {matrix[1]?.[1]?.toLocaleString() ?? "—"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SecuritySignalsContent() {
  const limit = 20;

  const [statusFilter, setStatusFilter] = useState("all");
  const [minScoreFilter, setMinScoreFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [offset, setOffset] = useState(0);

  const [summary, setSummary] = useState<LoginAnomalySummaryResponse | null>(
    null,
  );
  const [highestScore30d, setHighestScore30d] = useState<number | null>(null);
  const [items, setItems] = useState<LoginAnomalyItem[]>([]);
  const [total, setTotal] = useState(0);

  const [modelInfo, setModelInfo] = useState<ModelInfoResponse | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [tableLoading, setTableLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [scanning, setScanning] = useState(false);
  const [scanToast, setScanToast] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const [selectedAnomaly, setSelectedAnomaly] =
    useState<LoginAnomalyItem | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewMessage, setReviewMessage] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const loadAnomaliesPage = useCallback(async () => {
    const res = await listLoginAnomalies({
      status:
        statusFilter !== "all" ? (statusFilter as AnomalyStatus) : undefined,
      min_score:
        minScoreFilter !== "all" ? Number(minScoreFilter) : undefined,
      date_from: dateFrom ? `${dateFrom}T00:00:00Z` : undefined,
      date_to: dateTo ? `${dateTo}T23:59:59Z` : undefined,
      limit,
      offset,
    });
    return res;
  }, [statusFilter, minScoreFilter, dateFrom, dateTo, offset]);

  const loadSummaryAndPeak = useCallback(async () => {
    const cutoff30 = new Date(
      Date.now() - 30 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const [sumRes, peakRes] = await Promise.all([
      getLoginAnomalySummary(30),
      listLoginAnomalies({ date_from: cutoff30, limit: 100, offset: 0 }),
    ]);
    const maxScore =
      peakRes.items.length > 0
        ? Math.max(...peakRes.items.map((row) => row.anomaly_score))
        : null;
    return { sumRes, maxScore };
  }, []);

  const refreshAll = useCallback(async () => {
    setTableLoading(true);
    try {
      const [pageRes, summaryData] = await fetchWithColdStartRecovery(() =>
        Promise.all([loadAnomaliesPage(), loadSummaryAndPeak()]),
      );
      setSummary(summaryData.sumRes);
      setHighestScore30d(summaryData.maxScore);
      setItems(pageRes.items);
      setTotal(pageRes.total);
      setError(null);
      setSelectedAnomaly((prev) => {
        if (!prev) return null;
        return pageRes.items.find((row) => row.id === prev.id) ?? prev;
      });
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        setError(err);
      }
    } finally {
      setLoading(false);
      setTableLoading(false);
    }
  }, [loadAnomaliesPage, loadSummaryAndPeak]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchWithColdStartRecovery(
      () => Promise.all([loadAnomaliesPage(), loadSummaryAndPeak()]),
      { signal: controller.signal },
    )
      .then(([pageRes, summaryData]) => {
        if (!active) return;
        setSummary(summaryData.sumRes);
        setHighestScore30d(summaryData.maxScore);
        setItems(pageRes.items);
        setTotal(pageRes.total);
        setError(null);
      })
      .catch((err) => {
        if (active && !(err instanceof Error && err.name === "AbortError")) {
          setError(err);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setTableLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadAnomaliesPage, loadSummaryAndPeak]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => getScanModelInfo(), {
      signal: controller.signal,
    })
      .then((info) => {
        if (active) {
          setModelInfo(info);
          setModelError(null);
        }
      })
      .catch((err) => {
        if (active && !(err instanceof Error && err.name === "AbortError")) {
          setModelError(
            formatApiError(err, "Unable to load ML model metadata."),
          );
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const handleRunScan = async () => {
    setScanError(null);
    setScanToast(null);
    setScanning(true);
    try {
      const res = await runLoginAnomalyScan(30);
      setScanToast(
        `${res.message} (${res.anomalies_created} new finding${res.anomalies_created === 1 ? "" : "s"} created, ${res.critical_alerts_sent} critical alert${res.critical_alerts_sent === 1 ? "" : "s"} dispatched).`,
      );
      setOffset(0);
      await refreshAll();
      window.dispatchEvent(new Event("cybershield:notifications-updated"));
    } catch (err) {
      setScanError(
        formatApiError(err, "Failed to run login anomaly scan."),
      );
    } finally {
      setScanning(false);
    }
  };

  const handleReviewDecision = async (decision: "reviewed" | "dismissed") => {
    if (!selectedAnomaly) return;
    setReviewError(null);
    setReviewMessage(null);
    setReviewSubmitting(true);
    try {
      const updated = await reviewLoginAnomaly(selectedAnomaly.id, {
        status: decision,
        note: reviewNote.trim() || null,
      });
      setSelectedAnomaly(updated);
      setReviewNote(updated.review_note ?? "");
      setReviewMessage(
        decision === "reviewed"
          ? "Finding marked as reviewed."
          : "Finding dismissed.",
      );
      await refreshAll();
    } catch (err) {
      setReviewError(
        formatApiError(err, "Unable to update finding review status."),
      );
    } finally {
      setReviewSubmitting(false);
    }
  };

  const clearFilters = () => {
    setTableLoading(true);
    setStatusFilter("all");
    setMinScoreFilter("all");
    setDateFrom("");
    setDateTo("");
    setOffset(0);
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Security signals"
          description="Monitor suspicious authentication behavior and inspect threat detection model metrics."
        />
        <CardGridSkeleton count={4} />
        <TableRowsSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return <PortalErrorState error={error} onRetry={() => void refreshAll()} />;
  }

  const openCount = summary?.by_status?.open ?? 0;
  const reviewedCount = summary?.by_status?.reviewed ?? 0;
  const dismissedCount = summary?.by_status?.dismissed ?? 0;
  const startIndex = total === 0 ? 0 : offset + 1;
  const endIndex = Math.min(offset + items.length, total);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Security signals"
        description="Review login anomaly findings across your institution and inspect model transparency metrics."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={tableLoading || scanning}
              onClick={() => void refreshAll()}
            >
              <RefreshCw
                className={cn(
                  "size-4",
                  tableLoading && "animate-spin motion-reduce:animate-none",
                )}
                strokeWidth={1.5}
              />
              Refresh
            </Button>
            <Button
              type="button"
              disabled={scanning}
              onClick={() => void handleRunScan()}
            >
              <Activity className="size-4" strokeWidth={1.5} />
              {scanning ? "Scanning..." : "Run scan"}
            </Button>
          </div>
        }
      />

      <div className="rounded-md border border-border bg-surface px-4 py-3 text-xs text-muted-foreground shadow-sm">
        These findings are for review. No account is changed automatically.
      </div>

      <MotionFeedbackBanner show={Boolean(scanToast)} tone="success">
        {scanToast}
      </MotionFeedbackBanner>
      <MotionFeedbackBanner show={Boolean(scanError)} tone="danger">
        {scanError}
      </MotionFeedbackBanner>

      {/* Summary Stat Cards (last 30 days) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card accent="amber">
          <CardHeader className="pb-2">
            <CardDescription>Open findings (30d)</CardDescription>
            <CardTitle className="text-2xl">
              <MotionCountUp value={openCount} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Awaiting administrator review
          </CardContent>
        </Card>

        <Card accent="teal">
          <CardHeader className="pb-2">
            <CardDescription>Reviewed (30d)</CardDescription>
            <CardTitle className="text-2xl">
              <MotionCountUp value={reviewedCount} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Investigated by an admin
          </CardContent>
        </Card>

        <Card accent="neutral">
          <CardHeader className="pb-2">
            <CardDescription>Dismissed (30d)</CardDescription>
            <CardTitle className="text-2xl">
              <MotionCountUp value={dismissedCount} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Closed as benign activity
          </CardContent>
        </Card>

        <Card accent="coral">
          <CardHeader className="pb-2">
            <CardDescription>Highest score (30d)</CardDescription>
            <CardTitle className="text-2xl">
              {highestScore30d !== null ? (
                <>
                  <MotionCountUp value={highestScore30d} /> / 100
                </>
              ) : (
                "—"
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            High-risk (70+): {summary?.high_risk_count ?? 0} finding
            {(summary?.high_risk_count ?? 0) === 1 ? "" : "s"}
          </CardContent>
        </Card>
      </div>

      {/* Filters Card */}
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="anomaly-status" className="text-xs">
              Status
            </Label>
            <ControlledSelect
              id="anomaly-status"
              placeholder="All Statuses"
              value={statusFilter}
              options={STATUS_OPTIONS}
              onChange={(val) => {
                setTableLoading(true);
                setStatusFilter(val || "all");
                setOffset(0);
              }}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="anomaly-min-score" className="text-xs">
              Minimum score
            </Label>
            <ControlledSelect
              id="anomaly-min-score"
              placeholder="All Scores"
              value={minScoreFilter}
              options={MIN_SCORE_OPTIONS}
              onChange={(val) => {
                setTableLoading(true);
                setMinScoreFilter(val || "all");
                setOffset(0);
              }}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="anomaly-date-from" className="text-xs">
              From date
            </Label>
            <Input
              id="anomaly-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setTableLoading(true);
                setDateFrom(e.target.value);
                setOffset(0);
              }}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="anomaly-date-to" className="text-xs">
              To date
            </Label>
            <Input
              id="anomaly-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setTableLoading(true);
                setDateTo(e.target.value);
                setOffset(0);
              }}
            />
          </div>

          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              onClick={clearFilters}
              className="w-full"
            >
              Reset filters
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Main Split: Anomalies Table + Detail/Review Drawer Panel */}
      <div
        className={cn(
          "grid gap-6",
          selectedAnomaly ? "lg:grid-cols-[1fr_380px]" : "grid-cols-1",
        )}
      >
        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Login anomalies ({total})</CardTitle>
                <CardDescription>
                  Showing {startIndex}–{endIndex} of {total} institution finding
                  {total === 1 ? "" : "s"}
                </CardDescription>
              </div>
              {selectedAnomaly && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setSelectedAnomaly(null)}
                >
                  Close panel
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent>
            {tableLoading ? (
              <TableRowsSkeleton rows={5} />
            ) : items.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-muted-foreground">
                  No login anomalies match the current filters. Run a scan to check recent authentication history.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2.5 pr-4 font-medium">User</th>
                      <th className="py-2.5 pr-4 font-medium">Signals</th>
                      <th className="py-2.5 pr-4 font-medium">Score</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 pr-4 font-medium">Detected</th>
                      <th className="py-2.5 text-right font-medium">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.map((item, idx) => {
                      const isSelected = selectedAnomaly?.id === item.id;
                      return (
                        <MotionTableRow
                          key={item.id}
                          index={idx}
                          className={cn(
                            "transition-colors duration-150 hover:bg-background",
                            isSelected && "bg-primary-tint/40",
                          )}
                        >
                          <td className="py-3 pr-4 align-top text-xs">
                            <p className="font-medium text-foreground">
                              {item.user_name ?? "Unlinked account"}
                            </p>
                            <p className="font-mono text-muted-foreground">
                              {item.email_attempted}
                            </p>
                          </td>
                          <td className="max-w-xs py-3 pr-4 align-top">
                            <div className="flex flex-wrap gap-1.5">
                              {item.signals.map((sig) => (
                                <Badge key={sig.code} variant="outline">
                                  {sig.label}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td className="py-3 pr-4 align-top text-xs font-semibold text-foreground">
                            <span
                              className={cn(
                                item.anomaly_score >= 70
                                  ? "text-danger"
                                  : item.anomaly_score >= 35
                                    ? "text-warning"
                                    : "text-foreground",
                              )}
                            >
                              {item.anomaly_score} / 100
                            </span>
                          </td>
                          <td className="py-3 pr-4 align-top">
                            <Badge variant={ANOMALY_STATUS_VARIANTS[item.status]}>
                              {ANOMALY_STATUS_LABELS[item.status]}
                            </Badge>
                          </td>
                          <td className="py-3 pr-4 align-top text-xs text-muted-foreground">
                            {formatPortalDateTime(item.detected_at)}
                          </td>
                          <td className="py-3 text-right align-top">
                            <Button
                              type="button"
                              size="xs"
                              variant={isSelected ? "default" : "outline"}
                              onClick={() => {
                                setSelectedAnomaly(item);
                                setReviewNote(item.review_note ?? "");
                                setReviewMessage(null);
                                setReviewError(null);
                              }}
                            >
                              {isSelected ? "Inspecting" : "Inspect"}
                            </Button>
                          </td>
                        </MotionTableRow>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {!tableLoading && total > limit && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
                <span>
                  Page {Math.floor(offset / limit) + 1} of{" "}
                  {Math.max(1, Math.ceil(total / limit))}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={offset === 0}
                    onClick={() => {
                      setTableLoading(true);
                      setOffset(Math.max(0, offset - limit));
                    }}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={offset + limit >= total}
                    onClick={() => {
                      setTableLoading(true);
                      setOffset(offset + limit);
                    }}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Anomaly Detail & Review Panel */}
        {selectedAnomaly && (
          <Card className="h-fit shadow-md">
            <CardHeader className="border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Finding details</CardTitle>
                <Badge variant={ANOMALY_STATUS_VARIANTS[selectedAnomaly.status]}>
                  {ANOMALY_STATUS_LABELS[selectedAnomaly.status]}
                </Badge>
              </div>
              <CardDescription className="font-mono text-xs">
                {selectedAnomaly.email_attempted}
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="rounded-md border border-border bg-background p-3.5">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-muted-foreground">Anomaly score</span>
                  <span className="font-semibold text-foreground">
                    {selectedAnomaly.anomaly_score} / 100
                  </span>
                </div>
                <div className="mt-2">
                  <MotionProgressBar
                    percent={selectedAnomaly.anomaly_score}
                    barClassName={
                      selectedAnomaly.anomaly_score >= 70
                        ? "bg-danger"
                        : selectedAnomaly.anomaly_score >= 35
                          ? "bg-warning"
                          : "bg-primary"
                    }
                  />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Detected {formatPortalDateTime(selectedAnomaly.detected_at)}
                </p>
              </div>

              <div className="space-y-2">
                <h2 className="text-xs font-semibold text-foreground">
                  Signals and evidence ({selectedAnomaly.signals.length})
                </h2>
                <div className="flex flex-col gap-2">
                  {selectedAnomaly.signals.map((sig) => (
                    <div
                      key={sig.code}
                      className="rounded-md border border-border bg-background p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          {sig.label}
                        </span>
                        <Badge variant="outline">Weight {sig.severity_weight}</Badge>
                      </div>
                      <p className="mt-1 text-muted-foreground">{sig.evidence}</p>
                    </div>
                  ))}
                </div>
              </div>

              {selectedAnomaly.reviewed_at && (
                <div className="rounded-md border border-border bg-background p-3 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    Reviewed by {selectedAnomaly.reviewer_name ?? "Administrator"}
                  </p>
                  <p className="mt-0.5">
                    {formatPortalDateTime(selectedAnomaly.reviewed_at)}
                  </p>
                  {selectedAnomaly.review_note && (
                    <p className="mt-1.5 text-foreground">
                      {selectedAnomaly.review_note}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <Label htmlFor="anomaly-review-note" className="text-xs">
                  Review note (optional)
                </Label>
                <textarea
                  id="anomaly-review-note"
                  rows={3}
                  maxLength={2000}
                  placeholder="Record verification context or reason for dismissing..."
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  className="w-full rounded-md border border-input bg-surface px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors duration-150 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35"
                />

                <MotionFeedbackBanner show={Boolean(reviewError)} tone="danger">
                  {reviewError}
                </MotionFeedbackBanner>
                <MotionFeedbackBanner show={Boolean(reviewMessage)} tone="success">
                  {reviewMessage}
                </MotionFeedbackBanner>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    disabled={reviewSubmitting}
                    onClick={() => void handleReviewDecision("reviewed")}
                  >
                    {reviewSubmitting ? "Saving..." : "Mark reviewed"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={reviewSubmitting}
                    onClick={() => void handleReviewDecision("dismissed")}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Model Information Section */}
      <Card accent="blue">
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-md bg-primary-tint text-primary">
                <ShieldCheck className="size-4" strokeWidth={1.5} />
              </div>
              <div>
                <CardTitle>Model information</CardTitle>
                <CardDescription>
                  Evaluation metrics, training sources, and active URL feature selection
                </CardDescription>
              </div>
            </div>
            {modelInfo && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge
                  variant={
                    modelInfo.degraded_mode ||
                    modelInfo.data_source === "synthetic" ||
                    modelInfo.data_source === "rules-only" ||
                    modelInfo.data_source === "partial"
                      ? "warning"
                      : "success"
                  }
                >
                  Data source: {modelInfo.data_source}
                </Badge>
                <Badge variant="outline">{modelInfo.model_version}</Badge>
                <Badge variant="secondary">
                  Threat model: {modelInfo.threat_model_version ?? "rules-only"}
                </Badge>
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          {modelError ? (
            <p className="text-sm text-danger">{modelError}</p>
          ) : !modelInfo ? (
            <TableRowsSkeleton rows={3} />
          ) : (
            <>
              {modelInfo.degraded_mode && (
                <div className="rounded-md border border-warning/30 bg-warning-subtle px-4 py-3 text-xs text-warning">
                  {modelInfo.degraded_reason ??
                    "One or more ML classifier artifacts are currently unavailable; threat analysis is running in degraded rules-only fallback mode. Any offline evaluation metrics shown below are archived reference figures and not currently serving ML scores."}
                </div>
              )}
              {modelInfo.data_source === "synthetic" && !modelInfo.degraded_mode && (
                <div className="rounded-md border border-border bg-warning-subtle px-4 py-3 text-xs text-warning">
                  Models are currently trained on synthetic fallback data rather than real external datasets. Metrics shown below reflect synthetic evaluation only.
                </div>
              )}

              <div className="grid gap-3 rounded-md border border-border bg-background p-4 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-muted-foreground">Trained date</p>
                  <p className="mt-1 font-medium text-foreground">
                    {formatPortalDateTime(modelInfo.trained_at)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">URL dataset</p>
                  <p className="mt-1 font-medium text-foreground">
                    {modelInfo.dataset_names?.urls ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Message dataset</p>
                  <p className="mt-1 font-medium text-foreground">
                    {modelInfo.dataset_names?.messages ?? "—"}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {modelInfo.metrics?.urls && (
                  <ConfusionMatrixCard
                    title={`URL model (${modelInfo.feature_set ? `Feature Set ${modelInfo.feature_set}` : "Active"})`}
                    block={modelInfo.metrics.urls}
                  />
                )}
                {modelInfo.metrics?.messages && (
                  <ConfusionMatrixCard
                    title="Message model (TF-IDF + Logistic Regression)"
                    block={modelInfo.metrics.messages}
                  />
                )}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-md border border-border bg-background p-4">
                  <h3 className="text-xs font-semibold text-foreground">
                    Active URL feature set ({modelInfo.feature_names.length})
                  </h3>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {modelInfo.feature_names.map((feat) => (
                      <Badge key={feat} variant="outline" className="font-mono">
                        {feat}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="rounded-md border border-border bg-background p-4">
                  <h3 className="text-xs font-semibold text-foreground">
                    Removed features ({modelInfo.removed_features.length})
                  </h3>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {modelInfo.removed_features.length === 0 ? (
                      <span className="text-xs text-muted-foreground">None</span>
                    ) : (
                      modelInfo.removed_features.map((feat) => (
                        <Badge key={feat} variant="secondary" className="font-mono">
                          {feat}
                        </Badge>
                      ))
                    )}
                  </div>
                  {modelInfo.removal_reason && (
                    <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                      {modelInfo.removal_reason}
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SecuritySignalsPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <SecuritySignalsContent />
    </RoleGuard>
  );
}
