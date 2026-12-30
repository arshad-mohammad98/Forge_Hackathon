"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { BookOpen, RefreshCw, ScanSearch, ShieldAlert } from "lucide-react";
import { cn } from "cn";

import {
  AnalysisCategoryBadge,
  getClassificationVisuals,
  ThreatClassificationBadge,
} from "@/components/app/incident-badges";
import { PageHeader } from "@/components/app/page-header";
import {
  formatPortalDateTime,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { SafeUrlDisplay } from "@/components/app/safe-url-display";
import { CollectionPrivacyNotice } from "@/components/privacy/collection-notice";
import {
  MotionCountUp,
  MotionFeedbackBanner,
  MotionProgressBar,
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
  listScanHistory,
  runThreatScan,
  type ScanHistoryItem,
  type ScanResultResponse,
} from "@/lib/api/scan";
import { useAuth } from "@/lib/auth";

const MAX_CONTENT_LENGTH = 10_000;
const MAX_URL_LENGTH = 2_048;
const HISTORY_LIMIT = 10;

const EXAMPLE_INPUTS = [
  {
    id: "sample-message",
    label: "Try sample message",
    content:
      "URGENT notice from Merit Desk: Claim your 50,000 campus scholarship before 6:00 PM today by confirming your student portal password and fee deposit receipt immediately.",
    url: "",
  },
  {
    id: "sample-url",
    label: "Try sample URL",
    content: "",
    url: "https://sso-verify-scholarship.example.test/auth/confirm",
  },
  {
    id: "safe-notice",
    label: "Try safe campus notice",
    content:
      "Reminder: Department seminar starts at 2:00 PM in Lecture Hall B. Reading slides are posted on the course portal.",
    url: "https://courses.campus.example.test/materials",
  },
] as const;

function validateHttpUrlInput(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_URL_LENGTH) {
    return `URL cannot exceed ${MAX_URL_LENGTH.toLocaleString()} characters.`;
  }
  if (/\s/.test(trimmed)) {
    return "URL must not contain spaces.";
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "URL must start with http:// or https://.";
    }
    if (!parsed.hostname) {
      return "Enter a valid http:// or https:// URL.";
    }
  } catch {
    return "Enter a valid http:// or https:// URL.";
  }
  return null;
}

