import type {
  CorrelationConfidence,
  GraphEdgeType,
  GraphNodeType,
} from "@/lib/api/threat-graph";

export interface GraphCanvasPalette {
  surface: string;
  background: string;
  border: string;
  ink: string;
  muted: string;
  incidentFill: string;
  incidentTint: string;
  campaignFill: string;
  campaignTint: string;
  domainFill: string;
  domainBorder: string;
  domainTint: string;
  patternFill: string;
  patternTint: string;
  departmentFill: string;
  departmentTint: string;
}

function readToken(
  styles: CSSStyleDeclaration,
  token: string,
  fallbackCssVar: string,
): string {
  return styles.getPropertyValue(token).trim() || fallbackCssVar;
}

export function resolveGraphCanvasPalette(): GraphCanvasPalette {
  if (typeof window === "undefined") {
    return {
      surface: "Canvas",
      background: "Canvas",
      border: "GrayText",
      ink: "CanvasText",
      muted: "GrayText",
      incidentFill: "Highlight",
      incidentTint: "Canvas",
      campaignFill: "Mark",
      campaignTint: "Canvas",
      domainFill: "Highlight",
      domainBorder: "CanvasText",
      domainTint: "Canvas",
      patternFill: "Highlight",
      patternTint: "Canvas",
      departmentFill: "Highlight",
      departmentTint: "Canvas",
    };
  }
  const styles = window.getComputedStyle(document.documentElement);
  return {
    surface: readToken(styles, "--surface", "white"),
    background: readToken(styles, "--background", "white"),
    border: readToken(styles, "--border", "lightgray"),
    ink: readToken(styles, "--foreground", "black"),
    muted: readToken(styles, "--muted-foreground", "gray"),
    incidentFill: readToken(styles, "--primary", "royalblue"),
    incidentTint: readToken(styles, "--primary-tint", "aliceblue"),
    campaignFill: readToken(styles, "--danger", "crimson"),
    campaignTint: readToken(styles, "--danger-subtle", "mistyrose"),
    domainFill: readToken(styles, "--amber", "orange"),
    domainBorder: readToken(styles, "--amber-dark", "darkorange"),
    domainTint: readToken(styles, "--amber-tint", "cornsilk"),
    patternFill: readToken(styles, "--violet", "slateblue"),
    patternTint: readToken(styles, "--violet-tint", "lavender"),
    departmentFill: readToken(styles, "--teal", "teal"),
    departmentTint: readToken(styles, "--teal-tint", "lightcyan"),
  };
}

export const NODE_TYPE_META: Record<
  GraphNodeType,
  {
    label: string;
    shapeLabel: string;
    dotClass: string;
    badgeVariant:
      | "default"
      | "destructive"
      | "amber"
      | "violet"
      | "teal"
      | "secondary";
  }
> = {
  incident: {
    label: "Incident",
    shapeLabel: "Circle",
    dotClass: "bg-primary",
    badgeVariant: "default",
  },
  potential_campaign: {
    label: "Potential campaign",
    shapeLabel: "Octagon",
    dotClass: "bg-danger",
    badgeVariant: "destructive",
  },
  domain: {
    label: "Reported domain",
    shapeLabel: "Square",
    dotClass: "bg-amber",
    badgeVariant: "amber",
  },
  message_pattern: {
    label: "Message pattern",
    shapeLabel: "Diamond",
    dotClass: "bg-violet",
    badgeVariant: "violet",
  },
  department: {
    label: "Department",
    shapeLabel: "Hexagon",
    dotClass: "bg-teal",
    badgeVariant: "teal",
  },
};

export const EDGE_TYPE_LABELS: Record<GraphEdgeType, string> = {
  shares_url: "Shares reported URL",
  shares_domain: "Shares reported domain",
  similar_message: "Similar reported message",
  belongs_to_department: "Belongs to department",
  associated_with_campaign: "Associated with potential campaign",
};

export const CONFIDENCE_BADGE_META: Record<
  CorrelationConfidence,
  { label: string; variant: "default" | "warning" | "secondary" }
> = {
  high: { label: "High confidence", variant: "default" },
  medium: { label: "Medium confidence", variant: "warning" },
  low: { label: "Low confidence", variant: "secondary" },
};
