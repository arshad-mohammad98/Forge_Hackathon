"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  Loader2,
  ShieldAlert,
  Trash2,
} from "lucide-react";

import { SeverityBadge, StatusBadge, TypeBadge } from "@/components/app/incident-badges";
import { RoleGuard } from "@/components/app/role-guard";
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
import { ApiError } from "@/lib/api";
import {
  submitIncident,
  type IncidentCreateResponse,
} from "@/lib/api/incidents";
import { INCIDENT_TYPE_LABELS, type IncidentType } from "@/lib/api/types";

const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const INCIDENT_TYPE_OPTIONS: { value: IncidentType; label: string }[] = [
  { value: "phishing", label: INCIDENT_TYPE_LABELS.phishing },
  { value: "suspicious_login", label: INCIDENT_TYPE_LABELS.suspicious_login },
  { value: "malware", label: INCIDENT_TYPE_LABELS.malware },
  { value: "data_exposure", label: INCIDENT_TYPE_LABELS.data_exposure },
  { value: "other", label: INCIDENT_TYPE_LABELS.other },
];

interface SelectedImageFile {
  id: string;
  file: File;
  previewUrl: string;
}

interface ReportErrors {
  type?: string;
  description?: string;
  suspiciousUrl?: string;
  files?: string;
}

