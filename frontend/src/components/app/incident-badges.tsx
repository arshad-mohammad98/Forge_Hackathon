import { Badge } from "@/components/ui/badge";
import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
} from "@/lib/api/types";

const SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  const variant =
    severity === "critical"
      ? "destructive"
      : severity === "high"
        ? "warning"
        : "secondary";

  return <Badge variant={variant}>{SEVERITY_LABELS[severity]}</Badge>;
}

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const variant = status === "resolved" ? "success" : "secondary";
  return <Badge variant={variant}>{INCIDENT_STATUS_LABELS[status]}</Badge>;
}

export function TypeBadge({ type }: { type: IncidentType }) {
  return <Badge variant="secondary">{INCIDENT_TYPE_LABELS[type]}</Badge>;
}
