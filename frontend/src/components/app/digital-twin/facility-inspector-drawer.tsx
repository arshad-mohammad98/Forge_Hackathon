"use client";

import Link from "next/link";
import { ArrowRight, Building2, Layers, ShieldAlert, Users, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CAMPUS_FACILITY_MAP } from "@/lib/digital-twin/scenarios";
import type { CampusNodeId, FacilityRuntimeState } from "@/lib/digital-twin/types";
import { HEALTH_VISUALS } from "./status-helpers";

interface FacilityInspectorDrawerProps {
  facility: FacilityRuntimeState;
  onSelectDependency: (nodeId: CampusNodeId) => void;
  linkedM7Scenario?: string;
  onCloseMobileSheet?: () => void;
}

export function FacilityInspectorDrawer({
  facility,
  onSelectDependency,
  linkedM7Scenario,
  onCloseMobileSheet,
}: FacilityInspectorDrawerProps) {
  const {
    definition,
    healthState,
    loadPct,
    statusSummary,
    operationalImpact,
    recommendedAction,
    affectedServices,
  } = facility;
  const visual = HEALTH_VISUALS[healthState];
  const StatusIcon = visual.icon;

  return (
    <Card accent="blue" className="h-full" data-testid="facility-inspector-card">
      <CardHeader className="border-b border-border pb-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{definition.shortCode}</Badge>
              <Badge variant={visual.badgeVariant} className="gap-1">
                <StatusIcon className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{visual.label}</span>
              </Badge>
            </div>
            <CardTitle className="mt-1.5 flex items-center gap-2 text-base">
              <Building2 className="size-4 text-primary shrink-0" strokeWidth={1.7} aria-hidden="true" />
              <span className="truncate">{definition.name}</span>
            </CardTitle>
            <CardDescription className="mt-0.5 text-xs leading-snug">
              {definition.zone} · {definition.roleSummary}
            </CardDescription>
          </div>
          {onCloseMobileSheet && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onCloseMobileSheet}
              aria-label="Close facility details"
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-2.5 pt-2.5 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border bg-background/70 p-2">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Users className="size-3.5 text-primary" strokeWidth={1.6} aria-hidden="true" />
              <span>Fictional users</span>
            </div>
            <p className="mt-0.5 font-serif text-lg font-semibold tabular-nums text-foreground">
              ~{definition.fictionalUsersCount}
            </p>
          </div>

          <div className="rounded-md border border-border bg-background/70 p-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Service load</span>
              <span className="font-medium tabular-nums text-foreground">{loadPct}%</span>
            </div>
            <div
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-subtle"
              role="progressbar"
              aria-valuenow={loadPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Simulated facility service load"
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${loadPct}%`,
                  backgroundColor: visual.svgRoof,
                }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-1 rounded-md border border-border bg-surface p-2.5">
          <p className="text-xs font-semibold text-foreground">Current simulated status</p>
          <p className="text-xs leading-snug text-foreground">{statusSummary}</p>
          <p className="text-xs leading-snug text-muted-foreground">
            <span className="font-medium text-foreground">Operational impact: </span>
            {operationalImpact}
          </p>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold text-foreground">
            Monitored fictional services
          </p>
          <div className="flex flex-wrap gap-1.5">
            {affectedServices.map((svc) => (
              <Badge key={svc} variant="secondary" className="text-[11px]">
                {svc}
              </Badge>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Layers className="size-3.5 text-primary" strokeWidth={1.6} aria-hidden="true" />
            <span>Connected campus facilities</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {definition.dependencyIds.map((depId) => {
              const dep = CAMPUS_FACILITY_MAP[depId];
              if (!dep) return null;
              return (
                <button
                  key={depId}
                  type="button"
                  onClick={() => onSelectDependency(depId)}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary hover:bg-primary-tint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{dep.shortCode}</span>
                  <span className="text-muted-foreground">{dep.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-md border border-border bg-primary-tint/45 p-3">
          <div className="flex items-start gap-2">
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0 text-primary"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <div>
              <p className="text-xs font-semibold text-primary-dark">
                Recommended administrative coordination step
              </p>
              <p className="mt-1 text-xs leading-relaxed text-foreground">
                {recommendedAction}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
          <Link
            href={
              linkedM7Scenario
                ? `/app/security-monitoring?scenario=${encodeURIComponent(linkedM7Scenario)}`
                : "/app/security-monitoring"
            }
            className={buttonVariants({ variant: "outline", size: "xs" })}
          >
            <span>Open M7 Monitoring</span>
            <ArrowRight className="size-3" strokeWidth={1.6} aria-hidden="true" />
          </Link>
          <Link
            href="/app/threat-graph"
            className={buttonVariants({ variant: "ghost", size: "xs" })}
          >
            Threat Graph (M4)
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
