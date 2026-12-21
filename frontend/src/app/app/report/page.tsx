"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Trash2 } from "lucide-react";

import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { PageHeader } from "@/components/app/page-header";
import { TableRowsSkeleton } from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import { CollectionPrivacyNotice } from "@/components/privacy/collection-notice";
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
  getReporterIncidentDetail,
  submitIncident,
  type IncidentCreateResponse,
} from "@/lib/api/incidents";
import { INCIDENT_TYPE_LABELS, type IncidentType } from "@/lib/api/types";
import { formatApiError } from "@/lib/api/error-messages";
import { useAuth } from "@/lib/auth";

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

const ALLOWED_PREFILL_TYPES = new Set<IncidentType>([
  "phishing",
  "suspicious_login",
  "malware",
  "data_exposure",
  "other",
]);

function ReportIncidentContent() {
  const { user } = useAuth();
  const isDemo = Boolean(user?.is_demo);
  const isEvaluation = Boolean(user?.is_evaluation);
  const attachmentsDisabled = isDemo || isEvaluation;
  const searchParams = useSearchParams();
  const initialTypeParam = searchParams.get("type");
  const initialType: IncidentType | "" =
    initialTypeParam &&
    ALLOWED_PREFILL_TYPES.has(initialTypeParam as IncidentType)
      ? (initialTypeParam as IncidentType)
      : "";
  const initialDescription = searchParams.get("description") ?? "";
  const initialUrl = searchParams.get("url") ?? "";

  const [type, setType] = useState<IncidentType | "">(initialType);
  const [description, setDescription] = useState(initialDescription);
  const [suspiciousUrl, setSuspiciousUrl] = useState(initialUrl);
  const [selectedFiles, setSelectedFiles] = useState<SelectedImageFile[]>([]);
  const [errors, setErrors] = useState<ReportErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdIncident, setCreatedIncident] =
    useState<IncidentCreateResponse | null>(null);
  const [priorityNotice, setPriorityNotice] = useState<string | null>(null);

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
      setPriorityNotice(null);

      try {
        const detail = await getReporterIncidentDetail(created.id);
        if (detail.priority_notice) {
          setPriorityNotice(detail.priority_notice);
        }
      } catch {
        // Priority notice enrichment is advisory; never block confirmation.
      }
      window.dispatchEvent(new CustomEvent("cybershield:notifications-updated"));
    } catch (err) {
      setServerError(
        formatApiError(err, "Failed to submit incident report.", {
          rateLimit: "You have reached the hourly incident submission limit. Try again later.",
        }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setCreatedIncident(null);
    setPriorityNotice(null);
    setType("");
    setDescription("");
    setSuspiciousUrl("");
    setSelectedFiles([]);
    setErrors({});
    setServerError(null);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Report a security incident"
        description="Submit suspicious links, phishing messages, malware sightings, or data exposures to your institution's security team."
      />

      {createdIncident ? (
        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-lg">
                Incident submitted successfully
              </CardTitle>
              <Badge variant="default">{createdIncident.reference}</Badge>
            </div>
            <CardDescription>
              Your report has been logged for review under your institution.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4 text-sm">
            <div className="grid gap-3 rounded-md border border-border bg-background p-4 sm:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">Reference</p>
                <p className="mt-1 font-mono text-sm font-medium text-primary">
                  {createdIncident.reference}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Type</p>
                <div className="mt-1">
                  <TypeBadge type={createdIncident.type} />
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Initial severity</p>
                <div className="mt-1">
                  <SeverityBadge severity={createdIncident.severity} />
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Status</p>
                <div className="mt-1">
                  <StatusBadge status={createdIncident.status} />
                </div>
              </div>
            </div>

            {priorityNotice && (
              <div className="rounded-md border border-primary/25 bg-primary-tint px-3.5 py-2.5 text-sm text-primary-dark">
                {priorityNotice}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <Link
                href={`/app/reports/${createdIncident.id}`}
                className={buttonVariants({ variant: "default" })}
              >
                View submitted report
              </Link>
              <Link
                href="/app/reports"
                className={buttonVariants({ variant: "outline" })}
              >
                Go to my reports
              </Link>
              <Button type="button" variant="outline" onClick={handleReset}>
                Report another incident
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle>Incident evidence</CardTitle>
            <CardDescription>
              Reporter identity, institution, and department are assigned
              automatically on the server.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <CollectionPrivacyNotice
              title="Privacy notice for incident reporting"
              purpose="Submitted descriptions, optional URLs, and attachments are isolated inside your institution solely for threat investigation. Avoid entering unrelated passwords, bank card numbers, or third-party personal IDs."
              retention="Closed incidents follow institutional security retention (up to 365 days)."
              aiNotice="If external AI explanations are enabled by your opt-in consent, personal data is redacted automatically first; otherwise local templates run offline."
            />

            {serverError && (
              <div
                role="alert"
                className="mb-5 rounded-md border border-danger/30 bg-danger-subtle p-3 text-sm text-danger"
              >
                {serverError}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="inc-type">
                  Incident type<span className="text-danger">*</span>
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
                    className="w-full"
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
                  placeholder="Describe what happened, sender details, or affected systems (10-5000 characters)..."
                  value={description}
                  aria-invalid={Boolean(errors.description)}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setErrors((prev) => ({ ...prev, description: undefined }));
                  }}
                  className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35 focus-visible:outline-none"
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span className={errors.description ? "text-danger" : ""}>
                    {errors.description || "Plain text only."}
                  </span>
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
                <p className="text-xs text-muted-foreground">
                  Stored safely as text without embedded credentials and never
                  opened automatically.
                </p>
                {errors.suspiciousUrl && (
                  <p className="text-xs text-danger">{errors.suspiciousUrl}</p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="inc-files">
                  Evidence screenshots{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    (Optional, up to 3 PNG, JPEG, or WEBP images, max 5 MB each)
                  </span>
                </Label>
                {attachmentsDisabled ? (
                  <div className="rounded-md border border-border bg-background px-3.5 py-3 text-xs text-muted-foreground">
                    {isDemo
                      ? "File and document uploads are disabled in the public demo environment to avoid accepting real sensitive files. Submit the text and optional URL above to test incident workflows."
                      : "File attachments are disabled for hackathon evaluation accounts. Submit your incident text and optional URL above to evaluate persistence and triage workflows."}
                  </div>
                ) : (
                  <>
                    <label
                      htmlFor="inc-files"
                      className="flex cursor-pointer items-center justify-center rounded-md border border-dashed border-border bg-background p-4 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:border-primary hover:text-foreground"
                    >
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
                            className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface"
                          >
                            <div className="flex h-28 items-center justify-center bg-background p-2">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={entry.previewUrl}
                                alt={entry.file.name}
                                className="max-h-full max-w-full rounded-md object-contain"
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2 border-t border-border p-2">
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-foreground">
                                  {entry.file.name}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {(entry.file.size / 1024).toFixed(1)} KB
                                </p>
                              </div>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`Remove ${entry.file.name}`}
                                onClick={() => removeSelectedFile(entry.id)}
                                className="text-danger hover:bg-danger-subtle"
                              >
                                <Trash2 className="size-3.5" strokeWidth={1.5} />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex justify-end border-t border-border pt-4">
                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto"
                >
                  {submitting ? "Submitting..." : "Submit incident report"}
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
      <Suspense fallback={<TableRowsSkeleton rows={4} />}>
        <ReportIncidentContent />
      </Suspense>
    </RoleGuard>
  );
}
