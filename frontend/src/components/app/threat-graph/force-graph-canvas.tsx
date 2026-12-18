"use client";

import dynamic from "next/dynamic";
import { Component, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  ThreatGraphEdge,
  ThreatGraphNode,
} from "@/lib/api/threat-graph";
import type {
  ForceGraphCanvasControls,
  ForceGraphInnerProps,
} from "./force-graph-inner";
import {
  CONFIDENCE_BADGE_META,
  EDGE_TYPE_LABELS,
  NODE_TYPE_META,
} from "./graph-theme";

const DynamicForceGraphInner = dynamic<ForceGraphInnerProps>(
  () => import("./force-graph-inner"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[480px] w-full items-center justify-center bg-surface p-6 text-sm text-muted-foreground">
        Preparing correlation canvas...
      </div>
    ),
  },
);

interface CanvasErrorBoundaryProps {
  children: ReactNode;
  onSwitchToList: () => void;
}

interface CanvasErrorBoundaryState {
  hasError: boolean;
}

class GraphCanvasErrorBoundary extends Component<
  CanvasErrorBoundaryProps,
  CanvasErrorBoundaryState
> {
  state: CanvasErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): CanvasErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[380px] flex-col items-center justify-center gap-3 rounded-lg border border-border bg-surface p-8 text-center">
          <AlertTriangle
            className="size-6 text-warning"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h3 className="text-base font-semibold text-foreground">
            Interactive canvas could not initialize
          </h3>
          <p className="max-w-md text-sm text-muted-foreground">
            Your browser or graphics context blocked the interactive 2D graph. You
            can inspect every correlation, indicator, and potential campaign in List view.
          </p>
          <Button type="button" onClick={this.props.onSwitchToList}>
            Switch to list view
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface ForceGraphCanvasProps extends ForceGraphInnerProps {
  hoveredNode: ThreatGraphNode | null;
  hoveredEdge: ThreatGraphEdge | null;
  hoverCoords: { x: number; y: number } | null;
  showLegend: boolean;
  onSwitchToList: () => void;
}

export type { ForceGraphCanvasControls };

export function ForceGraphCanvas({
  hoveredNode,
  hoveredEdge,
  hoverCoords,
  showLegend,
  onSwitchToList,
  ...innerProps
}: ForceGraphCanvasProps) {
  const showNodeTooltip = Boolean(hoveredNode && hoverCoords);
  const showEdgeTooltip = Boolean(!hoveredNode && hoveredEdge && hoverCoords);

  const clampedLeft = Math.max(12, Math.min(480, (hoverCoords?.x ?? 20) + 14));
  const clampedTop = Math.max(12, Math.min(400, (hoverCoords?.y ?? 20) + 14));

  return (
    <div className="relative flex flex-col">
      <GraphCanvasErrorBoundary onSwitchToList={onSwitchToList}>
        <div className="relative min-h-[440px] w-full flex-1 overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
          <DynamicForceGraphInner {...innerProps} />

          {showNodeTooltip && hoveredNode && (
            <div
              role="status"
              className="pointer-events-none absolute z-20 max-w-[270px] rounded-md border border-border bg-surface p-2.5 shadow-md"
              style={{ left: clampedLeft, top: clampedTop }}
            >
              <div className="flex items-center gap-1.5">
                <Badge variant={NODE_TYPE_META[hoveredNode.type].badgeVariant}>
                  {NODE_TYPE_META[hoveredNode.type].label}
                </Badge>
              </div>
              <p className="mt-1.5 break-words text-xs font-semibold text-foreground">
                {hoveredNode.label}
              </p>
              {hoveredNode.subtitle && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {hoveredNode.subtitle}
                </p>
              )}
              <p className="mt-1 text-[10px] text-muted-foreground">
                Click node to inspect evidence
              </p>
            </div>
          )}

          {showEdgeTooltip && hoveredEdge && (
            <div
              role="status"
              className="pointer-events-none absolute z-20 max-w-[300px] rounded-md border border-border bg-surface p-2.5 shadow-md"
              style={{ left: clampedLeft, top: clampedTop }}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-foreground">
                  {EDGE_TYPE_LABELS[hoveredEdge.type]}
                </span>
                <Badge variant={CONFIDENCE_BADGE_META[hoveredEdge.confidence].variant}>
                  {CONFIDENCE_BADGE_META[hoveredEdge.confidence].label}
                </Badge>
              </div>
              <p className="mt-1 text-xs leading-snug text-muted-foreground">
                {hoveredEdge.explanation}
              </p>
            </div>
          )}

          {showLegend && (
            <div className="border-t border-border bg-background/95 px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                {(
                  [
                    "incident",
                    "potential_campaign",
                    "domain",
                    "message_pattern",
                    "department",
                  ] as const
                ).map((typeKey) => {
                  const meta = NODE_TYPE_META[typeKey];
                  return (
                    <span
                      key={typeKey}
                      className="inline-flex items-center gap-1.5"
                    >
                      <span
                        className={`size-2.5 rounded-full ${meta.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-foreground">
                        {meta.label}
                      </span>
                      <span className="text-[11px]">({meta.shapeLabel})</span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </GraphCanvasErrorBoundary>
    </div>
  );
}
