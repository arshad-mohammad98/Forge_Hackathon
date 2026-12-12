"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ScanSearch,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { cn } from "cn";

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

type ScanVerdict = "Phishing" | "Suspicious" | "Safe";

interface MockScanResult {
  score: number;
  verdict: ScanVerdict;
  reasons: string[];
  recommendations: string[];
}

function runMockAnalysis(rawInput: string): MockScanResult {
  const lower = rawInput.toLowerCase();
  const hasUrgency =
    /urgent|immediately|verify now|suspended|expires|tuition|refund|password|otp|2fa/.test(
      lower,
    );
  const hasUrl = /https?:\/\/|bit\.ly|tinyurl|login|sso-/.test(lower);
  const hasEduOfficial = /\.edu(\/|\s|$)/.test(lower) && !hasUrgency;

  if (hasUrgency && hasUrl) {
    return {
      score: 91,
      verdict: "Phishing",
      reasons: [
        "Urgent credential or financial action combined with an external link.",
        "Detected lookalike campus authentication or account-suspension lure.",
        "Matches high-risk patterns seen in student phishing campaigns.",
        "External destination is not verified against official institution domains.",
      ],
      recommendations: [
        "Do not click the link or enter your campus password or MFA code.",
        "Report this submission directly to your campus SOC using Report Incident.",
        "If you already signed in, change your password and revoke active sessions.",
      ],
    };
  }

  if (hasUrgency || (hasUrl && !hasEduOfficial)) {
    return {
      score: 58,
      verdict: "Suspicious",
      reasons: [
        "Contains unverified external URL or urgency markers requiring review.",
        "Sender authenticity and link destination cannot be confirmed locally.",
        "Exhibits common social-engineering phrasing patterns.",
      ],
      recommendations: [
        "Navigate to your campus portal directly via bookmarks instead of clicking.",
        "Verify with the supposed sender through an official campus channel.",
        "Submit a report if the message arrived unexpectedly.",
      ],
    };
  }

  return {
    score: 14,
    verdict: "Safe",
    reasons: [
      "No credential-harvesting language or urgent extortion markers detected.",
      "No known suspicious redirect or obfuscated short-link indicators found.",
      "Content aligns with benign informational or verified .edu messaging.",
    ],
    recommendations: [
      "Continue practicing standard caution before downloading unexpected attachments.",
      "Keep multi-factor authentication enabled on your campus account.",
    ],
  };
}

function RiskGauge({ score, verdict }: { score: number; verdict: ScanVerdict }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (score / 100) * circumference;

  const strokeColor =
    verdict === "Phishing"
      ? "stroke-danger"
      : verdict === "Suspicious"
        ? "stroke-warning"
        : "stroke-success";

  const textColor =
    verdict === "Phishing"
      ? "text-danger"
      : verdict === "Suspicious"
        ? "text-warning"
        : "text-success";

  return (
    <div className="relative flex size-28 shrink-0 items-center justify-center">
      <svg className="size-28 -rotate-90" viewBox="0 0 100 100">
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="8"
          className="stroke-muted"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className={cn("transition-all duration-300", strokeColor)}
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className={cn("font-mono text-2xl font-bold", textColor)}>
          {score}
        </span>
        <span className="font-mono text-[10px] uppercase text-muted-foreground">
          / 100
        </span>
      </div>
    </div>
  );
}

export default function ScanLinkMessagePage() {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MockScanResult | null>(null);

  function handleAnalyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim()) {
      setError("Paste a URL, email text, or message to analyze.");
      setResult(null);
      return;
    }
    setError(null);
    setResult(runMockAnalysis(input));
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Badge
          variant="outline"
          className="w-fit border-primary/35 bg-primary/10 font-mono text-[11px] uppercase tracking-wider text-primary"
        >
          Mock Scanner Prototype
        </Badge>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Scan Link or Suspicious Message
        </h1>
        <p className="text-sm text-muted-foreground">
          Preview how ML risk scoring and AI explanations help assess messages
          before you act. Results below are local mock estimates.
        </p>
      </div>

      <Card className="border-border/90 bg-card/95 shadow-xl">
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ScanSearch className="size-4 text-primary" aria-hidden="true" />
            Paste URL or Message Content
          </CardTitle>
          <CardDescription>
            Load a sample or paste text below to preview the mock risk card.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleAnalyze} className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setInput(
                    "URGENT: Your tuition refund expires tonight. Verify your campus password at https://sso-demo-it-refund.example.net/login",
                  );
                  setError(null);
                }}
              >
                Load Phishing Sample
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setInput(
                    "Please review the shared course timetable at https://portal.example.org/schedule",
                  );
                  setError(null);
                }}
              >
                Load Suspicious Sample
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setInput(
                    "Reminder: Department seminar starts at 2:00 PM in Room 302. Slides posted on https://cs.demo-it.edu/seminars",
                  );
                  setError(null);
                }}
              >
                Load Safe Sample
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="scan-input">URL or Message Text</Label>
              <textarea
                id="scan-input"
                rows={4}
                placeholder="Paste a suspicious link, email body, or SMS message..."
                value={input}
                aria-invalid={Boolean(error)}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (error) setError(null);
                }}
                className={cn(
                  "w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                  error && "border-danger ring-3 ring-danger/25",
                )}
              />
              {error && <p className="text-xs text-danger">{error}</p>}
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="lg" className="gap-2 font-semibold">
                <Sparkles className="size-4" aria-hidden="true" />
                Analyze
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {result && (
        <Card className="border-primary/35 bg-card/95 shadow-lg">
          <CardHeader className="border-b border-border/70 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {result.verdict === "Phishing" ? (
                  <ShieldAlert className="size-5 text-danger" aria-hidden="true" />
                ) : result.verdict === "Suspicious" ? (
                  <AlertTriangle
                    className="size-5 text-warning"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="size-5 text-success"
                    aria-hidden="true"
                  />
                )}
                <CardTitle className="text-lg">Mock Analysis Result</CardTitle>
              </div>
              <Badge
                variant="outline"
                className="border-warning/40 bg-warning/10 font-mono text-[11px] text-warning"
              >
                Mock Output · Not Real ML/LLM
              </Badge>
            </div>
            <CardDescription>
              Simulated prototype score for UI validation only — real ML &amp;
              Gemini checks arrive in P2.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-6 pt-6">
            <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
              <RiskGauge score={result.score} verdict={result.verdict} />
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs uppercase tracking-wider text-muted-foreground">
                    Classification
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "font-mono text-xs",
                      result.verdict === "Phishing"
                        ? "border-danger/45 bg-danger/15 text-danger"
                        : result.verdict === "Suspicious"
                          ? "border-warning/45 bg-warning/15 text-warning"
                          : "border-success/45 bg-success/15 text-success",
                    )}
                  >
                    {result.verdict}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  Estimated risk score:{" "}
                  <strong className="text-foreground">{result.score}/100</strong>
                </p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-border/80 bg-muted/30 p-4">
                <h2 className="mb-2.5 text-sm font-semibold text-foreground">
                  Explanation Reasons
                </h2>
                <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                  {result.reasons.map((reason) => (
                    <li key={reason} className="flex gap-2">
                      <span className="text-primary">•</span>
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-border/80 bg-muted/30 p-4">
                <h2 className="mb-2.5 text-sm font-semibold text-foreground">
                  Safety Recommendations
                </h2>
                <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                  {result.recommendations.map((rec) => (
                    <li key={rec} className="flex gap-2">
                      <span className="text-success">✓</span>
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {result.verdict !== "Safe" && (
              <div className="flex justify-end">
                <Link
                  href="/app/report"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Escalate via Report Incident
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
