import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

import type { IncidentSeverity } from "@/lib/api/types";
import type { FacilityHealthState } from "@/lib/digital-twin/types";

export interface HealthVisualToken {
  label: string;
  shortLabel: string;
  badgeVariant: "success" | "amber" | "destructive" | "default" | "teal";
  svgSurface: string;
  svgRoof: string;
  svgStroke: string;
  svgBadgeBg: string;
  svgBadgeText: string;
  icon: LucideIcon;
}

export const HEALTH_VISUALS: Record<FacilityHealthState, HealthVisualToken> = {
  healthy: {
    label: "Healthy",
    shortLabel: "OK",
    badgeVariant: "success",
    svgSurface: "var(--surface)",
    svgRoof: "var(--sky-200)",
    svgStroke: "var(--success)",
    svgBadgeBg: "var(--success-subtle)",
    svgBadgeText: "var(--success)",
    icon: CheckCircle2,
  },
  attention_required: {
    label: "Attention Required",
    shortLabel: "Attn",
    badgeVariant: "amber",
    svgSurface: "var(--amber-tint)",
    svgRoof: "var(--amber)",
    svgStroke: "var(--amber-dark)",
    svgBadgeBg: "var(--amber-tint)",
    svgBadgeText: "var(--amber-dark)",
    icon: AlertTriangle,
  },
  disrupted: {
    label: "Disrupted",
    shortLabel: "Alert",
    badgeVariant: "destructive",
    svgSurface: "var(--danger-subtle)",
    svgRoof: "var(--danger)",
    svgStroke: "var(--danger)",
    svgBadgeBg: "var(--danger-subtle)",
    svgBadgeText: "var(--danger)",
    icon: AlertOctagon,
  },
  recovering: {
    label: "Recovering",
    shortLabel: "Rec",
    badgeVariant: "default",
    svgSurface: "var(--primary-tint)",
    svgRoof: "var(--primary)",
    svgStroke: "var(--primary-dark)",
    svgBadgeBg: "var(--primary-tint)",
    svgBadgeText: "var(--primary-dark)",
    icon: RefreshCw,
  },
  restored: {
    label: "Restored",
    shortLabel: "Safe",
    badgeVariant: "teal",
    svgSurface: "var(--teal-tint)",
    svgRoof: "var(--teal)",
    svgStroke: "var(--teal-dark)",
    svgBadgeBg: "var(--teal-tint)",
    svgBadgeText: "var(--teal-dark)",
    icon: ShieldCheck,
  },
};

export function severityBadgeVariant(
  severity: IncidentSeverity,
): "secondary" | "warning" | "coral" | "destructive" {
  switch (severity) {
    case "critical":
      return "destructive";
    case "high":
      return "coral";
    case "medium":
      return "warning";
    default:
      return "secondary";
  }
}