function ReportIncidentContent() {
  const [type, setType] = useState<IncidentType | "">("");
  const [description, setDescription] = useState("");
  const [suspiciousUrl, setSuspiciousUrl] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<SelectedImageFile[]>([]);
  const [errors, setErrors] = useState<ReportErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdIncident, setCreatedIncident] =
    useState<IncidentCreateResponse | null>(null);

  const previewsRef = useRef<SelectedImageFile[]>([]);

  useEffect(() => {
    previewsRef.current = selectedFiles;
  }, [selectedFiles]);

  useEffect(() => {
    return () => {
      for (const entry of previewsRef.current) {
        URL.revokeObjectURL(entry.previewUrl);
      }
    };
  }, []);

  const handleFilesSelected = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;

    const nextList = [...selectedFiles];
    let fileErr: string | undefined;

    for (const file of Array.from(incoming)) {
      if (nextList.length >= MAX_ATTACHMENTS) {
        fileErr = `At most ${MAX_ATTACHMENTS} screenshot images can be attached per incident.`;
        break;
      }
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        fileErr = "Only PNG, JPEG, and WEBP image screenshots are allowed.";
        continue;
      }
      if (file.size === 0 || file.size > MAX_FILE_BYTES) {
        fileErr = "Each image must be between 1 byte and 5 MB.";
        continue;
      }
      nextList.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    setSelectedFiles(nextList);
    setErrors((prev) => ({ ...prev, files: fileErr }));
  };

  const removeSelectedFile = (id: string) => {
    setSelectedFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
    setErrors((prev) => ({ ...prev, files: undefined }));
  };

  const validate = (): ReportErrors => {
    const next: ReportErrors = {};
    if (!type) {
      next.type = "Select an incident category.";
    }
    const trimmedDesc = description.trim();
    if (!trimmedDesc) {
      next.description = "Please describe what happened.";
    } else if (trimmedDesc.length < 10) {
      next.description =
        "Provide at least 10 characters so analysts have context.";
    } else if (trimmedDesc.length > 5000) {
      next.description = "Description cannot exceed 5000 characters.";
    }

    const trimmedUrl = suspiciousUrl.trim();
    if (trimmedUrl) {
      if (trimmedUrl.length > 2048) {
        next.suspiciousUrl = "Suspicious URL cannot exceed 2048 characters.";
      } else if (!/^https?:\/\/\S+$/i.test(trimmedUrl)) {
        next.suspiciousUrl =
          "Enter a valid URL starting with http:// or https:// (with no spaces).";
      }
    }
    return next;
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setServerError(null);
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !type) {
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitIncident({
        type,
        description,
        suspicious_url: suspiciousUrl.trim() || null,
        files: selectedFiles.map((item) => item.file),
      });

      for (const entry of selectedFiles) {
        URL.revokeObjectURL(entry.previewUrl);
      }
      setSelectedFiles([]);
      setCreatedIncident(created);
      window.dispatchEvent(new CustomEvent("cybershield:notifications-updated"));
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.detail);
      } else {
        setServerError(
          err instanceof Error
            ? err.message
            : "Failed to submit incident report.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setCreatedIncident(null);
    setType("");
    setDescription("");
    setSuspiciousUrl("");
    setSelectedFiles([]);
    setErrors({});
    setServerError(null);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Badge
          variant="outline"
          className="border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
        >
          M2 · Incident Reporting
        </Badge>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          Report a Cybersecurity Incident
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Submit suspicious links, phishing lures, malware sightings, or data
          exposures directly to your institution&apos;s security team.
        </p>
      </div>

      {createdIncident ? (
        <Card className="border-success/45 bg-card/90 shadow-xl">
          <CardHeader className="border-b border-border/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-success">
                <CheckCircle2 className="size-5" aria-hidden="true" />
                <CardTitle className="text-xl">
                  Incident Submitted Successfully
                </CardTitle>
              </div>
              <Badge
                variant="outline"
                className="border-primary/40 bg-primary/10 font-mono text-xs text-primary"
              >
                {createdIncident.reference}
              </Badge>
            </div>
            <CardDescription className="pt-1 text-foreground/85">
              Your report has been logged for security triage under your
              institution.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4 pt-5 text-sm">
            <div className="grid gap-3 rounded-lg border border-border/80 bg-muted/25 p-4 sm:grid-cols-4">
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  Reference
                </p>
                <p className="mt-1 font-mono font-semibold text-primary">
                  {createdIncident.reference}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  Type
                </p>
                <div className="mt-1">
                  <TypeBadge type={createdIncident.type} />
                </div>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  Initial Severity
                </p>
                <div className="mt-1">
                  <SeverityBadge severity={createdIncident.severity} />
                </div>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  Status
                </p>
                <div className="mt-1">
                  <StatusBadge status={createdIncident.status} />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <Link
                href={`/app/reports/${createdIncident.id}`}
                className={buttonVariants({ variant: "default" })}
              >
                View Submitted Report
              </Link>
              <Link
                href="/app/reports"
                className={buttonVariants({ variant: "outline" })}
              >
                Go to My Reports
              </Link>
              <Button type="button" variant="outline" onClick={handleReset}>
                Report Another Incident
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border/80 bg-card/90 shadow-lg">
          <CardHeader className="border-b border-border/60">
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              Incident Evidence Form
            </CardTitle>
            <CardDescription>
              Reporter identity, institution, and department are assigned
              automatically on the server.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-6">
            {serverError && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-danger/45 bg-danger/10 p-3.5 text-sm text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="inc-type">
                  Incident Type<span className="text-danger">*</span>
                </Label>
                <Select
                  items={INCIDENT_TYPE_OPTIONS}
                  value={type || null}
                  onValueChange={(nextVal) => {
                    setType((nextVal as IncidentType) ?? "");
                    setErrors((prev) => ({ ...prev, type: undefined }));
                  }}
                >
                  <SelectTrigger
                    id="inc-type"
                    aria-invalid={Boolean(errors.type)}
                    className="h-9 w-full bg-input/25 text-sm"
                  >
                    <SelectValue placeholder="Select incident category" />
                  </SelectTrigger>
                  <SelectContent align="start">
                    {INCIDENT_TYPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.type && (
                  <p className="text-xs text-danger">{errors.type}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="inc-desc">
                  Description<span className="text-danger">*</span>
                </Label>
                <textarea
                  id="inc-desc"
                  rows={5}
                  placeholder="Describe what happened, sender details, or affected system (10–5000 characters)..."
                  value={description}
                  aria-invalid={Boolean(errors.description)}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setErrors((prev) => ({ ...prev, description: undefined }));
                  }}
                  className="w-full rounded-lg border border-input bg-input/25 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>{errors.description || "Plain text only."}</span>
                  <span>{description.trim().length} / 5000</span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="inc-url">
                  Suspicious URL{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    (Optional)
                  </span>
                </Label>
                <Input
                  id="inc-url"
                  type="url"
                  placeholder="https://suspicious-link.example.test/login"
                  value={suspiciousUrl}
                  aria-invalid={Boolean(errors.suspiciousUrl)}
                  onChange={(e) => {
                    setSuspiciousUrl(e.target.value);
                    setErrors((prev) => ({ ...prev, suspiciousUrl: undefined }));
                  }}
                />
                <p className="text-[11px] text-muted-foreground">
                  Stored safely as text without embedded credentials; never
                  fetched automatically.
                </p>
                {errors.suspiciousUrl && (
                  <p className="text-xs text-danger">{errors.suspiciousUrl}</p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="inc-files">
                  Evidence Screenshots{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    (Optional, up to 3 PNG/JPEG/WEBP images, max 5 MB each)
                  </span>
                </Label>
                <label
                  htmlFor="inc-files"
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 p-4 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                >
                  <FileUp className="size-4 text-primary" aria-hidden="true" />
                  <span>
                    Choose screenshot image(s) ({selectedFiles.length}/
                    {MAX_ATTACHMENTS} selected)
                  </span>
                  <input
                    id="inc-files"
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp"
                    disabled={selectedFiles.length >= MAX_ATTACHMENTS}
                    onChange={(e) => {
                      handleFilesSelected(e.target.files);
                      e.target.value = "";
                    }}
                    className="sr-only"
                  />
                </label>

                {errors.files && (
                  <p className="text-xs text-danger">{errors.files}</p>
                )}

                {selectedFiles.length > 0 && (
                  <div className="grid gap-3 pt-1 sm:grid-cols-3">
                    {selectedFiles.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-col overflow-hidden rounded-lg border border-border/80 bg-muted/25"
                      >
                        <div className="flex h-28 items-center justify-center bg-background/70 p-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={entry.previewUrl}
                            alt={entry.file.name}
                            className="max-h-full max-w-full rounded object-contain"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-border/60 p-2">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-medium text-foreground">
                              {entry.file.name}
                            </p>
                            <p className="font-mono text-[10px] text-muted-foreground">
                              {(entry.file.size / 1024).toFixed(1)} KB
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Remove ${entry.file.name}`}
                            onClick={() => removeSelectedFile(entry.id)}
                            className="size-7 text-danger hover:bg-danger/10"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end border-t border-border/60 pt-4">
                <Button
                  type="submit"
                  size="lg"
                  disabled={submitting}
                  className="w-full px-6 font-semibold sm:w-auto"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Submitting Incident...
                    </>
                  ) : (
                    "Submit Incident Report"
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function ReportIncidentPage() {
  return (
    <RoleGuard allowedRoles={["student", "faculty"]}>
      <ReportIncidentContent />
    </RoleGuard>
  );
}
