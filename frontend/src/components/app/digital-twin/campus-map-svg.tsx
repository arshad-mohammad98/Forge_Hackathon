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
  GitBranch,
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
  CampusNodeId,
  FacilityHealthState,
  FacilityRuntimeState,
} from "@/lib/digital-twin/types";
import { CampusBuildingArtwork, getHealthRingStyle } from "./campus-buildings";
import { HEALTH_VISUALS } from "./status-helpers";

interface CampusMapSvgProps {
  facilities: Record<CampusNodeId, FacilityRuntimeState>;
  selectedNodeId: CampusNodeId;
  onSelectNode: (nodeId: CampusNodeId) => void;
  activeFlowEdges: Array<{ from: CampusNodeId; to: CampusNodeId }>;
  isPlaying: boolean;
  prefersReduced: boolean;
  isPresentationMode?: boolean;
  isMobileViewport?: boolean;
}

const HEALTH_LEGEND_ORDER: readonly FacilityHealthState[] = [
  "healthy",
  "attention_required",
  "disrupted",
  "recovering",
  "restored",
];

// Reusable environmental coordinates
const CAMPUS_TREES: ReadonlyArray<readonly [number, number, "round" | "pine"]> = [
  [380, 128, "round"],
  [620, 128, "round"],
  [185, 198, "pine"],
  [812, 198, "pine"],
  [345, 224, "round"],
  [655, 224, "round"],
  [135, 290, "round"],
  [865, 290, "round"],
  [318, 324, "pine"],
  [682, 324, "pine"],
  [138, 382, "round"],
  [848, 382, "round"],
  [500, 448, "round"],
  [440, 472, "pine"],
  [560, 472, "pine"],
];

const CAMPUS_VEHICLES: ReadonlyArray<readonly [number, number, number]> = [
  [172, 242, -26],
  [830, 246, 26],
  [312, 434, 26],
  [695, 432, -26],
  [495, 488, -26],
];

