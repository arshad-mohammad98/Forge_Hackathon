"use client";

import { Badge } from "@/components/ui/badge";
import type {
  InvestigationPriority,
  InvestigationReviewStatus,
  RecommendationStatus,
} from "@/lib/api/investigations";

const PRIORITY_META: Record<
  InvestigationPriority,
  { label: string; variant: "destructive" | "amber" | "default" | "secondary" }
> = {
  critical: { label: "Critical priority", variant: "destructive" },
  high: { label: "High priority", variant: "amber" },
  medium: { label: "Medium priority", variant: "default" },
  low: { label: "Low priority", variant: "secondary" },
};

const REVIEW_STATUS_META: Record<
  InvestigationReviewStatus,
  { label: string; variant: "default" | "warning" | "success" | "secondary" }
> = {
  active: { label: "Active", variant: "default" },
  outdated: { label: "Outdated evidence", variant: "warning" },
  reviewed: { label: "Reviewed", variant: "success" },
  archived: { label: "Archived", variant: "secondary" },
};

const RECOMMENDATION_STATUS_META: Record<
  RecommendationStatus,
  {
    label: string;
    variant: "secondary" | "warning" | "success" | "destructive" | "amber";
  }
> = {
  draft: { label: "Draft review", variant: "secondary" },
  pending: { label: "Pending approval", variant: "warning" },
  approved: { label: "Approved", variant: "success" },
  rejected: { label: "Rejected", variant: "destructive" },
  revision_requested: { label: "Revision requested", variant: "amber" },
};

export function InvestigationPriorityBadge({
  priority,
}: {
  priority: InvestigationPriority;
}) {
  const meta = PRIORITY_META[priority] ?? PRIORITY_META.medium;
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function InvestigationReviewStatusBadge({
  status,
  isOutdated,
}: {
  status: InvestigationReviewStatus;
  isOutdated?: boolean;
}) {
  const key = isOutdated ? "outdated" : status;
  const meta = REVIEW_STATUS_META[key] ?? REVIEW_STATUS_META.active;
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function RecommendationStatusBadge({
  status,
}: {
  status: RecommendationStatus;
}) {
  const meta =
    RECOMMENDATION_STATUS_META[status] ?? RECOMMENDATION_STATUS_META.draft;
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}
