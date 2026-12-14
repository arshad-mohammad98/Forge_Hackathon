"use client";

import { motion } from "motion/react";

import { useSafeReducedMotion } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import {
  ANALYSIS_CATEGORY_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  THREAT_CLASSIFICATION_LABELS,
  type AnalysisCategory,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
  type ThreatClassification,
} from "@/lib/api/types";
import { MOTION_DURATIONS, MOTION_EASE, type PaletteTone } from "@/lib/motion";

const SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

const TYPE_VARIANTS: Record<
  IncidentType,
  "coral" | "amber" | "violet" | "teal" | "secondary"
> = {
  phishing: "coral",
  suspicious_login: "amber",
  malware: "violet",
  data_exposure: "teal",
  other: "secondary",
};

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  const prefersReduced = useSafeReducedMotion();
  const variant =
    severity === "critical"
      ? "destructive"
      : severity === "high"
        ? "warning"
        : "secondary";

  return (
    <motion.span
      key={severity}
      initial={prefersReduced ? false : { opacity: 0.45, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASE }}
      className="inline-flex"
    >
      <Badge variant={variant}>{SEVERITY_LABELS[severity]}</Badge>
    </motion.span>
  );
}

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const prefersReduced = useSafeReducedMotion();
  const variant = status === "resolved" ? "success" : "secondary";

  return (
    <motion.span
      key={status}
      initial={prefersReduced ? false : { opacity: 0.45, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASE }}
      className="inline-flex"
    >
      <Badge variant={variant}>{INCIDENT_STATUS_LABELS[status]}</Badge>
    </motion.span>
  );
}

export function TypeBadge({ type }: { type: IncidentType }) {
  return <Badge variant={TYPE_VARIANTS[type]}>{INCIDENT_TYPE_LABELS[type]}</Badge>;
}

export function getClassificationVisuals(classification: string | null | undefined): {
  label: string;
  badgeVariant: "success" | "warning" | "destructive" | "secondary";
  barClassName: string;
  cardAccent: PaletteTone;
} {
  if (classification === "threatening") {
    return {
      label: THREAT_CLASSIFICATION_LABELS.threatening,
      badgeVariant: "destructive",
      barClassName: "bg-danger",
      cardAccent: "coral",
    };
  }
  if (classification === "concerning") {
    return {
      label: THREAT_CLASSIFICATION_LABELS.concerning,
      badgeVariant: "warning",
      barClassName: "bg-warning",
      cardAccent: "amber",
    };
  }
  if (classification === "phishing") {
    return {
      label: THREAT_CLASSIFICATION_LABELS.phishing,
      badgeVariant: "destructive",
      barClassName: "bg-danger",
      cardAccent: "coral",
    };
  }
  if (classification === "suspicious") {
    return {
      label: THREAT_CLASSIFICATION_LABELS.suspicious,
      badgeVariant: "warning",
      barClassName: "bg-warning",
      cardAccent: "amber",
    };
  }
  if (classification === "safe") {
    return {
      label: THREAT_CLASSIFICATION_LABELS.safe,
      badgeVariant: "success",
      barClassName: "bg-success",
      cardAccent: "teal",
    };
  }
  return {
    label: classification ? classification : "Pending",
    badgeVariant: "secondary",
    barClassName: "bg-primary",
    cardAccent: "blue",
  };
}

export function getAnalysisCategoryLabel(
  category: AnalysisCategory | string | null | undefined,
): string {
  if (category === "scam_phishing") return ANALYSIS_CATEGORY_LABELS.scam_phishing;
  if (category === "threat_harassment") return ANALYSIS_CATEGORY_LABELS.threat_harassment;
  if (category === "none") return ANALYSIS_CATEGORY_LABELS.none;
  return "Unclassified";
}

export function AnalysisCategoryBadge({
  category,
}: {
  category: AnalysisCategory | string | null | undefined;
}) {
  const label = getAnalysisCategoryLabel(category);
  const variant =
    category === "threat_harassment"
      ? "coral"
      : category === "scam_phishing"
        ? "amber"
        : "secondary";
  return <Badge variant={variant}>{label}</Badge>;
}

export function ThreatClassificationBadge({
  classification,
}: {
  classification: ThreatClassification | string | null | undefined;
}) {
  const visuals = getClassificationVisuals(classification);
  return <Badge variant={visuals.badgeVariant}>{visuals.label}</Badge>;
}
