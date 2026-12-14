"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { cn } from "cn";

import { PageHeader } from "@/components/app/page-header";
import {
  MotionCountUp,
  MotionProgressBar,
} from "@/components/motion/primitives";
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
        "Detected lookalike campus authentication or account-suspension wording.",
        "Matches high-risk patterns seen in student phishing campaigns.",
        "External destination is not verified against official institution domains.",
      ],
      recommendations: [
        "Do not click the link or enter your campus password or MFA code.",
        "Submit this message to your campus security team using Report incident.",
        "If you already signed in, change your password and revoke active sessions.",
      ],
    };
  }

  if (hasUrgency || (hasUrl && !hasEduOfficial)) {
    return {
      score: 58,
      verdict: "Suspicious",
      reasons: [
        "Contains an unverified external URL or urgency wording requiring review.",
        "Sender authenticity and link destination cannot be confirmed locally.",
        "Exhibits common social-engineering phrasing patterns.",
      ],
      recommendations: [
        "Open your campus portal directly via bookmarks instead of clicking.",
        "Verify with the supposed sender through an official campus channel.",
        "Submit a report if the message arrived unexpectedly.",
      ],
    };
  }

  return {
    score: 14,
    verdict: "Safe",
    reasons: [
      "No credential-harvesting language or urgent extortion wording detected.",
      "No known suspicious redirect or short-link indicators found.",
      "Content aligns with benign informational or verified .edu messaging.",
    ],
    recommendations: [
      "Continue practicing standard caution before downloading unexpected attachments.",
      "Keep multi-factor authentication enabled on your campus account.",
    ],
  };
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
      <PageHeader
        title="Scan link or suspicious message"
        description="Preview how risk checks and explanations evaluate messages before you act. Results below are local prototype estimates."
      />

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Message or URL input</CardTitle>
          <CardDescription>
            Load a sample or paste text below to inspect mock risk findings.
          </CardDescription>
        </CardHeader>
        <CardContent>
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
                Load phishing sample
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
                Load suspicious sample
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
                Load safe sample
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="scan-input">URL or message text</Label>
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
                  "w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors duration-150 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35",
                  error && "border-danger ring-2 ring-danger/25",
                )}
              />
              {error && <p className="text-xs text-danger">{error}</p>}
            </div>

            <div className="flex justify-end">
              <Button type="submit">Analyze</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {result && (
        <Card
          accent={
            result.verdict === "Phishing"
              ? "coral"
              : result.verdict === "Suspicious"
                ? "amber"
                : "teal"
          }
          className="shadow-md"
        >
          <CardHeader className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Mock analysis result</CardTitle>
              <div className="flex items-center gap-2">
                <Badge
                  variant={
                    result.verdict === "Phishing"
                      ? "destructive"
                      : result.verdict === "Suspicious"
                        ? "warning"
                        : "success"
                  }
                >
                  {result.verdict}
                </Badge>
                <Badge variant="secondary">Prototype estimate</Badge>
              </div>
            </div>
            <CardDescription>
              Simulated local output only; backend ML and language model checks
              arrive in a later phase.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-foreground">
                  Estimated risk score
                </span>
                <span className="text-base font-medium text-foreground">
                  <MotionCountUp value={result.score} duration={0.7} /> / 100
                </span>
              </div>
              <MotionProgressBar
                percent={result.score}
                barClassName={
                  result.verdict === "Phishing"
                    ? "bg-danger"
                    : result.verdict === "Suspicious"
                      ? "bg-warning"
                      : "bg-success"
                }
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-md border border-border bg-background p-4">
                <h2 className="mb-2.5 text-sm font-semibold text-foreground">
                  Findings
                </h2>
                <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                  {result.reasons.map((reason) => (
                    <li key={reason} className="flex gap-2">
                      <span aria-hidden="true">-</span>
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-md border border-border bg-background p-4">
                <h2 className="mb-2.5 text-sm font-semibold text-foreground">
                  Recommended actions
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

            {result.verdict !== "Safe" && (
              <div className="flex justify-end">
                <Link
                  href="/app/report"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Escalate via Report incident
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
