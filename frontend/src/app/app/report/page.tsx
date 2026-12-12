"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { CheckCircle2, FileUp, ShieldAlert } from "lucide-react";

import { useMockIncidents } from "@/components/app/mock-incidents-context";
import { StatusBadge, TypeBadge } from "@/components/app/incident-badges";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  INCIDENT_TYPE_LABELS,
  type IncidentType,
  type MockIncident,
} from "@/lib/mock-data";
import { validateProfileImage } from "@/lib/validation";
import { cn } from "cn";

const INCIDENT_TYPE_OPTIONS: { value: IncidentType; label: string }[] = [
  { value: "phishing", label: INCIDENT_TYPE_LABELS.phishing },
  { value: "suspicious_login", label: INCIDENT_TYPE_LABELS.suspicious_login },
  { value: "malware", label: INCIDENT_TYPE_LABELS.malware },
  { value: "data_exposure", label: INCIDENT_TYPE_LABELS.data_exposure },
  { value: "other", label: INCIDENT_TYPE_LABELS.other },
];

interface ReportErrors {
  type?: string;
  description?: string;
  suspiciousUrl?: string;
  screenshot?: string;
}

export default function ReportIncidentPage() {
  const { submitMockIncident } = useMockIncidents();

  const [type, setType] = useState<IncidentType | "">("");
  const [description, setDescription] = useState("");
  const [suspiciousUrl, setSuspiciousUrl] = useState("");
  const [screenshotName, setScreenshotName] = useState("");
  const [errors, setErrors] = useState<ReportErrors>({});
  const [submittedIncident, setSubmittedIncident] =
    useState<MockIncident | null>(null);

  function validate(): ReportErrors {
    const next: ReportErrors = {};
    if (!type) {
      next.type = "Select an incident type.";
    }
    if (!description.trim()) {
      next.description = "Please describe what happened.";
    } else if (description.trim().length < 15) {
      next.description = "Provide at least 15 characters so analysts have context.";
    }
    const trimmedUrl = suspiciousUrl.trim();
    if (trimmedUrl && !/^https?:\/\/\S+$/i.test(trimmedUrl)) {
      next.suspiciousUrl = "Enter a valid URL starting with http:// or https://";
    }
    if (errors.screenshot) {
      next.screenshot = errors.screenshot;
    }
    return next;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const created = submitMockIncident({
      type: type as IncidentType,
      description: description.trim(),
      suspiciousUrl: suspiciousUrl.trim() || undefined,
      screenshotName: screenshotName || undefined,
    });
    setSubmittedIncident(created);
    setErrors({});
  }

  function handleReset() {
    setType("");
    setDescription("");
    setSuspiciousUrl("");
    setScreenshotName("");
    setErrors({});
    setSubmittedIncident(null);
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex flex-col gap-2">
        <Badge
          variant="outline"
          className="w-fit border-primary/35 bg-primary/10 font-mono text-[11px] uppercase tracking-wider text-primary"
        >
          Prototype Submission
        </Badge>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Report a Security Incident
        </h1>
        <p className="text-sm text-muted-foreground">
          Submit suspicious emails, links, unexpected login alerts, or device
          anomalies to your institution&apos;s security team (mock state only).
        </p>
      </div>

      {submittedIncident ? (
        <Card className="border-success/45 bg-card/95 shadow-lg">
          <CardHeader className="gap-3 border-b border-border/70 pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-success">
                <CheckCircle2 className="size-5" aria-hidden="true" />
                <span className="font-mono text-xs uppercase tracking-wider">
                  Mock Incident Logged
                </span>
              </div>
              <StatusBadge status={submittedIncident.status} />
            </div>
            <CardTitle className="text-xl">
              Report submitted —{" "}
              <span className="font-mono text-primary">
                {submittedIncident.id}
              </span>
            </CardTitle>
            <CardDescription>
              Prototype submission recorded in local client state. No data was
              sent to any backend server.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <TypeBadge type={submittedIncident.type} />
              <span>·</span>
              <span>Department: {submittedIncident.department}</span>
              {submittedIncident.screenshotName && (
                <>
                  <span>·</span>
                  <span>Screenshot: {submittedIncident.screenshotName}</span>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href={`/app/reports/${submittedIncident.id}`}
                className={buttonVariants({ variant: "default" })}
              >
                View Report Details
              </Link>
              <Button type="button" variant="outline" onClick={handleReset}>
                Submit Another Report
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border/90 bg-card/95 shadow-xl">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              Incident Details
            </CardTitle>
            <CardDescription>
              Provide clear context so AI triage and campus analysts can assess
              the report quickly.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-6">
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="report-type">
                  Incident Type <span className="text-danger">*</span>
                </Label>
                <Select
                  items={INCIDENT_TYPE_OPTIONS}
                  value={type || null}
                  onValueChange={(next) => {
                    setType((next as IncidentType) ?? "");
                    if (errors.type) {
                      setErrors((prev) => ({ ...prev, type: undefined }));
                    }
                  }}
                >
                  <SelectTrigger
                    id="report-type"
                    aria-invalid={Boolean(errors.type)}
                    className={cn(
                      "h-9 w-full bg-input/25 text-sm",
                      errors.type && "border-danger ring-2 ring-danger/25",
                    )}
                  >
                    <SelectValue placeholder="Select incident type" />
                  </SelectTrigger>
                  <SelectContent align="start">
                    {INCIDENT_TYPE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.type && (
                  <p className="text-xs text-danger">{errors.type}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="report-description">
                  Description <span className="text-danger">*</span>
                </Label>
                <textarea
                  id="report-description"
                  rows={5}
                  placeholder="Describe the suspicious email, message, login prompt, or activity you observed..."
                  value={description}
                  aria-invalid={Boolean(errors.description)}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (errors.description) {
                      setErrors((prev) => ({
                        ...prev,
                        description: undefined,
                      }));
                    }
                  }}
                  className={cn(
                    "w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                    errors.description &&
                      "border-danger ring-3 ring-danger/25",
                  )}
                />
                {errors.description && (
                  <p className="text-xs text-danger">{errors.description}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="report-url">Suspicious URL</Label>
                  <span className="text-[11px] text-muted-foreground">
                    Optional
                  </span>
                </div>
                <Input
                  id="report-url"
                  type="url"
                  placeholder="https://example-phish.net/login"
                  value={suspiciousUrl}
                  aria-invalid={Boolean(errors.suspiciousUrl)}
                  onChange={(e) => {
                    setSuspiciousUrl(e.target.value);
                    if (errors.suspiciousUrl) {
                      setErrors((prev) => ({
                        ...prev,
                        suspiciousUrl: undefined,
                      }));
                    }
                  }}
                />
                {errors.suspiciousUrl && (
                  <p className="text-xs text-danger">{errors.suspiciousUrl}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="report-screenshot">Screenshot Upload</Label>
                  <span className="text-[11px] text-muted-foreground">
                    Optional (UI only)
                  </span>
                </div>
                <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-muted/25 p-3">
                  <Input
                    id="report-screenshot"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      const fileError = validateProfileImage(file);
                      if (fileError) {
                        setScreenshotName("");
                        setErrors((prev) => ({
                          ...prev,
                          screenshot: fileError.replace(
                            "Profile picture",
                            "Screenshot",
                          ),
                        }));
                      } else {
                        setScreenshotName(file ? file.name : "");
                        setErrors((prev) => ({
                          ...prev,
                          screenshot: undefined,
                        }));
                      }
                    }}
                  />
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <FileUp className="size-3.5 text-primary" aria-hidden="true" />
                    <span>
                      {screenshotName
                        ? `Selected file: ${screenshotName}`
                        : "PNG, JPG, or WebP up to 2 MB (kept local in UI prototype)."}
                    </span>
                  </div>
                </div>
                {errors.screenshot && (
                  <p className="text-xs text-danger">{errors.screenshot}</p>
                )}
              </div>

              <div className="flex justify-end border-t border-border/70 pt-4">
                <Button type="submit" size="lg" className="font-semibold">
                  Submit Incident Report
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
