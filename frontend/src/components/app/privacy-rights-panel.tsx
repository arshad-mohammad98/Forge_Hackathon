"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Download,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserX,
} from "lucide-react";

import { formatPortalDateTime } from "@/components/app/portal-states";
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
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import {
  eraseMyAccountAndData,
  exportMyPersonalData,
  getMyPrivacyOverview,
  listMyGrievances,
  updateMyConsents,
  withdrawMyConsent,
  type PrivacyGrievanceItem,
  type PrivacyOverviewResponse,
} from "@/lib/api/privacy";
import { useAuth } from "@/lib/auth";
import { usePrivacyConsent } from "@/lib/privacy-consent";

const PURPOSE_LABELS: Record<string, string> = {
  core_security_processing: "Core security & institutional account processing",
  external_ai_redacted: "Optional PII-redacted external AI explanations",
  optional_analytics: "Optional usability analytics",
  guardian_child_consent: "Parent/guardian consent confirmation (under 18)",
};

export function PrivacyRightsPanel() {
  const { user, logout, refreshUser } = useAuth();
  const { savePreferences } = usePrivacyConsent();

  const [overview, setOverview] = useState<PrivacyOverviewResponse | null>(null);
  const [grievances, setGrievances] = useState<PrivacyGrievanceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [grievanceError, setGrievanceError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawPassword, setWithdrawPassword] = useState("");

  const [erasureOpen, setErasureOpen] = useState(false);
  const [erasurePhrase, setErasurePhrase] = useState("");
  const [erasurePassword, setErasurePassword] = useState("");

  const loadPrivacyData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    setGrievanceError(null);
    try {
      const [ovResult, grvResult] = await Promise.allSettled([
        fetchWithColdStartRecovery(() => getMyPrivacyOverview(), { signal }),
        fetchWithColdStartRecovery(() => listMyGrievances(), { signal }),
      ]);
      if (signal?.aborted) return;

      if (ovResult.status === "fulfilled") {
        setOverview(ovResult.value);
      } else if (!(ovResult.reason instanceof Error && ovResult.reason.name === "AbortError")) {
        setLoadError(
          formatApiError(
            ovResult.reason,
            "Unable to load your privacy settings right now.",
          ),
        );
      }

      if (grvResult.status === "fulfilled") {
        setGrievances(grvResult.value);
      } else if (!(grvResult.reason instanceof Error && grvResult.reason.name === "AbortError")) {
        setGrievanceError(
          formatApiError(
            grvResult.reason,
            "Unable to load privacy inquiries right now.",
          ),
        );
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const retryGrievancesOnly = useCallback(async () => {
    setGrievanceError(null);
    try {
      const rows = await fetchWithColdStartRecovery(() => listMyGrievances());
      setGrievances(rows);
    } catch (err) {
      setGrievanceError(
        formatApiError(err, "Unable to load privacy inquiries right now."),
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    Promise.allSettled([
      fetchWithColdStartRecovery(() => getMyPrivacyOverview(), {
        signal: controller.signal,
      }),
      fetchWithColdStartRecovery(() => listMyGrievances(), {
        signal: controller.signal,
      }),
    ])
      .then(([ovResult, grvResult]) => {
        if (!active || controller.signal.aborted) return;
        if (ovResult.status === "fulfilled") {
          setOverview(ovResult.value);
          setLoadError(null);
        } else if (
          !(ovResult.reason instanceof Error && ovResult.reason.name === "AbortError")
        ) {
          setLoadError(
            formatApiError(
              ovResult.reason,
              "Unable to load your privacy settings right now.",
            ),
          );
        }

        if (grvResult.status === "fulfilled") {
          setGrievances(grvResult.value);
          setGrievanceError(null);
        } else if (
          !(grvResult.reason instanceof Error && grvResult.reason.name === "AbortError")
        ) {
          setGrievanceError(
            formatApiError(
              grvResult.reason,
              "Unable to load privacy inquiries right now.",
            ),
          );
        }
      })
      .finally(() => {
        if (active && !controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const handleToggleConsent = async (
    field: "ai_redacted_llm_consent" | "optional_analytics_consent",
    nextValue: boolean,
  ) => {
    if (!overview || busyAction) return;
    setFeedback(null);
    setBusyAction(field);
    try {
      const res = await updateMyConsents({
        [field]: nextValue,
        source: "profile_controls",
      });
      setOverview((prev) =>
        prev ? { ...prev, consents: res.consents } : prev,
      );
      if (field === "optional_analytics_consent") {
        await savePreferences(res.consents.optional_analytics_consent);
      }
      await refreshUser();
      setFeedback({ tone: "success", text: res.message });
      await loadPrivacyData();
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: formatApiError(err, "Unable to update consent preferences."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleWithdrawOptional = async () => {
    if (busyAction) return;
    setFeedback(null);
    setBusyAction("withdraw-optional");
    try {
      const res = await withdrawMyConsent({ scope: "optional" });
      await savePreferences(false);
      await refreshUser();
      setFeedback({ tone: "success", text: res.message });
      await loadPrivacyData();
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: formatApiError(err, "Unable to withdraw optional consents."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleWithdrawAll = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busyAction) return;
    setFeedback(null);
    setBusyAction("withdraw-all");
    try {
      await withdrawMyConsent({
        scope: "all",
        current_password: withdrawPassword,
      });
      await logout();
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: formatApiError(
          err,
          "Unable to withdraw core consent. Verify your current password.",
        ),
      });
      setBusyAction(null);
    }
  };

  const handleExportData = async () => {
    if (busyAction) return;
    setFeedback(null);
    setBusyAction("export");
    try {
      const blob = await exportMyPersonalData();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "campusguard-my-data.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setFeedback({
        tone: "success",
        text: "Your personal data archive (campusguard-my-data.json) has been downloaded.",
      });
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: formatApiError(err, "Unable to export your personal data right now."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleEraseAccount = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busyAction) return;
    setFeedback(null);
    if (erasurePhrase.trim() !== "DELETE MY DATA") {
      setFeedback({
        tone: "danger",
        text: "Type DELETE MY DATA exactly to confirm irreversible erasure.",
      });
      return;
    }
    setBusyAction("erase");
    try {
      await eraseMyAccountAndData({
        confirm_phrase: "DELETE MY DATA",
        current_password: erasurePassword,
      });
      await logout();
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: formatApiError(
          err,
          "Unable to erase account data. Verify your current password.",
        ),
      });
      setBusyAction(null);
    }
  };

  if (!user) return null;

  const consents = overview?.consents;
  const isMinor = Boolean(consents?.is_minor ?? user.is_minor);

  return (
    <Card id="privacy-controls" accent="teal">
      <CardHeader className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-teal" strokeWidth={1.75} aria-hidden="true" />
            <CardTitle>Privacy, consent withdrawal, and data rights</CardTitle>
          </div>
          {isMinor && <Badge variant="secondary">Under-18 protection active</Badge>}
        </div>
        <CardDescription>
          Review consent timestamps, withdraw optional processing, download your
          personal data archive, or erase your personal data.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger/30 bg-danger-subtle p-3 text-xs text-danger"
          >
            <span>{loadError}</span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void loadPrivacyData()}
            >
              Retry
            </Button>
          </div>
        )}

        {feedback && (
          <div
            role={feedback.tone === "danger" ? "alert" : "status"}
            className={`rounded-md border p-3 text-xs ${
              feedback.tone === "success"
                ? "border-success/30 bg-success-subtle text-success"
                : "border-danger/30 bg-danger-subtle text-danger"
            }`}
          >
            {feedback.text}
          </div>
        )}

        {loading ? (
          <div className="space-y-2 py-2">
            <div className="skeleton-shimmer h-12 rounded-md" />
            <div className="skeleton-shimmer h-12 rounded-md" />
          </div>
        ) : !overview || !consents ? (
          <p className="py-2 text-xs text-muted-foreground">
            Privacy preferences could not be loaded. Use Retry above to try again.
          </p>
        ) : (
          <>
            {isMinor && (
              <div
                role="note"
                className="rounded-md border border-primary/25 bg-primary-tint/50 p-3.5 text-xs leading-relaxed text-foreground"
              >
                <p className="font-semibold">
                  Children&apos;s personal data protection active (under 18)
                </p>
                <p className="mt-1 text-muted-foreground">
                  Optional external AI explanations and optional analytics are
                  locked off for minor accounts. Local deterministic explanations and
                  institutional incident reporting continue to function normally.
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Guardian consent status:{" "}
                  <span className="font-medium text-foreground">
                    {consents.guardian_verification_status === "self_attested_unverified"
                      ? "Self-attested declaration recorded (identity not independently verified in prototype)"
                      : "Pending"}
                  </span>
                </p>
              </div>
            )}

            {/* Granular Optional Consents (never preselected) */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-background p-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      PII-redacted external AI explanations
                    </p>
                    <Badge
                      variant={
                        consents.ai_redacted_llm_consent ? "success" : "secondary"
                      }
                    >
                      {consents.ai_redacted_llm_consent ? "Allowed" : "Local only"}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Emails, phone numbers, IDs, payment details, secrets, and IP
                    addresses are automatically redacted before optional external AI
                    explanations run.
                  </p>
                  {consents.ai_redacted_llm_consented_at && (
                    <p className="text-[11px] text-muted-foreground">
                      Consented:{" "}
                      {formatPortalDateTime(consents.ai_redacted_llm_consented_at)}
                    </p>
                  )}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
                  <input
                    id="profile-ai-consent"
                    type="checkbox"
                    disabled={isMinor || busyAction !== null}
                    checked={consents.ai_redacted_llm_consent}
                    onChange={(e) =>
                      void handleToggleConsent(
                        "ai_redacted_llm_consent",
                        e.target.checked,
                      )
                    }
                    className="size-4 rounded border-border accent-primary disabled:opacity-50"
                  />
                  <span>
                    {isMinor
                      ? "Locked off for under-18 protection"
                      : "Allow redacted external AI explanations"}
                  </span>
                </label>
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-background p-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      Optional usability analytics
                    </p>
                    <Badge
                      variant={
                        consents.optional_analytics_consent
                          ? "success"
                          : "secondary"
                      }
                    >
                      {consents.optional_analytics_consent ? "Opted in" : "Off"}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Optional aggregated product metrics. Never required for campus
                    reporting, and third-party ad trackers are never loaded.
                  </p>
                  {consents.optional_analytics_consented_at && (
                    <p className="text-[11px] text-muted-foreground">
                      Consented:{" "}
                      {formatPortalDateTime(
                        consents.optional_analytics_consented_at,
                      )}
                    </p>
                  )}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
                  <input
                    id="profile-analytics-consent"
                    type="checkbox"
                    disabled={isMinor || busyAction !== null}
                    checked={consents.optional_analytics_consent}
                    onChange={(e) =>
                      void handleToggleConsent(
                        "optional_analytics_consent",
                        e.target.checked,
                      )
                    }
                    className="size-4 rounded border-border accent-primary disabled:opacity-50"
                  />
                  <span>
                    {isMinor
                      ? "Locked off for under-18 protection"
                      : "Allow optional usability analytics"}
                  </span>
                </label>
              </div>
            </div>

            {/* DPDP Actions Bar */}
            <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleExportData()}
              >
                <Download className="size-4" strokeWidth={1.6} aria-hidden="true" />
                {busyAction === "export"
                  ? "Preparing export..."
                  : "Download my data (JSON)"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleWithdrawOptional()}
              >
                Withdraw optional consents only
              </Button>

              {!user.is_demo && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => {
                      setWithdrawOpen((prev) => !prev);
                      setErasureOpen(false);
                    }}
                  >
                    <UserX className="size-4" strokeWidth={1.6} aria-hidden="true" />
                    Withdraw all consent (pause account)
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => {
                      setErasureOpen((prev) => !prev);
                      setWithdrawOpen(false);
                    }}
                    className="border-danger/40 text-danger hover:bg-danger-subtle"
                  >
                    <Trash2 className="size-4" strokeWidth={1.6} aria-hidden="true" />
                    Erase account &amp; data
                  </Button>
                </>
              )}
            </div>

            {withdrawOpen && !user.is_demo && (
              <form
                onSubmit={(e) => void handleWithdrawAll(e)}
                className="space-y-3 rounded-md border border-warning/40 bg-warning-subtle/50 p-4 text-xs"
              >
                <p className="font-semibold text-foreground">
                  Withdraw all processing consent and pause account
                </p>
                <p className="text-muted-foreground">
                  Withdrawing core security processing consent revokes all active
                  sessions immediately and disables future sign-in until reviewed by
                  your institution privacy desk.
                </p>
                <div className="max-w-sm space-y-1.5">
                  <Label htmlFor="withdraw-password">Current password</Label>
                  <Input
                    id="withdraw-password"
                    type="password"
                    value={withdrawPassword}
                    onChange={(e) => setWithdrawPassword(e.target.value)}
                    placeholder="Enter current password"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    variant="default"
                    disabled={busyAction !== null}
                  >
                    Confirm consent withdrawal
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setWithdrawOpen(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {erasureOpen && !user.is_demo && (
              <form
                onSubmit={(e) => void handleEraseAccount(e)}
                className="space-y-3 rounded-md border border-danger/35 bg-danger-subtle/60 p-4 text-xs"
              >
                <div className="flex items-center gap-2 font-semibold text-danger">
                  <ShieldAlert className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  Permanent account and personal data erasure
                </div>
                <p className="text-muted-foreground">
                  Deletes your profile, credentials, refresh tokens, scan history,
                  login history, and notifications permanently. Any retained
                  institutional security incident references are anonymized to{" "}
                  <span className="font-mono">Erased User</span>.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="erase-confirm-phrase">
                      Type <span className="font-mono">DELETE MY DATA</span>
                    </Label>
                    <Input
                      id="erase-confirm-phrase"
                      value={erasurePhrase}
                      onChange={(e) => setErasurePhrase(e.target.value)}
                      placeholder="DELETE MY DATA"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="erase-password">Current password</Label>
                    <Input
                      id="erase-password"
                      type="password"
                      value={erasurePassword}
                      onChange={(e) => setErasurePassword(e.target.value)}
                      placeholder="Enter current password"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    variant="default"
                    disabled={busyAction !== null}
                    className="bg-danger text-danger-foreground hover:bg-danger/90"
                  >
                    {busyAction === "erase"
                      ? "Erasing data..."
                      : "Permanently erase my data"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setErasureOpen(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {/* Consent history & My grievances */}
            <div className="grid gap-4 border-t border-border pt-4 lg:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">
                  Recent consent log ({overview.recent_records.length})
                </p>
                {overview.recent_records.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No consent events recorded yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {overview.recent_records.slice(0, 5).map((rec) => (
                      <li
                        key={rec.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2"
                      >
                        <span className="truncate text-foreground">
                          {PURPOSE_LABELS[rec.purpose] ?? rec.purpose}
                        </span>
                        <Badge variant={rec.granted ? "success" : "secondary"}>
                          {rec.granted ? "Granted" : "Off / Withdrawn"}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    My privacy inquiries ({grievances.length})
                  </p>
                  <Link
                    href="/grievance"
                    className={buttonVariants({ variant: "outline", size: "xs" })}
                  >
                    Open Grievance Desk
                  </Link>
                </div>
                {grievanceError ? (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger"
                  >
                    <span>{grievanceError}</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void retryGrievancesOnly()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : grievances.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No privacy inquiries submitted. Read our{" "}
                    <Link href="/privacy" className="text-primary hover:underline">
                      Privacy Notice
                    </Link>{" "}
                    or contact the Grievance Officer anytime.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {grievances.slice(0, 4).map((g) => (
                      <li
                        key={g.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2"
                      >
                        <span className="font-mono text-foreground">
                          {g.reference} · {g.category}
                        </span>
                        <Badge
                          variant={
                            g.status === "resolved" ? "success" : "secondary"
                          }
                        >
                          {g.status}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {overview.legal_compliance_notice}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