export default function ScanLinkMessagePage() {
  const router = useRouter();
  const { user } = useAuth();

  const [content, setContent] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [lastScannedUrl, setLastScannedUrl] = useState<string | null>(null);
  const [lastScannedContent, setLastScannedContent] = useState<string>("");

  const [contentError, setContentError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<ScanResultResponse | null>(null);

  const [historyItems, setHistoryItems] = useState<ScanHistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const fetchHistoryPage = useCallback(async (offsetValue: number) => {
    return listScanHistory({
      limit: HISTORY_LIMIT,
      offset: offsetValue,
    });
  }, []);

  const refreshHistory = useCallback(
    async (offsetValue: number) => {
      setHistoryLoading(true);
      try {
        const res = await fetchWithColdStartRecovery(() =>
          fetchHistoryPage(offsetValue),
        );
        setHistoryItems(res.items);
        setHistoryTotal(res.total);
        setHistoryError(null);
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          setHistoryError(
            formatApiError(err, "Unable to load your recent scans."),
          );
        }
      } finally {
        setHistoryLoading(false);
      }
    },
    [fetchHistoryPage],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => fetchHistoryPage(historyOffset), {
      signal: controller.signal,
    })
      .then((res) => {
        if (!active) return;
        setHistoryItems(res.items);
        setHistoryTotal(res.total);
        setHistoryError(null);
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setHistoryError(
          formatApiError(err, "Unable to load your recent scans."),
        );
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [historyOffset, fetchHistoryPage]);

  const validateForm = (): boolean => {
    const cleanedContent = content.trim();
    const cleanedUrl = urlInput.trim();
    let valid = true;

    setContentError(null);
    setUrlError(null);

    if (!cleanedContent && !cleanedUrl) {
      setContentError("Provide a message, a URL, or both to run a scan.");
      valid = false;
    } else if (cleanedContent.length > MAX_CONTENT_LENGTH) {
      setContentError(
        `Message cannot exceed ${MAX_CONTENT_LENGTH.toLocaleString()} characters.`,
      );
      valid = false;
    }

    const nextUrlError = validateHttpUrlInput(cleanedUrl);
    if (nextUrlError) {
      setUrlError(nextUrlError);
      valid = false;
    }

    return valid;
  };

  const handleAnalyze = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    if (!validateForm()) return;

    const cleanedContent = content.trim();
    const cleanedUrl = urlInput.trim();

    setAnalyzing(true);
    try {
      const scanRes = await runThreatScan({
        content: cleanedContent || null,
        url: cleanedUrl || null,
      });
      setResult(scanRes);
      setLastScannedContent(cleanedContent);
      setLastScannedUrl(cleanedUrl || null);
      if (historyOffset === 0) {
        void refreshHistory(0);
      } else {
        setHistoryLoading(true);
        setHistoryOffset(0);
      }
    } catch (err) {
      setSubmitError(
        formatApiError(err, "Unable to complete threat scan.", {
          rateLimit: "You have reached the hourly limit. Try again later.",
        }),
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleReportFromScan = () => {
    const params = new URLSearchParams();
    const sourceDescription = lastScannedContent || content.trim();
    const sourceUrl = lastScannedUrl || urlInput.trim();

    if (result) {
      if (result.category === "threat_harassment") {
        params.set("type", "other");
      } else if (
        result.classification === "phishing" ||
        result.classification === "suspicious"
      ) {
        params.set("type", "phishing");
      }
    }
    if (sourceDescription) {
      params.set("description", sourceDescription.slice(0, 3500));
    }
    if (sourceUrl) {
      params.set("url", sourceUrl.slice(0, MAX_URL_LENGTH));
    }

    const qs = params.toString();
    router.push(qs ? `/app/report?${qs}` : "/app/report");
  };

  const visuals = result ? getClassificationVisuals(result.classification) : null;
  const pageNumber = Math.floor(historyOffset / HISTORY_LIMIT) + 1;
  const totalPages = Math.max(1, Math.ceil(historyTotal / HISTORY_LIMIT));

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeader
        title="Scan link or suspicious message"
        description="Check an unfamiliar email, message, or URL before clicking or replying. This check looks for scams and threatening language. It is an automated estimate."
      />

      <Card accent="blue">
        <CardHeader className="border-b border-border">
          <div className="flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-md bg-primary-tint text-primary">
              <ScanSearch className="size-4" strokeWidth={1.5} />
            </div>
            <div>
              <CardTitle>Message and URL check</CardTitle>
              <CardDescription>
                Enter message text, a web link, or both. Submitted URLs are inspected lexically and never opened.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <CollectionPrivacyNotice
            title="Privacy notice for threat scans"
            purpose="Only a 200-character preview and a SHA-256 hash are stored for your scan history; full submitted messages are not saved. Links are parsed lexically and never visited."
            retention="Scan history entries are retained for up to 180 days or removed sooner upon account erasure."
            aiNotice="Personal details are redacted before optional external AI explanation, which runs only when explicitly permitted."
          />

          {(user?.is_demo || user?.is_evaluation) && (
            <div
              role="note"
              className="mb-4 rounded-md border border-border bg-sky-100/60 px-3.5 py-2.5 text-xs text-muted-foreground"
            >
              {user?.is_demo
                ? "Demo mode runs the full ML and heuristic threat scanner locally and uses deterministic explanations without sending judge inputs to external LLM services."
                : "Evaluation accounts run the full ML and rule-based threat scanner locally with deterministic explanations by default."}
            </div>
          )}
          <form onSubmit={(e) => void handleAnalyze(e)} className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {EXAMPLE_INPUTS.map((sample) => (
                <Button
                  key={sample.id}
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={analyzing}
                  onClick={() => {
                    setContent(sample.content);
                    setUrlInput(sample.url);
                    setContentError(null);
                    setUrlError(null);
                    setSubmitError(null);
                  }}
                >
                  {sample.label}
                </Button>
              ))}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={analyzing}
                onClick={() => {
                  setContent("");
                  setUrlInput("");
                  setContentError(null);
                  setUrlError(null);
                  setSubmitError(null);
                  setResult(null);
                }}
              >
                Clear
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="scan-content">Message text (optional if URL provided)</Label>
                <span className="text-xs text-muted-foreground">
                  {content.length.toLocaleString()} / {MAX_CONTENT_LENGTH.toLocaleString()}
                </span>
              </div>
              <textarea
                id="scan-content"
                rows={4}
                maxLength={MAX_CONTENT_LENGTH}
                placeholder="Paste email body, SMS text, or chat message..."
                value={content}
                aria-invalid={Boolean(contentError)}
                onChange={(e) => {
                  setContent(e.target.value);
                  if (contentError) setContentError(null);
                  if (submitError) setSubmitError(null);
                }}
                className={cn(
                  "w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors duration-150 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35",
                  contentError && "border-danger ring-2 ring-danger/25",
                )}
              />
              {contentError && <p className="text-xs text-danger">{contentError}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="scan-url">Suspicious URL (optional, http or https)</Label>
              <Input
                id="scan-url"
                type="text"
                inputMode="url"
                maxLength={MAX_URL_LENGTH}
                placeholder="https://portal.example.test/login"
                value={urlInput}
                aria-invalid={Boolean(urlError)}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                  if (submitError) setSubmitError(null);
                }}
              />
              {urlError && <p className="text-xs text-danger">{urlError}</p>}
            </div>

            <MotionFeedbackBanner show={Boolean(submitError)} tone="danger">
              {submitError}
            </MotionFeedbackBanner>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-muted-foreground">
                Only a short 200-character preview and hash are kept in your scan history.
              </span>
              <Button type="submit" disabled={analyzing}>
                {analyzing ? "Analyzing..." : "Analyze"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {analyzing && (
        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle>Running threat analysis</CardTitle>
            <CardDescription>
              Evaluating message patterns, URL structure, and plain-language summary...
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TableRowsSkeleton rows={3} />
          </CardContent>
        </Card>
      )}

      {!analyzing && result && visuals && (
        <Card accent={visuals.cardAccent} className="shadow-md">
          <CardHeader className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Scan result</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                {result.category && (
                  <AnalysisCategoryBadge category={result.category} />
                )}
                <ThreatClassificationBadge classification={result.classification} />
                <Badge variant="outline">{result.input_type}</Badge>
              </div>
            </div>
            <CardDescription className="text-foreground">
              {result.explanation}
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-foreground">
                  Estimated risk score
                </span>
                <span className="text-base font-semibold text-foreground">
                  <MotionCountUp value={result.risk_score} duration={0.65} /> / 100
                </span>
              </div>
              <MotionProgressBar
                percent={result.risk_score}
                barClassName={visuals.barClassName}
              />
              {typeof result.threat_score === "number" && result.threat_score > 0 && (
                <p className="text-xs text-muted-foreground">
                  Threatening-language score: {result.threat_score} / 100
                </p>
              )}
            </div>

            {lastScannedUrl && <SafeUrlDisplay url={lastScannedUrl} />}

            {result.warnings.length > 0 && (
              <div className="rounded-md border border-warning/30 bg-warning-subtle px-3.5 py-2.5 text-xs text-warning">
                {result.warnings.join(" ")}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-md border border-border bg-background p-4">
                <h2 className="mb-2.5 text-sm font-semibold text-foreground">
                  What we noticed
                </h2>
                {result.signals.length === 0 ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    No elevated risk indicators were triggered during this scan.
                  </p>
                ) : (
                  <ul className="space-y-2.5 text-xs leading-relaxed">
                    {result.signals.map((signal, idx) => (
                      <li key={`${signal.code}-${idx}`} className="flex flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">
                            {signal.label}
                          </span>
                          {signal.source && (
                            <Badge variant="outline" className="capitalize">
                              {signal.source}
                            </Badge>
                          )}
                        </div>
                        <span className="text-muted-foreground">
                          {signal.evidence}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-md border border-border bg-background p-4">
                <h2 className="mb-2.5 text-sm font-semibold text-foreground">
                  What to do
                </h2>
                <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                  {result.recommendations.map((rec) => (
                    <li key={rec} className="flex gap-2">
                      <span aria-hidden="true">-</span>
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 text-xs text-muted-foreground">
                <p>
                  This check looks for scams and threatening language. It is an automated estimate, not a guarantee. When in doubt, submit an incident report.
                </p>
                <details className="text-[11px]">
                  <summary className="cursor-pointer font-medium text-primary hover:underline">
                    Technical check details
                  </summary>
                  <p className="mt-1 text-muted-foreground">
                    Analysis engine: {result.model_version}
                    {result.threat_model_version ? ` · Harassment/threat rules: ${result.threat_model_version}` : ""}
                  </p>
                </details>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handleReportFromScan}
              >
                <ShieldAlert className="size-4" strokeWidth={1.5} />
                Report this as an incident
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/70 px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">
                Build preventive habits without sending your scanned text externally:
              </span>
              <Link
                href={
                  result.category === "threat_harassment"
                    ? "/app/awareness?module=incident_reporting"
                    : result.signals.some((s) =>
                          `${s.code} ${s.label}`.toLowerCase().includes("upi") ||
                          `${s.code} ${s.label}`.toLowerCase().includes("money"),
                        )
                      ? "/app/awareness?module=upi_payments"
                      : "/app/awareness?module=phishing"
                }
                className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
              >
                <BookOpen className="size-3.5" aria-hidden="true" />
                <span>
                  {result.category === "threat_harassment"
                    ? "Learn safe threat & extortion reporting (M9)"
                    : "Practice spotting phishing & payment scams (M9)"}
                </span>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Recent scans ({historyTotal})</CardTitle>
              <CardDescription>
                Your personal scan history (previews limited to 200 characters, non-clickable plain text)
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={historyLoading}
              onClick={() => void refreshHistory(historyOffset)}
            >
              <RefreshCw
                className={cn(
                  "size-3.5",
                  historyLoading && "animate-spin motion-reduce:animate-none",
                )}
                strokeWidth={1.5}
              />
              Refresh
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {historyLoading ? (
            <TableRowsSkeleton rows={4} />
          ) : historyError ? (
            <div className="flex flex-col items-start gap-3 py-4 text-sm">
              <p className="text-danger">{historyError}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void refreshHistory(historyOffset)}
              >
                Try again
              </Button>
            </div>
          ) : historyItems.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No recent scans recorded yet. Submit a link or message above to create your first check.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {historyItems.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ThreatClassificationBadge classification={item.classification} />
                      <span className="text-xs font-medium text-foreground">
                        {item.risk_score} / 100
                      </span>
                      <Badge variant="outline">{item.input_type}</Badge>
                    </div>
                    <p className="break-words font-mono text-xs text-foreground">
                      {item.input_preview}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatPortalDateTime(item.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {!historyLoading && !historyError && historyTotal > HISTORY_LIMIT && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
              <span>
                Page {pageNumber} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={historyOffset === 0}
                  onClick={() => {
                    setHistoryLoading(true);
                    setHistoryOffset(Math.max(0, historyOffset - HISTORY_LIMIT));
                  }}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={historyOffset + HISTORY_LIMIT >= historyTotal}
                  onClick={() => {
                    setHistoryLoading(true);
                    setHistoryOffset(historyOffset + HISTORY_LIMIT);
                  }}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