export function CampusMapSvg({
  facilities,
  selectedNodeId,
  onSelectNode,
  activeFlowEdges,
  isPlaying,
  prefersReduced,
  isPresentationMode = false,
  isMobileViewport = false,
}: CampusMapSvgProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const [showConnections, setShowConnections] = useState(false);
  const draggingRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const handleFitCampus = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => Math.min(1.75, Number((prev + 0.15).toFixed(2))));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => Math.max(0.8, Number((prev - 0.15).toFixed(2))));
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if ((e.target as Element)?.closest("[data-facility-node='true']")) return;
    // Allow smooth native page scroll when zoomed out on touch screens
    if (e.pointerType === "touch" && zoom <= 1) return;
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
    const dx = Math.max(-200, Math.min(200, drag.origX + (e.clientX - drag.startX)));
    const dy = Math.max(-150, Math.min(150, drag.origY + (e.clientY - drag.startY)));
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

  const transformString = `translate(${500 + pan.x}, ${275 + pan.y}) scale(${zoom}) translate(-500, -275)`;
  // Tight framing minimizes vertical dead space on mobile while keeping full campus legible
  const svgViewBox = isMobileViewport ? "44 38 912 466" : "24 14 952 518";
  const pillWidth = isMobileViewport ? 168 : 150;
  const pillHeight = isMobileViewport ? 28 : 24;
  const pillFontSize = isMobileViewport ? 11.5 : 10;
  const pillDotRadius = isMobileViewport ? 4.8 : 4.2;

  return (
    <div
      data-testid="campus-map-container"
      className={cn(
        "relative flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-sm",
        fullscreen && "fixed inset-3 z-50 shadow-lg",
      )}
    >
      {/* Compact Map Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/85 px-3 py-1.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Compass className="size-4 text-primary" strokeWidth={1.6} aria-hidden="true" />
          <span className="font-semibold text-foreground">
            Campus Illustration
          </span>
          <span className="hidden md:inline">
            · Click or Tab any building to inspect
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowConnections((prev) => !prev)}
            aria-pressed={showConnections}
            className={cn(
              "h-8 px-2.5 text-xs transition-colors",
              showConnections &&
                "border-primary bg-primary-tint font-semibold text-primary-dark",
            )}
          >
            <GitBranch className="size-3.5 text-primary" strokeWidth={1.6} aria-hidden="true" />
            <span className="hidden sm:inline">Connections</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleZoomOut}
            aria-label="Zoom out campus map"
            className="h-8 min-w-8 px-2"
          >
            <ZoomOut className="size-3.5" strokeWidth={1.6} />
          </Button>
          <span className="min-w-10 text-center text-xs font-medium tabular-nums text-muted-foreground">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleZoomIn}
            aria-label="Zoom in campus map"
            className="h-8 min-w-8 px-2"
          >
            <ZoomIn className="size-3.5" strokeWidth={1.6} />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleFitCampus}
            aria-label="Fit entire campus cleanly"
            className="h-8 px-2.5 text-xs"
          >
            <RotateCcw className="size-3.5" strokeWidth={1.6} />
            <span>Fit</span>
          </Button>
          {!isPresentationMode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFullscreen((prev) => !prev)}
              aria-label={fullscreen ? "Exit fullscreen map" : "Expand map fullscreen"}
              className="h-8 min-w-8 px-2"
            >
              {fullscreen ? (
                <Minimize2 className="size-3.5" strokeWidth={1.6} />
              ) : (
                <Maximize2 className="size-3.5" strokeWidth={1.6} />
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Isometric Miniature University SVG */}
      <div
        className={cn(
          "relative w-full bg-background",
          fullscreen || isPresentationMode ? "flex-1 min-h-0" : "",
        )}
      >
        <svg
          viewBox={svgViewBox}
          role="img"
          aria-label="Interactive miniature isometric illustration of nine campus facilities showing simulated disruption and continuity states"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={cn(
            "block w-full select-none",
            zoom > 1 ? "touch-none cursor-grab active:cursor-grabbing" : "touch-pan-y",
            fullscreen || isPresentationMode
              ? "h-auto lg:h-full lg:min-h-[380px] max-h-[68vh]"
              : "h-auto lg:min-h-[410px]",
          )}
        >
          <defs>
            <linearGradient id="cg-twin-deck-top" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--twin-lawn)" />
              <stop offset="100%" stopColor="var(--twin-lawn-alt)" />
            </linearGradient>

            {/* Reusable stylized isometric tree */}
            <g id="cg-twin-tree-round">
              <ellipse cx="3" cy="8" rx="10" ry="4.5" fill="var(--twin-shadow)" />
              <line x1="0" y1="6" x2="0" y2="-3" stroke="var(--twin-roof-trim)" strokeWidth={2.2} />
              <circle cx="0" cy="-7" r="9.5" fill="var(--twin-sage)" stroke="var(--twin-sage-deep)" strokeWidth={0.9} />
              <circle cx="-3" cy="-9.5" r="5" fill="var(--twin-lawn)" fillOpacity={0.65} />
            </g>

            <g id="cg-twin-tree-pine">
              <ellipse cx="3" cy="8" rx="8" ry="4" fill="var(--twin-shadow)" />
              <line x1="0" y1="6" x2="0" y2="-1" stroke="var(--twin-roof-trim)" strokeWidth={2} />
              <polygon points="0,-20 8,-2 -8,-2" fill="var(--twin-sage)" stroke="var(--twin-sage-deep)" strokeWidth={0.85} />
              <polygon points="0,-20 0,-2 -8,-2" fill="var(--twin-lawn)" fillOpacity={0.35} />
            </g>

            <g id="cg-twin-vehicle">
              <ellipse cx="1" cy="4" rx="8" ry="3.5" fill="var(--twin-shadow)" />
              <rect x="-7" y="-2.5" width="14" height="5.5" rx="2" fill="var(--twin-vehicle)" stroke="var(--surface)" strokeWidth={0.8} />
              <rect x="-3.5" y="-4.5" width="7" height="3.2" rx="1" fill="var(--surface)" stroke="var(--twin-vehicle)" strokeWidth={0.7} />
            </g>
          </defs>

          <g transform={transformString}>
            {/* Elevated Campus Ground Deck + 3D Terrain Rim */}
            <polygon
              points="500,520 960,262 960,276 500,534 40,276 40,262"
              fill="var(--twin-ground-rim)"
            />
            <polygon
              points="500,26 960,262 500,520 40,262"
              fill="var(--twin-ground-deck)"
              stroke="var(--twin-ground-rim)"
              strokeWidth={1.3}
            />

            {/* Sage Campus Quadrangle Turf Zones */}
            <polygon
              points="500,48 924,262 500,498 76,262"
              fill="url(#cg-twin-deck-top)"
              stroke="var(--twin-sage)"
              strokeOpacity={0.3}
              strokeWidth={1}
            />

            {/* Perimeter Internal Campus Drive Loop (Soft Gray Paved Road) */}
            <polygon
              points="500,66 896,262 500,478 104,262"
              fill="none"
              stroke="var(--twin-road-shade)"
              strokeWidth={22}
              strokeLinejoin="round"
            />
            <polygon
              points="500,66 896,262 500,478 104,262"
              fill="none"
              stroke="var(--twin-road)"
              strokeWidth={18}
              strokeLinejoin="round"
            />
            <polygon
              points="500,66 896,262 500,478 104,262"
              fill="none"
              stroke="var(--twin-road-line)"
              strokeWidth={1}
              strokeDasharray="6 6"
              strokeOpacity={0.75}
            />

            {/* Approach Road from Campus Main Gatehouse */}
            <line
              x1="365"
              y1="518"
              x2="452"
              y2="452"
              stroke="var(--twin-road-shade)"
              strokeWidth={22}
            />
            <line
              x1="365"
              y1="518"
              x2="452"
              y2="452"
              stroke="var(--twin-road)"
              strokeWidth={18}
            />

            {/* Campus Entrance Arch Gate */}
            <g transform="translate(394, 492)" aria-hidden="true">
              <rect x="-18" y="-14" width="5" height="14" fill="var(--twin-wall-lit)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
              <rect x="13" y="-14" width="5" height="14" fill="var(--twin-wall-shade)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
              <rect x="-20" y="-18" width="40" height="5" rx="1.5" fill="var(--twin-glass-deep)" />
              <text x="0" y="10" textAnchor="middle" fontSize="8" fontWeight="600" fill="var(--muted-foreground)">
                CAMPUS GATE
              </text>
            </g>

            {/* Two Landscaped Campus Parking Bays (West & East) */}
            <g transform="translate(152, 342)" aria-hidden="true">
              <polygon points="0,-16 32,0 0,16 -32,0" fill="var(--twin-road-shade)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
              <line x1="-18" y1="-4" x2="10" y2="10" stroke="var(--surface)" strokeWidth={0.9} strokeDasharray="3 4" />
            </g>
            <g transform="translate(848, 342)" aria-hidden="true">
              <polygon points="0,-16 32,0 0,16 -32,0" fill="var(--twin-road-shade)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
              <line x1="-10" y1="10" x2="18" y2="-4" stroke="var(--surface)" strokeWidth={0.9} strokeDasharray="3 4" />
            </g>

            {/* Central Landscaped Academic Courtyard + Fountain + Benches */}
            <polygon
              points="500,158 628,220 500,282 372,220"
              fill="var(--twin-walkway)"
              stroke="var(--twin-roof-trim)"
              strokeOpacity={0.5}
              strokeWidth={1}
            />
            <polygon
              points="500,166 588,209 500,252 412,209"
              fill="var(--twin-lawn)"
              stroke="var(--twin-sage)"
              strokeWidth={0.9}
            />
            <ellipse
              cx="500"
              cy="201"
              rx="28"
              ry="14"
              fill="var(--surface)"
              stroke="var(--twin-roof-trim)"
              strokeWidth={1}
            />
            <ellipse
              cx="500"
              cy="201"
              rx="18"
              ry="9"
              fill="var(--twin-glass)"
              stroke="var(--twin-glass-deep)"
              strokeWidth={0.8}
            />
            {/* Courtyard benches */}
            {[
              [446, 207],
              [554, 207],
              [500, 175],
            ].map(([bx, by]) => (
              <rect
                key={`bench-${bx}-${by}`}
                x={bx - 7}
                y={by - 2}
                width="14"
                height="4"
                rx="1"
                fill="var(--twin-roof-trim)"
                aria-hidden="true"
              />
            ))}

            {/* Small Fictional Vehicles along Road Loop */}
            {CAMPUS_VEHICLES.map(([vx, vy, rot], idx) => (
              <use
                key={`veh-${idx}`}
                href="#cg-twin-vehicle"
                transform={`translate(${vx}, ${vy}) rotate(${rot})`}
                aria-hidden="true"
              />
            ))}

            {/* Pedestrian Walkways Connecting Facilities */}
            {CAMPUS_WALKWAYS.map(([fromId, toId]) => {
              const a = CAMPUS_FACILITY_MAP[fromId];
              const b = CAMPUS_FACILITY_MAP[toId];
              return (
                <line
                  key={`walk-${fromId}-${toId}`}
                  x1={a.isoX}
                  y1={a.isoY + 8}
                  x2={b.isoX}
                  y2={b.isoY + 8}
                  stroke="var(--twin-walkway)"
                  strokeWidth={5}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Service & Incident Propagation Overlay (Active flows always visible; full topology via Connections toggle) */}
            {CAMPUS_WALKWAYS.map(([fromId, toId]) => {
              const isFlowActive = activeFlowEdges.some(
                (edge) =>
                  (edge.from === fromId && edge.to === toId) ||
                  (edge.from === toId && edge.to === fromId),
              );
              if (!isFlowActive && !showConnections) return null;
              const a = CAMPUS_FACILITY_MAP[fromId];
              const b = CAMPUS_FACILITY_MAP[toId];
              return (
                <line
                  key={`flow-${fromId}-${toId}`}
                  x1={a.isoX}
                  y1={a.isoY + 8}
                  x2={b.isoX}
                  y2={b.isoY + 8}
                  stroke={isFlowActive ? "var(--primary)" : "var(--primary-hover)"}
                  strokeWidth={isFlowActive ? 2.8 : 1.75}
                  strokeOpacity={isFlowActive ? 0.96 : 0.62}
                  strokeDasharray={isFlowActive ? "7 5" : "5 4"}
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
              );
            })}

            {/* Compass Rose top-left */}
            <g transform="translate(86, 62)" aria-hidden="true">
              <circle cx="0" cy="0" r="19" fill="var(--surface)" stroke="var(--border)" strokeWidth={1.1} />
              <polygon points="0,-12 4,2 0,-1 -4,2" fill="var(--primary)" />
              <polygon points="0,12 4,-2 0,1 -4,-2" fill="var(--sky-300)" />
              <text x="0" y="-14.5" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="var(--foreground)">
                N
              </text>
            </g>

            {/* Trees & Shrubs around avenues */}
            {CAMPUS_TREES.map(([tx, ty, kind], idx) => (
              <use
                key={`tree-${idx}`}
                href={kind === "pine" ? "#cg-twin-tree-pine" : "#cg-twin-tree-round"}
                x={tx}
                y={ty}
                aria-hidden="true"
              />
            ))}

            {/* 9 Interactive Isometric Architectural Campus Buildings */}
            {CAMPUS_FACILITIES.map((def) => {
              const runtime = facilities[def.id];
              const state = runtime?.healthState ?? "healthy";
              const visual = HEALTH_VISUALS[state];
              const ringStyle = getHealthRingStyle(state);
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
                  <g className="twin-building-node">
                    {/* Selection Highlight Halo */}
                    {isSelected && (
                      <ellipse
                        cx="0"
                        cy="10"
                        rx="68"
                        ry="34"
                        fill="var(--primary-tint)"
                        fillOpacity={0.5}
                        stroke="var(--primary)"
                        strokeWidth={2}
                      />
                    )}

                    {/* Restrained State Ring */}
                    <ellipse
                      cx="0"
                      cy="10"
                      rx="61"
                      ry="29"
                      fill="none"
                      stroke={ringStyle.stroke}
                      strokeWidth={state === "healthy" ? 1.1 : 2}
                      strokeOpacity={state === "healthy" ? 0.45 : 0.85}
                      strokeDasharray={ringStyle.dashed ? "6 4" : undefined}
                      className={
                        ringStyle.pulse && !prefersReduced
                          ? "twin-status-pulse"
                          : undefined
                      }
                    />

                    {/* Custom Architectural SVG Building */}
                    <CampusBuildingArtwork
                      def={def}
                      healthState={state}
                      isSelected={isSelected}
                      isPlaying={isPlaying}
                      prefersReduced={prefersReduced}
                    />
                  </g>

                  {/* Crisp High-Contrast Readable Nameplate + Status Indicator */}
                  <g transform="translate(0, 44)">
                    <rect
                      x={-pillWidth / 2}
                      y={-pillHeight / 2 + 1}
                      width={pillWidth}
                      height={pillHeight}
                      rx={isMobileViewport ? 7 : 6}
                      fill="var(--surface)"
                      stroke={isSelected ? "var(--primary)" : ringStyle.stroke}
                      strokeWidth={isSelected ? 1.8 : 1.2}
                    />
                    <circle
                      cx={-pillWidth / 2 + 13}
                      cy="1"
                      r={pillDotRadius}
                      fill={ringStyle.dotFill}
                    />
                    <text
                      x="5"
                      y={isMobileViewport ? "5" : "4.5"}
                      textAnchor="middle"
                      fontSize={pillFontSize}
                      fontWeight="600"
                      fill="var(--foreground)"
                    >
                      {def.name}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Multi-state Status Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/70 px-3 py-2 text-xs">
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
          Miniature Campus Twin · Synthetic Layout
        </span>
      </div>
    </div>
  );
}
