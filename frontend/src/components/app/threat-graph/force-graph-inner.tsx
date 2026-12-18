"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import ForceGraph2D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-2d";

import type {
  ThreatGraphEdge,
  ThreatGraphNode,
} from "@/lib/api/threat-graph";
import {
  resolveGraphCanvasPalette,
  type GraphCanvasPalette,
} from "./graph-theme";

export interface ForceGraphCanvasControls {
  zoomIn: () => void;
  zoomOut: () => void;
  fitToView: () => void;
  resetLayoutAndView: () => void;
  centerOnNode: (nodeId: string) => void;
}

export interface ForceGraphInnerProps {
  nodes: ThreatGraphNode[];
  edges: ThreatGraphEdge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  hoveredNodeId: string | null;
  hoveredEdgeId: string | null;
  matchedSearchNodeIds: ReadonlySet<string>;
  reducedMotion: boolean;
  fullscreen?: boolean;
  onSelectNode: (node: ThreatGraphNode | null) => void;
  onSelectEdge: (edge: ThreatGraphEdge | null) => void;
  onHoverNode: (
    node: ThreatGraphNode | null,
    coords?: { x: number; y: number },
  ) => void;
  onHoverEdge: (
    edge: ThreatGraphEdge | null,
    coords?: { x: number; y: number },
  ) => void;
  onControlsReady?: (controls: ForceGraphCanvasControls) => void;
}

type SimNode = NodeObject<ThreatGraphNode>;
type SimLink = LinkObject<ThreatGraphNode, ThreatGraphEdge>;

function getEndpointId(
  endpoint: string | number | SimNode | undefined,
): string {
  if (typeof endpoint === "string" || typeof endpoint === "number") {
    return String(endpoint);
  }
  return endpoint?.id ? String(endpoint.id) : "";
}

function drawRegularPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  sides: number,
  rotationRad = 0,
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = rotationRad + (i * 2 * Math.PI) / sides;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function nodeBaseRadius(node: ThreatGraphNode): number {
  if (node.type === "potential_campaign") return 11;
  if (node.type === "domain") return 8.5;
  if (node.type === "message_pattern") return 7.8;
  if (node.type === "department") return 8.2;
  return 6.2 + Math.min(3.5, (node.importance - 3) * 0.45);
}

