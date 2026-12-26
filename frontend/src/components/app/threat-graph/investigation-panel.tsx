"use client";

import Link from "next/link";
import {
  Bot,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Focus,
  Info,
  Network,
  PanelRightClose,
  Sparkles,
  X,
} from "lucide-react";

import {
  AnalysisCategoryBadge,
  SeverityBadge,
  StatusBadge,
  TypeBadge,
  getClassificationVisuals,
} from "@/components/app/incident-badges";
import { formatPortalDateTime } from "@/components/app/portal-states";
import { SafeUrlDisplay } from "@/components/app/safe-url-display";
import { MotionProgressBar } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  CampaignDetail,
  EvidenceItem,
  ThreatGraphEdge,
  ThreatGraphNode,
} from "@/lib/api/threat-graph";
import { pluralCount } from "@/lib/format";
import {
  CONFIDENCE_BADGE_META,
  EDGE_TYPE_LABELS,
  NODE_TYPE_META,
} from "./graph-theme";

interface InvestigationPanelProps {
  selectedNode: ThreatGraphNode | null;
  selectedEdge: ThreatGraphEdge | null;
  allNodes: ThreatGraphNode[];
  campaigns: CampaignDetail[];
  neighborhoodFocused: boolean;
  desktopOpen: boolean;
  mobileOpen: boolean;
  onSelectNodeById: (nodeId: string) => void;
  onToggleNeighborhoodFocus: () => void;
  onClearSelection: () => void;
  onCollapseDesktop: () => void;
  onCloseMobile: () => void;
}

const STRENGTH_LABEL: Record<EvidenceItem["strength"], string> = {
  strong: "Strong evidence",
  supporting: "Supporting evidence",
  contextual: "Contextual evidence",
  structural: "Department link",
};

const PRIORITY_BADGE_VARIANT: Record<
  CampaignDetail["investigation_priority"],
  "destructive" | "warning" | "secondary"
> = {
  high: "destructive",
  medium: "warning",
  low: "secondary",
};

function EvidenceList({ items }: { items: EvidenceItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-2">
      {items.map((ev, idx) => (
        <div
          key={`${ev.code}-${ev.related_incident_id ?? ""}-${idx}`}
          className="rounded-md border border-border bg-background p-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-semibold text-foreground">
              {STRENGTH_LABEL[ev.strength]}
            </span>
            <div className="flex items-center gap-1.5">
              {ev.related_incident_reference && (
                <Badge variant="secondary">{ev.related_incident_reference}</Badge>
              )}
              <span className="text-[11px] text-muted-foreground">
                +{ev.weight} pts
              </span>
            </div>
          </div>
          <p className="mt-1 leading-relaxed text-muted-foreground">
            {ev.explanation}
          </p>
        </div>
      ))}
    </div>
  );
}

