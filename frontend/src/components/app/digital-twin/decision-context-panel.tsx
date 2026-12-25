"use client";

import { AlertTriangle, CheckCircle2, Clock3, ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  CampusNodeId,
  FacilityRuntimeState,
  SimulationDecisionCheckpoint,
  SimulationDecisionOption,
} from "@/lib/digital-twin/types";

interface DecisionContextPanelProps {
  checkpoint: SimulationDecisionCheckpoint | null;
  timeLabel: string;
  situationSummary: string;
  facilities: Record<CampusNodeId, FacilityRuntimeState>;
  lastDecisionFeedback: {
    optionLabel: string;
    consequenceSummary: string;
  } | null;
  onChooseOption: (checkpointId: string, option: SimulationDecisionOption) => void;
  onInspectFacility?: (nodeId: CampusNodeId) => void;
}

export function DecisionContextPanel({
  checkpoint,
  timeLabel,
  situationSummary,
  facilities,
  lastDecisionFeedback,
  onChooseOption,
  onInspectFacility,
}: DecisionContextPanelProps) {
  const impactedNodes = Object.values(facilities).filter(
    (f) => f.healthState === "disrupted" || f.healthState === "attention_required",
  );

  if (!checkpoint) {
    return (
      <Card accent="blue" className="h-full" data-testid="decision-idle-panel">
        <CardHeader className="border-b border-border pb-3">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="outline">Simulation running / steady</Badge>
            <span className="text-xs tabular-nums text-muted-foreground">
              {timeLabel}
            </span>
          </div>
          <CardTitle className="mt-1.5 text-base">Decision context</CardTitle>
          <CardDescription className="text-xs">
            No pending administrative decision at this step.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-4 text-xs">
          {lastDecisionFeedback ? (
            <div className="rounded-md border border-teal/40 bg-teal-tint/45 p-3">
              <div className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 size-4 shrink-0 text-teal-dark"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-teal-dark">
                    Selected action applied
                  </p>
                  <p className="mt-1 font-medium text-foreground">
                    {lastDecisionFeedback.optionLabel}
                  </p>
                  <p className="mt-1 leading-relaxed text-muted-foreground">
                    {lastDecisionFeedback.consequenceSummary}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <p className="rounded-md border border-border bg-background/70 p-3 leading-relaxed text-muted-foreground">
              Advance or press Start to reach upcoming administrative checkpoints while keeping all 9 campus buildings visible on the left.
            </p>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card
      accent="amber"
      className="flex h-full flex-col border-amber/60 bg-surface"
      data-testid="decision-checkpoint-card"
    >
      <CardHeader className="border-b border-border pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <Badge variant="amber" className="gap-1">
            <AlertTriangle className="size-3" strokeWidth={2} aria-hidden="true" />
            <span>Action required</span>
          </Badge>
          <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-muted-foreground">
            <Clock3 className="size-3" aria-hidden="true" />
            Deadline: {timeLabel}
          </span>
        </div>
        <CardTitle className="mt-1.5 text-sm font-semibold">{checkpoint.title}</CardTitle>
        <CardDescription className="text-xs leading-snug text-foreground">
          {checkpoint.question}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex-1 space-y-2 overflow-y-auto pt-2.5 text-xs">
        <div className="rounded-md border border-border bg-background/70 p-2">
          <p className="font-semibold text-foreground">Current situation</p>
          <p className="mt-0.5 leading-snug text-muted-foreground">
            {situationSummary}
          </p>
          {impactedNodes.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <span className="text-[11px] font-medium text-foreground">
                Affected:
              </span>
              {impactedNodes.map((node) => (
                <button
                  key={node.definition.id}
                  type="button"
                  onClick={() => onInspectFacility?.(node.definition.id)}
                  className="inline-flex items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-foreground hover:border-primary"
                >
                  <ShieldAlert className="size-2.5 text-amber-dark" aria-hidden="true" />
                  <span>{node.definition.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Response Options with Strictly Equal Visual Prominence (zero pre-highlighting) */}
        <div className="space-y-2">
          {checkpoint.options.map((opt, idx) => (
            <div
              key={opt.id}
              className="rounded-lg border border-border bg-background/45 p-2.5 transition-colors hover:border-primary/60 hover:bg-surface"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  Option {idx + 1}
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  Est. prep: ~{opt.coordinationTimeMinutes} min
                </span>
              </div>
              <p className="mt-0.5 text-xs font-semibold leading-snug text-foreground">
                {opt.label}
              </p>
              <div className="mt-1.5 space-y-0.5 border-t border-border/70 pt-1 text-[11px] text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">Cost: </span>
                  {opt.resourceCost}
                </p>
                <p>
                  <span className="font-medium text-foreground">Trade-off: </span>
                  {opt.serviceTradeoff}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-2 h-7 w-full justify-center text-xs font-medium"
                data-testid={`decision-option-${opt.id}`}
                onClick={() => onChooseOption(checkpoint.id, opt)}
              >
                Select response
              </Button>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