export default function ForceGraphInner({
  nodes,
  edges,
  selectedNodeId,
  selectedEdgeId,
  hoveredNodeId,
  hoveredEdgeId,
  matchedSearchNodeIds,
  reducedMotion,
  fullscreen = false,
  onSelectNode,
  onSelectEdge,
  onHoverNode,
  onHoverEdge,
  onControlsReady,
}: ForceGraphInnerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<ForceGraphMethods<ThreatGraphNode, ThreatGraphEdge> | undefined>(
    undefined,
  );
  const pointerPosRef = useRef<{ x: number; y: number }>({ x: 24, y: 24 });
  const didInitialFitRef = useRef(false);

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 820,
    height: 540,
  });
  const [palette] = useState<GraphCanvasPalette>(() =>
    resolveGraphCanvasPalette(),
  );
  const [layoutEpoch, setLayoutEpoch] = useState(0);

  // Keep canvas width/height synced cleanly with container resize and fullscreen mode.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const nextWidth = Math.max(280, Math.floor(rect.width));
      const nextHeight = fullscreen
        ? Math.max(460, Math.floor(rect.height || window.innerHeight - 160))
        : Math.max(440, Math.min(640, Math.floor(window.innerHeight * 0.62)));
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      );
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fullscreen]);

  // Build immutable simulation copies per dataset or reset epoch so coordinates reset cleanly.
  const graphData = useMemo(() => {
    void layoutEpoch;
    const nodeCopies: SimNode[] = nodes.map((n) => ({ ...n }));
    const linkCopies: SimLink[] = edges.map((e) => ({ ...e }));
    return { nodes: nodeCopies, links: linkCopies };
  }, [nodes, edges, layoutEpoch]);

  useEffect(() => {
    didInitialFitRef.current = false;
  }, [graphData]);

  // Adjust spacing forces on mount/data change so hubs don't collapse together.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const chargeForce = fg.d3Force("charge") as
      | { strength?: (val: number) => void }
      | undefined;
    if (chargeForce?.strength) {
      chargeForce.strength(-175);
    }
    const linkForce = fg.d3Force("link") as
      | { distance?: (fn: (l: SimLink) => number) => void }
      | undefined;
    if (linkForce?.distance) {
      linkForce.distance((link) => {
        if (link.type === "belongs_to_department") return 76;
        if (link.type === "associated_with_campaign") return 62;
        return 52;
      });
    }
  }, [graphData]);

  // Track highlighted 1-hop neighborhood for active selection or hover.
  const { activeAnchorId, highlightedNodeIds, highlightedEdgeIds } = useMemo(() => {
    const anchor = selectedNodeId || hoveredNodeId;
    const hiNodes = new Set<string>();
    const hiEdges = new Set<string>();

    if (anchor) {
      hiNodes.add(anchor);
      for (const edge of edges) {
        if (edge.source === anchor || edge.target === anchor) {
          hiNodes.add(edge.source);
          hiNodes.add(edge.target);
          hiEdges.add(edge.id);
        }
      }
    } else if (selectedEdgeId || hoveredEdgeId) {
      const targetEdgeId = selectedEdgeId || hoveredEdgeId;
      const found = edges.find((e) => e.id === targetEdgeId);
      if (found) {
        hiEdges.add(found.id);
        hiNodes.add(found.source);
        hiNodes.add(found.target);
      }
    }

    return {
      activeAnchorId: anchor,
      highlightedNodeIds: hiNodes,
      highlightedEdgeIds: hiEdges,
    };
  }, [edges, selectedNodeId, hoveredNodeId, selectedEdgeId, hoveredEdgeId]);

  const animMs = reducedMotion ? 0 : 280;

  const fitToView = useCallback(() => {
    fgRef.current?.zoomToFit(animMs, 54);
  }, [animMs]);

  const centerOnNode = useCallback(
    (nodeId: string) => {
      const fg = fgRef.current;
      if (!fg) return;
      const focusIds = new Set<string>([nodeId]);
      for (const edge of edges) {
        if (edge.source === nodeId || edge.target === nodeId) {
          focusIds.add(edge.source);
          focusIds.add(edge.target);
        }
      }
      if (focusIds.size > 1) {
        fg.zoomToFit(animMs, 72, (n) => focusIds.has(String(n.id)));
        return;
      }
      const target = graphData.nodes.find((n) => String(n.id) === nodeId);
      if (!target || typeof target.x !== "number" || typeof target.y !== "number") {
        fitToView();
        return;
      }
      fg.centerAt(target.x, target.y, animMs);
      fg.zoom(1.6, animMs);
    },
    [edges, graphData.nodes, fitToView, animMs],
  );

  const controls = useMemo<ForceGraphCanvasControls>(
    () => ({
      zoomIn: () => {
        const fg = fgRef.current;
        if (!fg) return;
        const cur = fg.zoom() || 1;
        fg.zoom(Math.min(6, cur * 1.35), animMs);
      },
      zoomOut: () => {
        const fg = fgRef.current;
        if (!fg) return;
        const cur = fg.zoom() || 1;
        fg.zoom(Math.max(0.35, cur * 0.74), animMs);
      },
      fitToView,
      resetLayoutAndView: () => {
        setLayoutEpoch((prev) => prev + 1);
        setTimeout(() => fgRef.current?.zoomToFit(animMs, 54), 180);
      },
      centerOnNode,
    }),
    [animMs, centerOnNode, fitToView],
  );

  useEffect(() => {
    onControlsReady?.(controls);
  }, [controls, onControlsReady]);

  const handleEngineStop = useCallback(() => {
    if (!didInitialFitRef.current) {
      didInitialFitRef.current = true;
      fgRef.current?.zoomToFit(reducedMotion ? 0 : 320, 54);
    }
  }, [reducedMotion]);

  const nodeColorPalette = useCallback(
    (type: ThreatGraphNode["type"]) => {
      switch (type) {
        case "potential_campaign":
          return { fill: palette.campaignFill, halo: palette.campaignTint, stroke: palette.campaignFill, glyph: "!" };
        case "domain":
          return { fill: palette.domainFill, halo: palette.domainTint, stroke: palette.domainBorder, glyph: "D" };
        case "message_pattern":
          return { fill: palette.patternFill, halo: palette.patternTint, stroke: palette.patternFill, glyph: "P" };
        case "department":
          return { fill: palette.departmentFill, halo: palette.departmentTint, stroke: palette.departmentFill, glyph: "T" };
        case "incident":
        default:
          return { fill: palette.incidentFill, halo: palette.incidentTint, stroke: palette.incidentFill, glyph: "I" };
      }
    },
    [palette],
  );

  const drawNode = useCallback(
    (node: SimNode, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const nodeId = String(node.id);
      const r = nodeBaseRadius(node);
      const colors = nodeColorPalette(node.type);

      const hasFocusFilter = highlightedNodeIds.size > 0;
      const isHighlighted = !hasFocusFilter || highlightedNodeIds.has(nodeId);
      const isSelected = selectedNodeId === nodeId;
      const isHovered = hoveredNodeId === nodeId;
      const isSearchMatch = matchedSearchNodeIds.has(nodeId);

      ctx.save();
      ctx.globalAlpha = isHighlighted ? 1 : 0.18;

      // Halo ring for selected, hovered, search match, or high-importance campaign hubs
      if (isSelected || isHovered || isSearchMatch || node.type === "potential_campaign") {
        ctx.fillStyle = colors.halo;
        ctx.beginPath();
        ctx.arc(x, y, r + (isSelected || isSearchMatch ? 5.2 : 3.2), 0, 2 * Math.PI);
        ctx.fill();
      }

      if (isSelected || isSearchMatch) {
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 1.8 / Math.max(1, globalScale * 0.6);
        ctx.beginPath();
        ctx.arc(x, y, r + 4, 0, 2 * Math.PI);
        ctx.stroke();
      }

      // Distinguishable geometric shape per entity type (accessibility beyond color)
      ctx.fillStyle = colors.fill;
      ctx.strokeStyle = palette.surface;
      ctx.lineWidth = 1.4 / Math.max(1, globalScale * 0.6);

      if (node.type === "potential_campaign") {
        drawRegularPolygon(ctx, x, y, r, 8, Math.PI / 8);
      } else if (node.type === "domain") {
        const side = r * 1.65;
        ctx.beginPath();
        ctx.roundRect(x - side / 2, y - side / 2, side, side, 2.5);
      } else if (node.type === "message_pattern") {
        drawRegularPolygon(ctx, x, y, r * 1.08, 4, 0);
      } else if (node.type === "department") {
        drawRegularPolygon(ctx, x, y, r * 1.04, 6, Math.PI / 6);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 2 * Math.PI);
      }
      ctx.fill();
      ctx.stroke();

      // Crisp inner symbol glyph on campaign/domain/pattern/department nodes
      if (globalScale >= 0.65 && node.type !== "incident") {
        const glyphSize = Math.max(4, Math.min(8, r * 0.85));
        ctx.font = `600 ${glyphSize}px Inter, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = node.type === "domain" ? palette.ink : palette.surface;
        ctx.fillText(colors.glyph, x, y + 0.4);
      }

      // Render readable pill label selectively to prevent clutter at wide zoom
      const shouldShowLabel =
        isSelected ||
        isHovered ||
        isSearchMatch ||
        (activeAnchorId && highlightedNodeIds.has(nodeId)) ||
        node.type === "potential_campaign" ||
        node.type === "domain" ||
        node.type === "department" ||
        globalScale >= 1.15;

      if (shouldShowLabel && (isHighlighted || globalScale >= 1.15)) {
        const rawLabel = String(node.label || "");
        const displayLabel =
          rawLabel.length > 34 ? `${rawLabel.slice(0, 32)}…` : rawLabel;
        const fontSize = Math.max(9.5, Math.min(12.5, 11.5 / Math.sqrt(Math.max(0.45, globalScale))));
        ctx.font = `${node.type === "potential_campaign" || isSelected ? "600" : "500"} ${fontSize}px Inter, system-ui, sans-serif`;
        const textWidth = ctx.measureText(displayLabel).width;
        const padX = 5 / Math.sqrt(Math.max(0.6, globalScale));
        const padY = 2.5 / Math.sqrt(Math.max(0.6, globalScale));
        const boxW = textWidth + padX * 2;
        const boxH = fontSize + padY * 2;
        const labelY = y + r + 4;

        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = isSelected ? palette.incidentFill : palette.border;
        ctx.lineWidth = 0.9 / Math.max(0.8, globalScale * 0.7);
        ctx.beginPath();
        ctx.roundRect(x - boxW / 2, labelY, boxW, boxH, 3.5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = palette.ink;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(displayLabel, x, labelY + padY);
      }

      ctx.restore();
    },
    [
      activeAnchorId,
      highlightedNodeIds,
      hoveredNodeId,
      matchedSearchNodeIds,
      nodeColorPalette,
      palette,
      selectedNodeId,
    ],
  );

  const paintPointerArea = useCallback(
    (node: SimNode, paintColor: string, ctx: CanvasRenderingContext2D) => {
      const r = nodeBaseRadius(node) + 5;
      ctx.fillStyle = paintColor;
      ctx.beginPath();
      ctx.arc(node.x ?? 0, node.y ?? 0, r, 0, 2 * Math.PI);
      ctx.fill();
    },
    [],
  );

  const resolveLinkColor = useCallback(
    (link: SimLink) => {
      const edgeId = String(link.id || "");
      const hasFocus = highlightedEdgeIds.size > 0;
      const isFocused = !hasFocus || highlightedEdgeIds.has(edgeId);
      if (!isFocused) {
        return palette.border;
      }
      if (link.type === "associated_with_campaign") return palette.campaignFill;
      if (link.type === "shares_url") return palette.domainBorder;
      if (link.type === "shares_domain") return palette.domainFill;
      if (link.type === "similar_message") return palette.patternFill;
      return palette.departmentFill;
    },
    [highlightedEdgeIds, palette],
  );

  const resolveLinkWidth = useCallback(
    (link: SimLink) => {
      const edgeId = String(link.id || "");
      if (selectedEdgeId === edgeId || hoveredEdgeId === edgeId) return 3.2;
      if (highlightedEdgeIds.has(edgeId)) return 2.4;
      if (link.type === "shares_url") return 2.1;
      if (link.type === "associated_with_campaign") return 1.8;
      if (link.type === "belongs_to_department") return 1.0;
      return 1.5;
    },
    [highlightedEdgeIds, hoveredEdgeId, selectedEdgeId],
  );

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden rounded-lg bg-surface select-none"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerPosRef.current = {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        };
      }}
    >
      <ForceGraph2D
        ref={fgRef}
        width={size.width}
        height={size.height}
        backgroundColor={palette.surface}
        graphData={graphData}
        nodeId="id"
        linkSource="source"
        linkTarget="target"
        nodeCanvasObject={drawNode}
        nodePointerAreaPaint={paintPointerArea}
        linkColor={resolveLinkColor}
        linkWidth={resolveLinkWidth}
        linkLineDash={(link) =>
          link.type === "belongs_to_department" ? [4, 4] : null
        }
        linkCurvature={(link) =>
          link.type === "similar_message" ? 0.14 : 0
        }
        linkDirectionalArrowLength={(link) =>
          link.type === "shares_url" || link.type === "associated_with_campaign"
            ? 3.8
            : 0
        }
        linkDirectionalArrowRelPos={0.85}
        linkHoverPrecision={6}
        warmupTicks={45}
        cooldownTicks={reducedMotion ? 16 : 80}
        d3AlphaDecay={0.045}
        d3VelocityDecay={0.34}
        onEngineStop={handleEngineStop}
        onNodeClick={(node) => {
          onSelectEdge(null);
          onSelectNode(node);
        }}
        onLinkClick={(link) => {
          onSelectNode(null);
          const sourceId = getEndpointId(link.source);
          const targetId = getEndpointId(link.target);
          const resolvedEdge =
            edges.find((e) => e.id === link.id) ?? {
              ...link,
              source: sourceId,
              target: targetId,
            };
          onSelectEdge(resolvedEdge);
        }}
        onBackgroundClick={() => {
          onSelectNode(null);
          onSelectEdge(null);
        }}
        onNodeHover={(node) => {
          onHoverNode(node ? (node as ThreatGraphNode) : null, pointerPosRef.current);
        }}
        onLinkHover={(link) => {
          if (!link) {
            onHoverEdge(null);
            return;
          }
          const resolved =
            edges.find((e) => e.id === link.id) ?? {
              ...link,
              source: getEndpointId(link.source),
              target: getEndpointId(link.target),
            };
          onHoverEdge(resolved, pointerPosRef.current);
        }}
        onNodeDragEnd={(node) => {
          const mutableNode = node as SimNode;
          Object.assign(mutableNode, { fx: node.x, fy: node.y });
        }}
        showPointerCursor={(obj) => Boolean(obj)}
      />
    </div>
  );
}