function PanelBody({
  selectedNode,
  selectedEdge,
  allNodes,
  campaigns,
  neighborhoodFocused,
  onSelectNodeById,
  onToggleNeighborhoodFocus,
  onClearSelection,
}: Omit<
  InvestigationPanelProps,
  "desktopOpen" | "mobileOpen" | "onCollapseDesktop" | "onCloseMobile"
>) {
  if (selectedEdge) {
    const srcNode = allNodes.find((n) => n.id === selectedEdge.source);
    const tgtNode = allNodes.find((n) => n.id === selectedEdge.target);
    const confMeta = CONFIDENCE_BADGE_META[selectedEdge.confidence];

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{EDGE_TYPE_LABELS[selectedEdge.type]}</Badge>
          <Badge variant={confMeta.variant}>{confMeta.label}</Badge>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Relationship explanation
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {selectedEdge.explanation}
          </p>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Heuristic evidence score: {selectedEdge.score} (deterministic signal weight, not ML probability).
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {srcNode && (
            <button
              type="button"
              onClick={() => onSelectNodeById(srcNode.id)}
              className="rounded-md border border-border bg-background p-2 text-left transition-colors hover:bg-accent"
            >
              <span className="block text-[11px] text-muted-foreground">
                Source node
              </span>
              <span className="mt-0.5 block truncate text-xs font-semibold text-foreground">
                {srcNode.label}
              </span>
            </button>
          )}
          {tgtNode && (
            <button
              type="button"
              onClick={() => onSelectNodeById(tgtNode.id)}
              className="rounded-md border border-border bg-background p-2 text-left transition-colors hover:bg-accent"
            >
              <span className="block text-[11px] text-muted-foreground">
                Target node
              </span>
              <span className="mt-0.5 block truncate text-xs font-semibold text-foreground">
                {tgtNode.label}
              </span>
            </button>
          )}
        </div>

        <div>
          <h4 className="mb-2 text-xs font-semibold text-foreground">
            Supporting evidence
          </h4>
          <EvidenceList items={selectedEdge.evidence} />
        </div>
      </div>
    );
  }

  if (!selectedNode) {
    const incidentNodes = allNodes
      .filter((n) => n.type === "incident" && n.incident)
      .slice(0, 5);

    return (
      <div className="space-y-4">
        <div className="rounded-md border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground">
          <div className="flex items-start gap-2">
            <Info
              className="mt-0.5 size-4 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <p className="font-medium text-foreground">
                Select any node or relationship edge
              </p>
              <p className="mt-1">
                Click an incident, reported domain, message pattern, department, or
                potential campaign on the canvas to highlight connected reports and
                review the exact evidence linking them.
              </p>
            </div>
          </div>
        </div>

        {campaigns.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold text-foreground">
              Potential campaigns ({campaigns.length})
            </h3>
            <div className="mt-2 space-y-2">
              {campaigns.map((camp) => (
                <button
                  key={camp.id}
                  type="button"
                  onClick={() => onSelectNodeById(camp.id)}
                  className="w-full rounded-md border border-border bg-background p-2.5 text-left transition-colors hover:bg-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="destructive">{camp.badge_label}</Badge>
                    <Badge variant={PRIORITY_BADGE_VARIANT[camp.investigation_priority]}>
                      {camp.investigation_priority} priority
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-foreground">
                    {camp.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {pluralCount(camp.incident_count, "incident")} across{" "}
                    {pluralCount(camp.department_count, "department")}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {incidentNodes.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold text-foreground">
              Most connected incidents
            </h3>
            <div className="mt-2 space-y-1.5">
              {incidentNodes.map((n) => {
                const inc = n.incident!;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectNodeById(n.id)}
                    className="flex w-full items-center justify-between rounded-md border border-border bg-background px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">
                        {inc.reference}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {pluralCount(inc.related_incidents.length, "link")} · {inc.department_name || "General"}
                      </p>
                    </div>
                    <ChevronRight
                      className="size-4 shrink-0 text-muted-foreground"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  const nodeMeta = NODE_TYPE_META[selectedNode.type];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={nodeMeta.badgeVariant}>{nodeMeta.label}</Badge>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant={neighborhoodFocused ? "default" : "outline"}
            size="sm"
            onClick={onToggleNeighborhoodFocus}
          >
            <Focus className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            {neighborhoodFocused ? "Show full graph" : "Focus neighborhood"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearSelection}
          >
            Clear
          </Button>
        </div>
      </div>

      {selectedNode.type === "incident" && selectedNode.incident && (
        <IncidentDetailView
          node={selectedNode}
          onSelectNodeById={onSelectNodeById}
        />
      )}

      {selectedNode.type === "domain" && selectedNode.domain && (
        <DomainDetailView
          node={selectedNode}
          onSelectNodeById={onSelectNodeById}
        />
      )}

      {selectedNode.type === "message_pattern" && selectedNode.message_pattern && (
        <PatternDetailView
          node={selectedNode}
          onSelectNodeById={onSelectNodeById}
        />
      )}

      {selectedNode.type === "potential_campaign" && selectedNode.campaign && (
        <CampaignDetailView
          campaign={selectedNode.campaign}
          onSelectNodeById={onSelectNodeById}
        />
      )}

      {selectedNode.type === "department" && selectedNode.department && (
        <DepartmentDetailView
          node={selectedNode}
          onSelectNodeById={onSelectNodeById}
        />
      )}
    </div>
  );
}

function IncidentDetailView({
  node,
  onSelectNodeById,
}: {
  node: ThreatGraphNode;
  onSelectNodeById: (nodeId: string) => void;
}) {
  const inc = node.incident!;
  const riskScore = inc.ai_risk_score;
  const clsVis = getClassificationVisuals(inc.ai_classification);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-serif text-lg font-semibold text-foreground">
            {inc.reference}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href={`/app/ai-analyst?source_type=incident&incident_id=${encodeURIComponent(inc.id)}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Sparkles className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Generate investigation brief
            </Link>
            <Link
              href={`/app/incidents/${inc.id}`}
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              Open incident
              <ExternalLink className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <TypeBadge type={inc.type} />
          <AnalysisCategoryBadge category={inc.category} />
          <SeverityBadge severity={inc.severity} />
          <StatusBadge status={inc.status} />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Department</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {inc.department_name || "Unassigned"}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Reported</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatPortalDateTime(inc.created_at)}
          </dd>
        </div>
      </dl>

      {riskScore !== null && riskScore !== undefined && (
        <div className="rounded-md border border-border bg-background p-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-foreground">Existing AI risk score</span>
            <span className="font-semibold text-foreground">{riskScore} / 100</span>
          </div>
          <MotionProgressBar
            percent={riskScore}
            barClassName={clsVis.barClassName}
            trackClassName="mt-1.5"
          />
        </div>
      )}

      {(inc.sanitized_domains.length > 0 || inc.sanitized_urls.length > 0) && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-foreground">
            Related indicators (non-clickable)
          </h4>
          {inc.sanitized_domains.map((host) => (
            <button
              key={host}
              type="button"
              onClick={() => onSelectNodeById(`dom:${host}`)}
              className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-left font-mono text-xs text-foreground transition-colors hover:bg-accent"
            >
              {host}
            </button>
          ))}
          {inc.sanitized_urls.map((safeUrl) => (
            <SafeUrlDisplay key={safeUrl} url={safeUrl} />
          ))}
        </div>
      )}

      {inc.associated_campaign_titles.length > 0 && (
        <div className="space-y-1.5">
          <h4 className="text-xs font-semibold text-foreground">
            Associated potential campaigns
          </h4>
          {inc.associated_campaign_ids.map((cid, idx) => (
            <button
              key={cid}
              type="button"
              onClick={() => onSelectNodeById(cid)}
              className="flex w-full items-center justify-between rounded-md border border-danger/30 bg-danger-subtle/60 px-2.5 py-2 text-left text-xs font-medium text-danger transition-colors hover:bg-danger-subtle"
            >
              <span>{inc.associated_campaign_titles[idx] || cid}</span>
              <ChevronRight className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <div>
        <h4 className="mb-2 text-xs font-semibold text-foreground">
          Related incidents ({inc.related_incidents.length})
        </h4>
        {inc.related_incidents.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No correlated incidents observed within the current filter window.
          </p>
        ) : (
          <div className="space-y-2">
            {inc.related_incidents.map((peer) => {
              const confMeta = CONFIDENCE_BADGE_META[peer.confidence];
              return (
                <div
                  key={peer.incident_id}
                  className="rounded-md border border-border bg-background p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectNodeById(`inc:${peer.incident_id}`)}
                      className="font-semibold text-primary hover:underline"
                    >
                      {peer.reference}
                    </button>
                    <Badge variant={confMeta.variant}>{confMeta.label}</Badge>
                  </div>
                  <p className="mt-1 leading-relaxed text-muted-foreground">
                    {peer.explanation}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{peer.department_name || "General"}</span>
                    <Link
                      href={`/app/incidents/${peer.incident_id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      Inspect report
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {inc.evidence.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-semibold text-foreground">
            Evidence summary
          </h4>
          <EvidenceList items={inc.evidence} />
        </div>
      )}
    </div>
  );
}

function DomainDetailView({
  node,
  onSelectNodeById,
}: {
  node: ThreatGraphNode;
  onSelectNodeById: (nodeId: string) => void;
}) {
  const dom = node.domain!;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-xs font-semibold text-muted-foreground">
          Sanitized reported hostname
        </h3>
        <div className="mt-1.5">
          <SafeUrlDisplay url={dom.hostname} />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Related reports</dt>
          <dd className="mt-0.5 text-base font-semibold text-foreground">
            {dom.incident_count}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Highest AI score</dt>
          <dd className="mt-0.5 text-base font-semibold text-foreground">
            {dom.highest_risk_score !== null && dom.highest_risk_score !== undefined
              ? `${dom.highest_risk_score} / 100`
              : "—"}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">First reported</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatPortalDateTime(dom.earliest_report_at)}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Last reported</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatPortalDateTime(dom.latest_report_at)}
          </dd>
        </div>
      </dl>

      {dom.department_names.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            Associated departments
          </h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {dom.department_names.map((dept) => (
              <Badge key={dept} variant="teal">
                {dept}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {dom.sanitized_urls.length > 0 && (
        <div className="space-y-1.5">
          <h4 className="text-xs font-semibold text-foreground">
            Sanitized URL paths (query values removed)
          </h4>
          {dom.sanitized_urls.map((u) => (
            <SafeUrlDisplay key={u} url={u} />
          ))}
        </div>
      )}

      <div>
        <h4 className="mb-2 text-xs font-semibold text-foreground">
          Related incidents
        </h4>
        <RelatedIncidentRefList
          items={dom.related_incidents}
          onSelectNodeById={onSelectNodeById}
        />
      </div>
    </div>
  );
}

function PatternDetailView({
  node,
  onSelectNodeById,
}: {
  node: ThreatGraphNode;
  onSelectNodeById: (nodeId: string) => void;
}) {
  const pat = node.message_pattern!;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-serif text-lg font-semibold text-foreground">
          {pat.label}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {pat.explanation}
        </p>
      </div>

      {pat.key_terms.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            Normalized key terms
          </h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {pat.key_terms.map((term) => (
              <Badge key={term} variant="violet">
                {term}
              </Badge>
            ))}
          </div>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">First seen</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatPortalDateTime(pat.earliest_report_at)}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Last seen</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatPortalDateTime(pat.latest_report_at)}
          </dd>
        </div>
      </dl>

      <div>
        <h4 className="mb-2 text-xs font-semibold text-foreground">
          Matching incidents ({pat.incident_count})
        </h4>
        <RelatedIncidentRefList
          items={pat.related_incidents}
          onSelectNodeById={onSelectNodeById}
        />
      </div>
    </div>
  );
}

function CampaignDetailView({
  campaign,
  onSelectNodeById,
}: {
  campaign: CampaignDetail;
  onSelectNodeById: (nodeId: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="destructive">{campaign.badge_label}</Badge>
          <Badge variant={PRIORITY_BADGE_VARIANT[campaign.investigation_priority]}>
            {campaign.investigation_priority} priority
          </Badge>
        </div>
        <h3 className="mt-2 font-serif text-lg font-semibold text-foreground">
          {campaign.title}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {campaign.evidence_summary}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href={`/app/ai-analyst?source_type=campaign&campaign_id=${encodeURIComponent(campaign.id)}`}
            className={buttonVariants({ variant: "default", size: "sm" })}
          >
            <Bot className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            Analyze campaign
          </Link>
          <Link
            href={`/app/ai-analyst?source_type=campaign&campaign_id=${encodeURIComponent(campaign.id)}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Open AI Analyst
          </Link>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Related incidents</dt>
          <dd className="mt-0.5 text-base font-semibold text-foreground">
            {campaign.incident_count}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Highest AI score</dt>
          <dd className="mt-0.5 text-base font-semibold text-foreground">
            {campaign.highest_risk_score !== null && campaign.highest_risk_score !== undefined
              ? `${campaign.highest_risk_score} / 100`
              : "—"}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Earliest report</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatPortalDateTime(campaign.earliest_report_at)}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Latest report</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatPortalDateTime(campaign.latest_report_at)}
          </dd>
        </div>
      </dl>

      {campaign.affected_departments.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            Affected departments ({campaign.department_count})
          </h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {campaign.affected_departments.map((dept) => (
              <Badge key={dept} variant="teal">
                {dept}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {campaign.shared_indicators.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            Shared indicators
          </h4>
          <div className="mt-1.5 space-y-1.5">
            {campaign.shared_indicators.map((ind) => (
              <div
                key={ind}
                className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] break-all text-foreground"
              >
                {ind}
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <h4 className="mb-2 text-xs font-semibold text-foreground">
          Relationship evidence
        </h4>
        <EvidenceList items={campaign.relationship_evidence} />
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold text-foreground">
          Related incidents
        </h4>
        <RelatedIncidentRefList
          items={campaign.related_incidents}
          onSelectNodeById={onSelectNodeById}
        />
      </div>

      <div className="rounded-md border border-warning/30 bg-warning-subtle/60 p-3 text-xs leading-relaxed text-warning">
        <p className="font-semibold">Uncertainty &amp; limitations</p>
        <p className="mt-1">{campaign.uncertainty_explanation}</p>
      </div>
    </div>
  );
}

function DepartmentDetailView({
  node,
  onSelectNodeById,
}: {
  node: ThreatGraphNode;
  onSelectNodeById: (nodeId: string) => void;
}) {
  const dept = node.department!;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-serif text-lg font-semibold text-foreground">
          {dept.name}
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Contextual department node. Shared department alone never triggers a threat correlation link.
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Correlated incidents</dt>
          <dd className="mt-0.5 text-base font-semibold text-foreground">
            {dept.incident_count}
          </dd>
        </div>
        <div className="rounded-md border border-border bg-background p-2.5">
          <dt className="text-muted-foreground">Associated campaigns</dt>
          <dd className="mt-0.5 text-base font-semibold text-foreground">
            {dept.campaign_count}
          </dd>
        </div>
      </dl>

      <div>
        <h4 className="mb-2 text-xs font-semibold text-foreground">
          Department incidents
        </h4>
        <RelatedIncidentRefList
          items={dept.related_incidents}
          onSelectNodeById={onSelectNodeById}
        />
      </div>
    </div>
  );
}

function RelatedIncidentRefList({
  items,
  onSelectNodeById,
}: {
  items: CampaignDetail["related_incidents"];
  onSelectNodeById: (nodeId: string) => void;
}) {
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex flex-col gap-1.5 rounded-md border border-border bg-background p-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => onSelectNodeById(`inc:${item.id}`)}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              <Crosshair className="size-3" strokeWidth={1.6} aria-hidden="true" />
              {item.reference}
            </button>
            <div className="flex items-center gap-1">
              <SeverityBadge severity={item.severity} />
              <StatusBadge status={item.status} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              {item.department_name || "General"} · {formatPortalDateTime(item.created_at)}
            </span>
            <Link
              href={`/app/incidents/${item.id}`}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Open incident
              <ExternalLink className="size-3" strokeWidth={1.6} aria-hidden="true" />
            </Link>
          </div>
        </div>
      ))}
    </div>
  );
}

export function InvestigationPanel({
  selectedNode,
  selectedEdge,
  allNodes,
  campaigns,
  neighborhoodFocused,
  desktopOpen,
  mobileOpen,
  onSelectNodeById,
  onToggleNeighborhoodFocus,
  onClearSelection,
  onCollapseDesktop,
  onCloseMobile,
}: InvestigationPanelProps) {
  const title = selectedEdge
    ? "Relationship detail"
    : selectedNode
      ? NODE_TYPE_META[selectedNode.type].label
      : "Investigation panel";

  return (
    <>
      {/* Desktop Collapsible Right Panel */}
      {desktopOpen && (
        <aside
          aria-label="Investigation details"
          className="hidden w-[380px] shrink-0 lg:block xl:w-[400px]"
        >
          <Card className="sticky top-20 max-h-[calc(100vh-6.5rem)] overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border py-3">
              <div className="flex items-center gap-2">
                <Network
                  className="size-4 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <CardTitle className="text-sm">{title}</CardTitle>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Collapse investigation panel"
                onClick={onCollapseDesktop}
              >
                <PanelRightClose
                  className="size-4"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              </Button>
            </CardHeader>
            <CardContent className="max-h-[calc(100vh-11rem)] overflow-y-auto pt-4">
              <PanelBody
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                allNodes={allNodes}
                campaigns={campaigns}
                neighborhoodFocused={neighborhoodFocused}
                onSelectNodeById={onSelectNodeById}
                onToggleNeighborhoodFocus={onToggleNeighborhoodFocus}
                onClearSelection={onClearSelection}
              />
            </CardContent>
          </Card>
        </aside>
      )}

      {/* Mobile Bottom Sheet / Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Investigation drawer"
        >
          <button
            type="button"
            aria-label="Close detail drawer"
            className="fixed inset-0 bg-ink/30"
            onClick={onCloseMobile}
          />
          <div className="fixed inset-x-0 bottom-0 flex max-h-[82vh] flex-col rounded-t-xl border-t border-border bg-surface shadow-lg">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <Network
                  className="size-4 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-foreground">
                  {title}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Close detail drawer"
                onClick={onCloseMobile}
              >
                <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
              </Button>
            </div>
            <div className="overflow-y-auto p-4">
              <PanelBody
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                allNodes={allNodes}
                campaigns={campaigns}
                neighborhoodFocused={neighborhoodFocused}
                onSelectNodeById={onSelectNodeById}
                onToggleNeighborhoodFocus={onToggleNeighborhoodFocus}
                onClearSelection={onClearSelection}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
