"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { cn } from "cn";

import { formatPortalDateTime } from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatApiError } from "@/lib/api/error-messages";
import {
  type ExposureReviewStatus,
  type MonitoringExposureItem,
  reviewMonitoringExposure,
} from "@/lib/api/security-monitoring";

interface ExposureSimulatorPanelProps {
  exposures: MonitoringExposureItem[];
  onExposureUpdated: (updated: MonitoringExposureItem) => void;
}

function getExposureBadgeVariant(
  exposureStatus: MonitoringExposureItem["exposure_status"],
  severity: string,
): "destructive" | "warning" | "secondary" | "success" {
  if (exposureStatus === "no_exposure") return "success";
  if (severity === "critical") return "destructive";
  if (severity === "high" || severity === "medium") return "warning";
  return "secondary";
}

function ExposureDetailPanel({
  selected,
  onExposureUpdated,
}: {
  selected: MonitoringExposureItem;
  onExposureUpdated: (updated: MonitoringExposureItem) => void;
}) {
  const [noteInput, setNoteInput] = useState(selected.review_note ?? "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleReviewSubmit = async (
    e: FormEvent,
    targetStatus: ExposureReviewStatus,
  ) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const updated = await reviewMonitoringExposure(selected.id, {
        review_status: targetStatus,
        review_note: noteInput.trim() || undefined,
      });
      onExposureUpdated(updated);
      setFeedback(
        targetStatus === "reviewed"
          ? `Marked ${updated.reference} as reviewed.`
          : `Reopened ${updated.reference} for review.`,
      );
    } catch (err) {
      setErrorMsg(
        formatApiError(err, "Unable to update simulated exposure status."),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-background p-4 lg:col-span-7">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {selected.reference}
            </span>
            <Badge
              variant={getExposureBadgeVariant(
                selected.exposure_status,
                selected.severity,
              )}
            >
              {selected.exposure_status === "exposed"
                ? `Simulated ${selected.severity} exposure`
                : "No simulated exposure"}
            </Badge>
            <Badge
              variant={
                selected.review_status === "reviewed" ? "success" : "warning"
              }
            >
              {selected.review_status === "reviewed"
                ? "Reviewed"
                : "Unresolved"}
            </Badge>
          </div>
          <h3 className="mt-1.5 text-base font-semibold text-foreground">
            {selected.account_label}
          </h3>
          <p className="font-mono text-xs text-muted-foreground">
            {selected.fictional_email} · {selected.department_name}
          </p>
        </div>
        {selected.exposure_status === "exposed" ? (
          <ShieldAlert
            className="size-5 shrink-0 text-warning"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ) : (
          <ShieldCheck
            className="size-5 shrink-0 text-success"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        )}
      </div>

      <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
        <div className="rounded-md border border-border bg-surface p-2.5">
          <dt className="text-muted-foreground">Exposure category</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {selected.exposure_category}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-surface p-2.5">
          <dt className="text-muted-foreground">Simulated date</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {selected.simulated_exposure_date ?? "None observed"}
          </dd>
        </div>
      </dl>

      <div className="mt-3 space-y-2.5 text-sm">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Affected data categories
          </p>
          {selected.affected_data_categories.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {selected.affected_data_categories.map((cat) => (
                <Badge key={cat} variant="outline">
                  {cat}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              None (clean fictional baseline account).
            </p>
          )}
        </div>

        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Explanation of finding
          </p>
          <p className="mt-1 text-sm leading-relaxed text-foreground">
            {selected.explanation}
          </p>
        </div>

        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Recommended protective actions (advisory)
          </p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
            {selected.recommended_actions.map((act) => (
              <li key={act}>{act}</li>
            ))}
          </ul>
        </div>
      </div>

      <form
        onSubmit={(e) =>
          handleReviewSubmit(
            e,
            selected.review_status === "reviewed" ? "unresolved" : "reviewed",
          )
        }
        className="mt-4 space-y-2.5 border-t border-border pt-3"
      >
        <div className="space-y-1">
          <Label htmlFor="exposure-review-note" className="text-xs">
            Administrator review note (optional)
          </Label>
          <textarea
            id="exposure-review-note"
            rows={2}
            maxLength={1000}
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Record simulated remediation awareness follow-up note..."
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {selected.reviewed_at && (
          <p className="text-xs text-muted-foreground">
            Last updated {formatPortalDateTime(selected.reviewed_at)}
          </p>
        )}

        {errorMsg && (
          <p role="alert" className="text-xs text-danger">
            {errorMsg}
          </p>
        )}
        {feedback && (
          <p
            role="status"
            className="flex items-center gap-1.5 text-xs text-success"
          >
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            {feedback}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={saving}
            variant={
              selected.review_status === "reviewed" ? "outline" : "default"
            }
          >
            {saving
              ? "Saving..."
              : selected.review_status === "reviewed"
                ? "Reopen as unresolved"
                : "Mark exposure reviewed"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function ExposureSimulatorPanel({
  exposures,
  onExposureUpdated,
}: ExposureSimulatorPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(exposures[0]?.id ?? "");

  const selected =
    exposures.find((item) => item.id === selectedId) ?? exposures[0] ?? null;

  return (
    <Card id="exposure-simulator" accent="teal" className="scroll-mt-20">
      <CardHeader className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="size-5 text-primary" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <CardTitle>Account exposure simulator</CardTitle>
              <CardDescription>
                Predefined fictional campus personas only — zero real passwords, real emails, or external breach queries.
              </CardDescription>
            </div>
          </div>
          <Badge variant="teal">Simulated Campus Telemetry</Badge>
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        {exposures.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No simulated account scenarios available for the active filter selection.
          </p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left selector list */}
            <div className="space-y-2 lg:col-span-5">
              <p className="text-xs font-medium text-muted-foreground">
                Select fictional campus account ({exposures.length})
              </p>
              <ul className="space-y-2" role="list">
                {exposures.map((item) => {
                  const isSelected = selected?.id === item.id;
                  const exposed = item.exposure_status === "exposed";
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className={cn(
                          "w-full rounded-md border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isSelected
                            ? "border-primary bg-primary-tint/70 shadow-sm"
                            : "border-border bg-surface hover:bg-background",
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-xs font-mono text-muted-foreground">
                            {item.reference}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={getExposureBadgeVariant(
                                item.exposure_status,
                                item.severity,
                              )}
                            >
                              {exposed
                                ? `Simulated ${item.severity}`
                                : "No exposure"}
                            </Badge>
                            {exposed && (
                              <Badge
                                variant={
                                  item.review_status === "reviewed"
                                    ? "success"
                                    : "warning"
                                }
                              >
                                {item.review_status === "reviewed"
                                  ? "Reviewed"
                                  : "Unresolved"}
                              </Badge>
                            )}
                          </div>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-foreground">
                          {item.account_label}
                        </p>
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {item.fictional_email} · {item.department_name}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Right detail workspace keyed by selected ID */}
            {selected && (
              <ExposureDetailPanel
                key={selected.id}
                selected={selected}
                onExposureUpdated={onExposureUpdated}
              />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
