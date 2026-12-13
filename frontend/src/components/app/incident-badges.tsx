import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import {
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
} from "@/lib/api/types";

const SEVERITY_STYLES: Record<IncidentSeverity, string> = {
  critical: "border-danger/45 bg-danger/15 text-danger",
  high: "border-warning/45 bg-warning/15 text-warning",
  medium: "border-primary/40 bg-primary/15 text-primary",
  low: "border-border bg-muted/60 text-muted-foreground",
};

const STATUS_STYLES: Record<IncidentStatus, string> = {
  new: "border-primary/40 bg-primary/15 text-primary",
  under_review: "border-warning/45 bg-warning/15 text-warning",
  investigating: "border-danger/40 bg-danger/15 text-danger",
  resolved: "border-success/45 bg-success/15 text-success",
  closed: "border-border bg-muted/60 text-muted-foreground",
};

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-mono text-[11px] capitalize",
        SEVERITY_STYLES[severity],
      )}
    >
      {severity}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: IncidentStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn("font-mono text-[11px]", STATUS_STYLES[status])}
    >
      {INCIDENT_STATUS_LABELS[status]}
    </Badge>
  );
}

export function TypeBadge({ type }: { type: IncidentType }) {
  return (
    <Badge
      variant="outline"
      className="border-border bg-secondary/70 font-mono text-[11px] text-secondary-foreground"
    >
      {INCIDENT_TYPE_LABELS[type]}
    </Badge>
  );
}
