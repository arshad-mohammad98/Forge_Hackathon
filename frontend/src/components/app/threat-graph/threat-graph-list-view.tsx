"use client";

import Link from "next/link";
import { Bot, Crosshair, ExternalLink, Network } from "lucide-react";

import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { formatPortalDateTime } from "@/components/app/portal-states";
import { SafeUrlDisplay } from "@/components/app/safe-url-display";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  CampaignDetail,
  IncidentNodeDetail,
  ThreatGraphNode,
} from "@/lib/api/threat-graph";
import { pluralCount } from "@/lib/format";

interface ThreatGraphListViewProps {
  nodes: ThreatGraphNode[];
  campaigns: CampaignDetail[];
  isolatedIncidents: IncidentNodeDetail[];
  onInspectNodeInGraph: (nodeId: string, switchToGraph?: boolean) => void;
}

export function ThreatGraphListView({
  nodes,
  campaigns,
  isolatedIncidents,
  onInspectNodeInGraph,
}: ThreatGraphListViewProps) {
  const incidentNodes = nodes.filter(
    (n): n is ThreatGraphNode & { incident: IncidentNodeDetail } =>
      n.type === "incident" && Boolean(n.incident),
  );
  const domainNodes = nodes.filter((n) => n.type === "domain" && n.domain);
  const patternNodes = nodes.filter(
    (n) => n.type === "message_pattern" && n.message_pattern,
  );

  return (
    <div className="space-y-6">
      {/* Potential Campaigns */}
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle className="text-base">
            Potential campaigns ({campaigns.length})
          </CardTitle>
          <CardDescription>
            Groupings generated deterministically from shared URLs, hostnames, and message terms. Heuristic clusters require administrator verification.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {campaigns.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No cohesive potential campaigns detected under current filters.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {campaigns.map((camp) => (
                <div
                  key={camp.id}
                  className="rounded-md border border-border bg-background p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="destructive">{camp.badge_label}</Badge>
                    <Badge
                      variant={
                        camp.investigation_priority === "high"
                          ? "destructive"
                          : camp.investigation_priority === "medium"
                            ? "warning"
                            : "secondary"
                      }
                    >
                      {camp.investigation_priority} priority
                    </Badge>
                  </div>
                  <h3 className="mt-2 font-serif text-base font-semibold text-foreground">
                    {camp.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {camp.evidence_summary}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{pluralCount(camp.incident_count, "incident")}</span>
                    <span>·</span>
                    <span>{pluralCount(camp.department_count, "department")}</span>
                    {camp.highest_risk_score !== null &&
                      camp.highest_risk_score !== undefined && (
                        <>
                          <span>·</span>
                          <span>Peak AI score: {camp.highest_risk_score} / 100</span>
                        </>
                      )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link
                      href={`/app/ai-analyst?source_type=campaign&campaign_id=${encodeURIComponent(camp.id)}`}
                      className={buttonVariants({ variant: "default", size: "sm" })}
                    >
                      <Bot className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      Analyze campaign
                    </Link>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onInspectNodeInGraph(camp.id, true)}
                    >
                      <Network className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      Inspect in graph
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Correlated Incidents Table */}
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle className="text-base">
            Correlated incidents ({incidentNodes.length})
          </CardTitle>
          <CardDescription>
            Keyboard-accessible relationship breakdown sorted by correlation degree and severity.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {incidentNodes.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              No correlated incidents matched the current filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-background text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Severity &amp; Status</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Links &amp; Indicators</th>
                    <th className="px-4 py-3">Reported</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {incidentNodes.map((node) => {
                    const inc = node.incident;
                    return (
                      <tr
                        key={node.id}
                        className="transition-colors hover:bg-background/70"
                      >
                        <td className="px-4 py-3 align-top">
                          <div className="font-semibold text-foreground">
                            {inc.reference}
                          </div>
                          <div className="mt-1">
                            <TypeBadge type={inc.type} />
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap gap-1.5">
                            <SeverityBadge severity={inc.severity} />
                            <StatusBadge status={inc.status} />
                          </div>
                          {inc.ai_risk_score !== null &&
                            inc.ai_risk_score !== undefined && (
                              <span className="mt-1 block text-xs text-muted-foreground">
                                AI score: {inc.ai_risk_score} / 100
                              </span>
                            )}
                        </td>
                        <td className="px-4 py-3 align-top text-xs text-muted-foreground">
                          {inc.department_name || "General"}
                        </td>
                        <td className="px-4 py-3 align-top text-xs">
                          <p className="font-medium text-foreground">
                            {pluralCount(inc.related_incidents.length, "correlated peer")}
                          </p>
                          {inc.related_incidents[0] && (
                            <p className="mt-0.5 max-w-xs text-muted-foreground">
                              {inc.related_incidents[0].explanation}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top text-xs text-muted-foreground">
                          {formatPortalDateTime(inc.created_at)}
                        </td>
                        <td className="px-4 py-3 align-top text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onInspectNodeInGraph(node.id, true)}
                            >
                              <Crosshair
                                className="size-3.5"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                              Graph
                            </Button>
                            <Link
                              href={`/app/incidents/${inc.id}`}
                              className={buttonVariants({
                                variant: "default",
                                size: "sm",
                              })}
                            >
                              Open
                              <ExternalLink
                                className="size-3"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Shared Indicators */}
      {(domainNodes.length > 0 || patternNodes.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle className="text-base">
                Shared domains ({domainNodes.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {domainNodes.map((n) => {
                const dom = n.domain!;
                return (
                  <div
                    key={n.id}
                    className="rounded-md border border-border bg-background p-3"
                  >
                    <SafeUrlDisplay url={dom.hostname} />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {pluralCount(dom.incident_count, "report")} across{" "}
                        {pluralCount(dom.department_names.length, "department")}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onInspectNodeInGraph(n.id, true)}
                      >
                        Inspect node
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle className="text-base">
                Message patterns ({patternNodes.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {patternNodes.map((n) => {
                const pat = n.message_pattern!;
                return (
                  <div
                    key={n.id}
                    className="rounded-md border border-border bg-background p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {pat.label}
                      </span>
                      <Badge variant="violet">{pat.incident_count} reports</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {pat.explanation}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {pat.key_terms.map((t) => (
                        <Badge key={t} variant="secondary">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Unrelated / Excluded Reports */}
      {isolatedIncidents.length > 0 && (
        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle className="text-base">
              Uncorrelated &amp; benign singletons ({isolatedIncidents.length})
            </CardTitle>
            <CardDescription>
              Excluded from graph clusters because they are verified benign notices or share no qualifying indicators with other reports.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 pt-4">
            {isolatedIncidents.map((inc) => (
              <Link
                key={inc.id}
                href={`/app/incidents/${inc.id}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                <span>{inc.reference}</span>
                <span className="text-muted-foreground">
                  ({inc.department_name || "General"})
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
