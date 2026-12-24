"use client";

import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Compass,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import {
  CAMPUS_FACILITIES,
  CAMPUS_FACILITY_MAP,
  CAMPUS_WALKWAYS,
} from "@/lib/digital-twin/scenarios";
import type {
  CampusFacilityDefinition,
  CampusNodeId,
  FacilityHealthState,
  FacilityRuntimeState,
} from "@/lib/digital-twin/types";
import { HEALTH_VISUALS } from "./status-helpers";

interface CampusMapSvgProps {
  facilities: Record<CampusNodeId, FacilityRuntimeState>;
  selectedNodeId: CampusNodeId;
  onSelectNode: (nodeId: CampusNodeId) => void;
  activeFlowEdges: Array<{ from: CampusNodeId; to: CampusNodeId }>;
  isPlaying: boolean;
  prefersReduced: boolean;
}

const HEALTH_LEGEND_ORDER: readonly FacilityHealthState[] = [
  "healthy",
  "attention_required",
  "disrupted",
  "recovering",
  "restored",
];

function renderBuildingShape(
  def: CampusFacilityDefinition,
  healthState: FacilityHealthState,
  isSelected: boolean,
) {
  const token = HEALTH_VISUALS[healthState];
  const strokeWidth = isSelected ? 2.4 : 1.5;

  // Isometric helper points centered around (0, 0) local building origin
  switch (def.footprintType) {
    case "tower":
      return (
        <g>
          {/* Base administrative wings */}
          <polygon
            points="0,-16 54,10 0,34 -54,10"
            fill={token.svgSurface}
            stroke={isSelected ? "var(--primary)" : token.svgStroke}
            strokeWidth={strokeWidth}
          />
          {/* Raised center clock tower */}
          <polygon
            points="0,-52 24,-40 0,-28 -24,-40"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.3}
          />
          <polygon
            points="-24,-40 0,-28 0,4 -24,-8"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={1.2}
          />
          <polygon
            points="24,-40 0,-28 0,4 24,-8"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={1.2}
          />
          {/* Clock dial */}
          <circle
            cx="0"
            cy="-20"
            r="5"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={1.2}
          />
        </g>
      );

    case "library":
      return (
        <g>
          {/* Stepped stone plinth */}
          <polygon
            points="0,-18 50,6 0,28 -50,6"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="-40,-8 0,12 0,24 -40,4"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={1.2}
          />
          <polygon
            points="40,-8 0,12 0,24 40,4"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={1.2}
          />
          {/* Roof dome */}
          <polygon
            points="0,-32 42,-12 0,8 -42,-12"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.4}
          />
          <ellipse
            cx="0"
            cy="-16"
            rx="16"
            ry="8"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={1.3}
          />
        </g>
      );

    case "research":
      return (
        <g>
          <polygon
            points="-42,-10 0,10 0,28 -42,8"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="42,-10 0,10 0,28 42,8"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="0,-30 42,-10 0,10 -42,-10"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.4}
          />
          {/* Observatory dome accent */}
          <path
            d="M -14,-15 A 14,12 0 0,1 14,-15 Z"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={1.4}
          />
        </g>
      );

    case "relay":
      return (
        <g>
          <polygon
            points="0,-10 34,6 0,22 -34,6"
            fill={token.svgSurface}
            stroke={isSelected ? "var(--primary)" : token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <line
            x1="0"
            y1="2"
            x2="0"
            y2="-44"
            stroke={token.svgStroke}
            strokeWidth={2.5}
          />
          <circle cx="0" cy="-46" r="4.5" fill={token.svgRoof} stroke={token.svgStroke} strokeWidth={1.2} />
          <path
            d="M -13,-37 Q 0,-47 13,-37"
            fill="none"
            stroke={token.svgStroke}
            strokeWidth={1.5}
          />
          <path
            d="M -20,-30 Q 0,-44 20,-30"
            fill="none"
            stroke={token.svgStroke}
            strokeWidth={1.3}
            strokeOpacity={0.7}
          />
        </g>
      );

    case "hub":
      return (
        <g>
          <polygon
            points="-44,-14 0,8 0,28 -44,6"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="44,-14 0,8 0,28 44,6"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="0,-34 44,-14 0,8 -44,-14"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.4}
          />
          {/* Control roof louver lines */}
          <line x1="-18" y1="-16" x2="10" y2="-3" stroke="var(--surface)" strokeWidth={2} />
          <line x1="-8" y1="-21" x2="20" y2="-8" stroke="var(--surface)" strokeWidth={2} />
        </g>
      );

    case "exam":
      return (
        <g>
          <polygon
            points="-46,-12 0,10 0,28 -46,6"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="46,-12 0,10 0,28 46,6"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="0,-34 46,-12 0,10 -46,-12"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.4}
          />
          {/* Entrance pediment */}
          <polygon
            points="-12,6 0,12 0,24 -12,18"
            fill="var(--sky-200)"
            stroke={token.svgStroke}
            strokeWidth={1.1}
          />
        </g>
      );

    case "hostel":
      return (
        <g>
          <polygon
            points="-48,-14 0,10 0,32 -48,8"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="48,-14 0,10 0,32 48,8"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="0,-38 48,-14 0,10 -48,-14"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.4}
          />
          {/* Window rows */}
          <line x1="-36" y1="-1" x2="-10" y2="12" stroke={token.svgStroke} strokeWidth={1.4} strokeDasharray="4 4" />
          <line x1="10" y1="12" x2="36" y2="-1" stroke={token.svgStroke} strokeWidth={1.4} strokeDasharray="4 4" />
        </g>
      );

    case "lab":
      return (
        <g>
          <polygon
            points="-44,-12 0,10 0,28 -44,6"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="44,-12 0,10 0,28 44,6"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="0,-32 44,-12 0,10 -44,-12"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.4}
          />
          <polygon
            points="-18,-18 14,-2 4,4 -28,-12"
            fill="var(--surface)"
            fillOpacity={0.7}
            stroke={token.svgStroke}
            strokeWidth={1}
          />
        </g>
      );

    case "hall":
    default:
      return (
        <g>
          <polygon
            points="-52,-14 0,12 0,32 -52,6"
            fill="var(--surface)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="52,-14 0,12 0,32 52,6"
            fill="var(--sky-100)"
            stroke={token.svgStroke}
            strokeWidth={strokeWidth}
          />
          <polygon
            points="0,-40 52,-14 0,12 -52,-14"
            fill={token.svgRoof}
            stroke={token.svgStroke}
            strokeWidth={1.5}
          />
          <line x1="-38" y1="-2" x2="-12" y2="11" stroke={token.svgStroke} strokeWidth={1.5} strokeDasharray="5 4" />
          <line x1="12" y1="11" x2="38" y2="-2" stroke={token.svgStroke} strokeWidth={1.5} strokeDasharray="5 4" />
        </g>
      );
  }
}

