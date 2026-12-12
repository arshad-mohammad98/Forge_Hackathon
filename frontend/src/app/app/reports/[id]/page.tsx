"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Bot, Eye, FileImage, Lock, ShieldCheck } from "lucide-react";
import { cn } from "cn";

import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { useMockIncidents } from "@/components/app/mock-incidents-context";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { INCIDENT_STATUS_LABELS, INCIDENT_STATUS_ORDER } from "@/lib/mock-data";

export default function ReadOnlyReportDetailPage() {
  const params = useParams<{ id: string }>();
  const { incidents } = useMockIncidents();
  const incident = incidents.find((item) => item.id === params.id);

  if (!incident) {
    return (
      <div className="mx-auto max-w-4xl">
        <Card className="border-border/80 bg-card/90">
          <CardHeader>
            <CardTitle>Report Not Found</CardTitle>
            <CardDescription>
              The requested mock report ID ({params.id}) does not exist in local
              prototype state.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href="/app/reports"
              className={buttonVariants({ variant: "outline" })}
            >
              Back to My Reports
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const publicNotes = incident.notes.filter((note) => !note.internalOnly);
  const currentStepIndex = INCIDENT_STATUS_ORDER.indexOf(incident.status);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/app/reports"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "gap-1.5",
          )}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to My Reports
        </Link>
        <Badge
          variant="outline"
          className="gap-1.5 border-border bg-muted/50 font-mono text-[11px] text-muted-foreground"
        >
          <Lock className="size-3" aria-hidden="true" />
          Read-Only Reporter View
        </Badge>
      </div>

      {/* Header Card */}
      <Card className="border-border/90 bg-card/95">
        <CardHeader className="gap-3 border-b border-border/70 pb-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-primary">
              {incident.id}
            </span>
            <TypeBadge type={incident.type} />
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
          </div>
          <CardTitle className="text-xl">{incident.title}</CardTitle>
          <CardDescription>
            Submitted {incident.reportedAt} · Department: {incident.department}
          </CardDescription>
        </CardHeader>

        {/* Read-only Status Stepper */}
        <CardContent className="pt-5">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Triage Progress
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {INCIDENT_STATUS_ORDER.map((step, index) => {
              const reached = index <= currentStepIndex;
              const isCurrent = index === currentStepIndex;
              return (
                <div
                  key={step}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-center text-xs font-medium",
                    isCurrent
                      ? "border-primary bg-primary/15 text-primary"
                      : reached
                        ? "border-success/40 bg-success/10 text-success"
                        : "border-border/70 bg-muted/30 text-muted-foreground",
                  )}
                >
                  {INCIDENT_STATUS_LABELS[step]}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Evidence & AI Summary */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card className="border-border/80 bg-card/90">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="text-base">Submitted Evidence</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pt-4 text-sm">
            <p className="leading-relaxed text-muted-foreground">
              {incident.description}
            </p>
            {incident.suspiciousUrl && (
              <div className="rounded-lg border border-border/80 bg-muted/35 p-2.5">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  Submitted URL
                </p>
                <p className="mt-0.5 break-all font-mono text-xs text-warning">
                  {incident.suspiciousUrl}
                </p>
              </div>
            )}
            {incident.screenshotName && (
              <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-muted/35 p-2.5 text-xs text-muted-foreground">
                <FileImage
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>Screenshot: {incident.screenshotName}</span>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="size-4 text-primary" aria-hidden="true" />
              AI Assessment Summary
            </CardTitle>
            <CardDescription>
              Mock triage score: {incident.aiRiskScore}/100
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
              {incident.aiReasons.map((reason) => (
                <li key={reason} className="flex gap-2">
                  <span className="text-primary">•</span>
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Public Updates from Analysts */}
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Eye className="size-4 text-primary" aria-hidden="true" />
            Updates from Campus Security
          </CardTitle>
          <CardDescription>
            Only analyst notes marked visible to reporter appear here.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {publicNotes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No public analyst updates posted yet. Your report is queued for
              review.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {publicNotes.map((note) => (
                <div
                  key={note.id}
                  className="rounded-lg border border-border/75 bg-muted/30 p-3 text-sm"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {note.author}
                    </span>
                    <span className="font-mono">{note.createdAt}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {note.content}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {incident.resolution.summary && (
        <Card className="border-success/40 bg-card/90">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-success">
              <ShieldCheck className="size-4" aria-hidden="true" />
              Resolution Summary
            </CardTitle>
            {incident.resolution.outcome && (
              <CardDescription>{incident.resolution.outcome}</CardDescription>
            )}
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {incident.resolution.summary}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