export function CampusMapSvg({
  facilities,
  selectedNodeId,
  onSelectNode,
  activeFlowEdges,
  isPlaying,
  prefersReduced,
}: CampusMapSvgProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const draggingRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => Math.min(1.65, Number((prev + 0.15).toFixed(2))));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => Math.max(0.75, Number((prev - 0.15).toFixed(2))));
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    // Only drag empty background or non-button terrain
    if ((e.target as Element)?.closest("[data-facility-node='true']")) return;
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const dx = Math.max(-180, Math.min(180, drag.origX + (e.clientX - drag.startX)));
    const dy = Math.max(-140, Math.min(140, drag.origY + (e.clientY - drag.startY)));
    setPan({ x: dx, y: dy });
  };

  const handlePointerUp = () => {
    draggingRef.current = null;
  };

  const handleNodeKeyDown = (e: KeyboardEvent<SVGGElement>, id: CampusNodeId) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelectNode(id);
    }
  };

  const transformString = `translate(${480 + pan.x}, ${290 + pan.y}) scale(${zoom}) translate(-480, -290)`;

  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-sm",
        fullscreen && "fixed inset-4 z-50 shadow-lg",
      )}
    >
      {/* Map top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/80 px-3 py-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Compass className="size-4 text-primary" strokeWidth={1.6} aria-hidden="true" />
          <span className="font-medium text-foreground">
            Fictional University Digital Twin Layout
          </span>
          <span className="hidden sm:inline">· Click or Tab-Select any building</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={handleZoomOut}
            aria-label="Zoom out campus map"
          >
            <ZoomOut className="size-3.5" strokeWidth={1.6} />
          </Button>
          <span className="min-w-10 text-center text-xs tabular-nums text-muted-foreground">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={handleZoomIn}
            aria-label="Zoom in campus map"
          >
            <ZoomIn className="size-3.5" strokeWidth={1.6} />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={handleResetView}
            aria-label="Reset campus map zoom and pan"
          >
            <RotateCcw className="size-3.5" strokeWidth={1.6} />
            <span className="hidden sm:inline">Reset view</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setFullscreen((prev) => !prev)}
            aria-label={fullscreen ? "Exit fullscreen map" : "Expand map fullscreen"}
          >
            {fullscreen ? (
              <Minimize2 className="size-3.5" strokeWidth={1.6} />
            ) : (
              <Maximize2 className="size-3.5" strokeWidth={1.6} />
            )}
          </Button>
        </div>
      </div>

      {/* Isometric SVG Illustration */}
      <div className={cn("relative w-full bg-background", fullscreen ? "flex-1" : "")}>
        <svg
          viewBox="0 0 960 580"
          role="img"
          aria-label="Interactive isometric map of nine fictional campus facilities showing simulated health states"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={cn(
            "block w-full touch-pan-y select-none",
            fullscreen ? "h-full max-h-[82vh]" : "aspect-[960/580] min-h-[290px]",
          )}
        >
          <defs>
            <linearGradient id="cg-campus-ground" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--sky-100)" />
              <stop offset="100%" stopColor="var(--background)" />
            </linearGradient>
          </defs>

          <g transform={transformString}>
            {/* Campus grounds isometric lawn diamond */}
            <polygon
              points="480,36 912,286 480,548 48,286"
              fill="url(#cg-campus-ground)"
              stroke="var(--border)"
              strokeWidth={1.5}
            />
            {/* Inner Academic Quadrangle green/sky pad */}
            <polygon
              points="480,108 778,286 480,468 182,286"
              fill="var(--surface)"
              fillOpacity={0.62}
              stroke="var(--sky-200)"
              strokeWidth={1.2}
            />

            {/* Quad central fountain courtyard circle */}
            <ellipse
              cx="480"
              cy="206"
              rx="32"
              ry="17"
              fill="var(--sky-100)"
              stroke="var(--sky-300)"
              strokeWidth={1.4}
            />
            <ellipse
              cx="480"
              cy="206"
              rx="14"
              ry="7"
              fill="var(--sky-200)"
              stroke="var(--primary)"
              strokeWidth={1}
            />

            {/* Decorative Campus Trees around quad */}
            {[
              [355, 165],
              [605, 165],
              [145, 290],
              [820, 290],
              [330, 355],
              [625, 345],
              [480, 495],
            ].map(([tx, ty]) => (
              <g key={`${tx}-${ty}`} transform={`translate(${tx}, ${ty})`} aria-hidden="true">
                <ellipse cx="0" cy="8" rx="9" ry="4" fill="var(--sky-200)" />
                <circle cx="0" cy="-2" r="9" fill="var(--teal-tint)" stroke="var(--teal)" strokeWidth={1} />
              </g>
            ))}

            {/* Compass indicator top-left */}
            <g transform="translate(88, 72)" aria-hidden="true">
              <circle cx="0" cy="0" r="20" fill="var(--surface)" stroke="var(--border)" strokeWidth={1.2} />
              <polygon points="0,-13 4,2 0,-1 -4,2" fill="var(--primary)" />
              <polygon points="0,13 4,-2 0,1 -4,-2" fill="var(--sky-300)" />
              <text
                x="0"
                y="-15"
                textAnchor="middle"
                fontSize="9"
                fontWeight="600"
                fill="var(--foreground)"
              >
                N
              </text>
            </g>

            {/* Campus service walkways between facilities */}
            {CAMPUS_WALKWAYS.map(([fromId, toId]) => {
              const a = CAMPUS_FACILITY_MAP[fromId];
              const b = CAMPUS_FACILITY_MAP[toId];
              const isFlowActive = activeFlowEdges.some(
                (edge) =>
                  (edge.from === fromId && edge.to === toId) ||
                  (edge.from === toId && edge.to === fromId),
              );
              return (
                <g key={`${fromId}-${toId}`}>
                  <line
                    x1={a.isoX}
                    y1={a.isoY + 10}
                    x2={b.isoX}
                    y2={b.isoY + 10}
                    stroke={isFlowActive ? "var(--primary)" : "var(--sky-300)"}
                    strokeWidth={isFlowActive ? 3 : 2}
                    strokeOpacity={isFlowActive ? 0.92 : 0.65}
                    strokeDasharray={isFlowActive ? "7 5" : undefined}
                  >
                    {isFlowActive && isPlaying && !prefersReduced && (
                      <animate
                        attributeName="stroke-dashoffset"
                        from="24"
                        to="0"
                        dur="1.4s"
                        repeatCount="indefinite"
                      />
                    )}
                  </line>
                </g>
              );
            })}

            {/* Isometric Campus Buildings */}
            {CAMPUS_FACILITIES.map((def) => {
              const runtime = facilities[def.id];
              const state = runtime?.healthState ?? "healthy";
              const visual = HEALTH_VISUALS[state];
              const isSelected = selectedNodeId === def.id;

              return (
                <g
                  key={def.id}
                  data-facility-node="true"
                  data-node-id={def.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${def.name}: ${visual.label}. Select to inspect facility details.`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectNode(def.id)}
                  onKeyDown={(e) => handleNodeKeyDown(e, def.id)}
                  transform={`translate(${def.isoX}, ${def.isoY})`}
                  className="cursor-pointer outline-none"
                >
                  {/* Selection indicator halo */}
                  {isSelected && (
                    <ellipse
                      cx="0"
                      cy="12"
                      rx="64"
                      ry="32"
                      fill="var(--primary-tint)"
                      fillOpacity={0.65}
                      stroke="var(--primary)"
                      strokeWidth={2}
                    />
                  )}

                  {/* Subtle calm alert ring on disrupted or attention facilities (no neon/glow) */}
                  {(state === "disrupted" || state === "attention_required") && !isSelected && (
                    <ellipse
                      cx="0"
                      cy="12"
                      rx="58"
                      ry="28"
                      fill="none"
                      stroke={visual.svgStroke}
                      strokeWidth={1.6}
                      strokeDasharray="4 4"
                    />
                  )}

                  {renderBuildingShape(def, state, isSelected)}

                  {/* Compact high-contrast building label & status pill */}
                  <g transform="translate(0, 44)">
                    <rect
                      x="-68"
                      y="-11"
                      width="136"
                      height="24"
                      rx="6"
                      fill="var(--surface)"
                      stroke={isSelected ? "var(--primary)" : visual.svgStroke}
                      strokeWidth={isSelected ? 1.8 : 1.1}
                    />
                    <circle
                      cx="-55"
                      cy="1"
                      r="4.5"
                      fill={visual.svgRoof}
                      stroke={visual.svgStroke}
                      strokeWidth={1}
                    />
                    <text
                      x="-45"
                      y="4"
                      fontSize="10"
                      fontWeight="600"
                      fill="var(--foreground)"
                    >
                      {def.shortCode} · {visual.shortLabel}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Explicit multi-state legend with text + indicator dots */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/60 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {HEALTH_LEGEND_ORDER.map((state) => {
            const item = HEALTH_VISUALS[state];
            const Icon = item.icon;
            return (
              <span key={state} className="inline-flex items-center gap-1.5 text-foreground">
                <span
                  aria-hidden="true"
                  className="inline-flex size-4 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: item.svgBadgeBg,
                    color: item.svgBadgeText,
                  }}
                >
                  <Icon className="size-3" strokeWidth={2} />
                </span>
                <span>{item.label}</span>
              </span>
            );
          })}
        </div>
        <span className="text-[11px] text-muted-foreground">
          Simulated Campus Layout · All telemetry illustrative
        </span>
      </div>
    </div>
  );
}
