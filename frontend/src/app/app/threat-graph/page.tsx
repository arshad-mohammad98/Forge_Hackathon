"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Building2,
  Eye,
  EyeOff,
  ListFilter,
  Maximize2,
  Minimize2,
  Network,
  PanelRightOpen,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import {
  ForceGraphCanvas,
  type ForceGraphCanvasControls,
} from "@/components/app/threat-graph/force-graph-canvas";
import { InvestigationPanel } from "@/components/app/threat-graph/investigation-panel";
import { ThreatGraphListView } from "@/components/app/threat-graph/threat-graph-list-view";
import {
  MotionCountUp,
  MotionFeedbackBanner,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import {
  ControlledSelect,
  type SelectOption,
} from "@/components/register/form-controls";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listInstitutionDepartments } from "@/lib/api/admin-incidents";
import { getDemoDepartments } from "@/lib/api/demo";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import {
  getThreatGraph,
  type ThreatGraphConfidenceFilter,
  type ThreatGraphEdge,
  type ThreatGraphNode,
  type ThreatGraphResponse,
  type ThreatGraphTimeRange,
} from "@/lib/api/threat-graph";
import {
  INCIDENT_STATUS_LABELS,
  type IncidentSeverity,
  type IncidentStatus,
} from "@/lib/api/types";
import { useAuth } from "@/lib/auth";
import { pluralCount } from "@/lib/format";

const TIME_RANGE_OPTIONS: SelectOption[] = [
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
];

const SEVERITY_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "new", label: INCIDENT_STATUS_LABELS.new },
  { value: "under_review", label: INCIDENT_STATUS_LABELS.under_review },
  { value: "investigating", label: INCIDENT_STATUS_LABELS.investigating },
  { value: "resolved", label: INCIDENT_STATUS_LABELS.resolved },
  { value: "closed", label: INCIDENT_STATUS_LABELS.closed },
];

const CONFIDENCE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Confidence" },
  { value: "medium", label: "Medium & High" },
  { value: "high", label: "High Confidence Only" },
];

function ThreatGraphContent() {
  const { user } = useAuth();
  const prefersReduced = useSafeReducedMotion();

  const workspaceContainerRef = useRef<HTMLDivElement | null>(null);
  const graphControlsRef = useRef<ForceGraphCanvasControls | null>(null);

  // Filters
  const [timeRange, setTimeRange] = useState<ThreatGraphTimeRange>("30d");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [confidenceFilter, setConfidenceFilter] =
    useState<ThreatGraphConfidenceFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const [departmentOptions, setDepartmentOptions] = useState<SelectOption[]>([
    { value: "all", label: "All Departments" },
  ]);

  // View & UI state
  const [viewMode, setViewMode] = useState<"graph" | "list">("graph");
  const [showLegend, setShowLegend] = useState(true);
  const [desktopPanelOpen, setDesktopPanelOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [neighborhoodFocused, setNeighborhoodFocused] = useState(false);

  // Data state
  const [data, setData] = useState<ThreatGraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const wakeState = useBackendReadiness();

  // Interactive selection & hover state
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredNode, setHoveredNode] = useState<ThreatGraphNode | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<ThreatGraphEdge | null>(null);
  const [hoverCoords, setHoverCoords] = useState<{ x: number; y: number } | null>(
    null,
  );

  // Load scoped department dropdown options.
  useEffect(() => {
    let active = true;
    const loader = user?.is_demo
      ? getDemoDepartments().catch(() => [])
      : user?.institution_id
        ? listInstitutionDepartments(user.institution_id).catch(() => [])
        : Promise.resolve([]);

    loader.then((departments) => {
      if (!active) return;
      setDepartmentOptions([
        { value: "all", label: "All Departments" },
        ...departments.map((d) => ({ value: d.id, label: d.name })),
      ]);
    });

    return () => {
      active = false;
    };
  }, [user?.institution_id, user?.is_demo]);

  // Listen to native fullscreen changes cleanly.
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const fetchGraphSnapshot = useCallback(
    async (signal?: AbortSignal) => {
      return fetchWithColdStartRecovery(
        () =>
          getThreatGraph(
            {
              time_range: timeRange,
              department_id:
                departmentFilter !== "all" ? departmentFilter : undefined,
              severity:
                severityFilter !== "all"
                  ? (severityFilter as IncidentSeverity)
                  : undefined,
              status:
                statusFilter !== "all"
                  ? (statusFilter as IncidentStatus)
                  : undefined,
              min_confidence: confidenceFilter,
              search: appliedSearch.trim() || undefined,
            },
            signal,
          ),
        { signal },
      );
    },
    [
      timeRange,
      departmentFilter,
      severityFilter,
      statusFilter,
      confidenceFilter,
      appliedSearch,
    ],
  );

  const applyGraphSnapshot = useCallback((res: ThreatGraphResponse) => {
    setError(null);
    setData(res);
    setSelectedNodeId((prev) =>
      prev && res.nodes.some((n) => n.id === prev) ? prev : null,
    );
    setSelectedEdgeId((prev) =>
      prev && res.edges.some((e) => e.id === prev) ? prev : null,
    );
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchGraphSnapshot(controller.signal)
      .then((res) => {
        if (!active) return;
        applyGraphSnapshot(res);
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setError(err);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [fetchGraphSnapshot, applyGraphSnapshot]);

  const loadGraph = useCallback(
    async (opts: { backgroundRefresh?: boolean } = {}) => {
      if (opts.backgroundRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await fetchGraphSnapshot();
        applyGraphSnapshot(res);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchGraphSnapshot, applyGraphSnapshot],
  );

  const selectedNode = useMemo(
    () => data?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [data?.nodes, selectedNodeId],
  );

  const selectedEdge = useMemo(
    () => data?.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [data?.edges, selectedEdgeId],
  );

  // Highlighted search node IDs so matching nodes stand out and center nicely.
  const matchedSearchNodeIds = useMemo(() => {
    const q = appliedSearch.trim().toLowerCase();
    const matched = new Set<string>();
    if (!q || !data?.nodes) return matched;
    for (const node of data.nodes) {
      if (
        node.label.toLowerCase().includes(q) ||
        (node.subtitle && node.subtitle.toLowerCase().includes(q)) ||
        (node.incident?.sanitized_domains.some((h) => h.toLowerCase().includes(q)))
      ) {
        matched.add(node.id);
      }
    }
    return matched;
  }, [appliedSearch, data]);

  // Center on first search match when a new search settles.
  useEffect(() => {
    if (viewMode !== "graph" || matchedSearchNodeIds.size === 0) return;
    const firstId = Array.from(matchedSearchNodeIds)[0];
    const timer = window.setTimeout(() => {
      graphControlsRef.current?.centerOnNode(firstId);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [matchedSearchNodeIds, viewMode]);

  // When "Focus neighborhood" is toggled on, filter canvas to 1-hop around selectedNodeId.
  const { canvasNodes, canvasEdges } = useMemo(() => {
    const allNodes = data?.nodes ?? [];
    const allEdges = data?.edges ?? [];
    if (!neighborhoodFocused || !selectedNodeId) {
      return { canvasNodes: allNodes, canvasEdges: allEdges };
    }
    const keepNodes = new Set<string>([selectedNodeId]);
    const keepEdges: ThreatGraphEdge[] = [];
    for (const edge of allEdges) {
      if (edge.source === selectedNodeId || edge.target === selectedNodeId) {
        keepNodes.add(edge.source);
        keepNodes.add(edge.target);
        keepEdges.push(edge);
      }
    }
    return {
      canvasNodes: allNodes.filter((n) => keepNodes.has(n.id)),
      canvasEdges: keepEdges,
    };
  }, [data?.edges, data?.nodes, neighborhoodFocused, selectedNodeId]);

  const hasExtraFilters =
    departmentFilter !== "all" ||
    severityFilter !== "all" ||
    statusFilter !== "all" ||
    confidenceFilter !== "all" ||
    Boolean(appliedSearch.trim());

  const handleSelectNode = useCallback((node: ThreatGraphNode | null) => {
    if (!node) {
      setSelectedNodeId(null);
      setNeighborhoodFocused(false);
      return;
    }
    setSelectedEdgeId(null);
    setSelectedNodeId(node.id);
    setDesktopPanelOpen(true);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileDrawerOpen(true);
    }
  }, []);

  const handleSelectEdge = useCallback((edge: ThreatGraphEdge | null) => {
    if (!edge) {
      setSelectedEdgeId(null);
      return;
    }
    setSelectedNodeId(null);
    setNeighborhoodFocused(false);
    setSelectedEdgeId(edge.id);
    setDesktopPanelOpen(true);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileDrawerOpen(true);
    }
  }, []);

  const handleSelectNodeById = useCallback(
    (nodeId: string, switchToGraph = false) => {
      if (switchToGraph) {
        setViewMode("graph");
      }
      setSelectedEdgeId(null);
      setSelectedNodeId(nodeId);
      setDesktopPanelOpen(true);
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        setMobileDrawerOpen(true);
      }
      window.setTimeout(() => {
        graphControlsRef.current?.centerOnNode(nodeId);
      }, switchToGraph ? 320 : 120);
    },
    [],
  );

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setTimeRange("30d");
    setDepartmentFilter("all");
    setSeverityFilter("all");
    setStatusFilter("all");
    setConfidenceFilter("all");
    setSearchInput("");
    setAppliedSearch("");
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setNeighborhoodFocused(false);
  };

  const handleResetView = () => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setNeighborhoodFocused(false);
    setMobileDrawerOpen(false);
    graphControlsRef.current?.resetLayoutAndView();
  };

  const handleToggleFullscreen = async () => {
    const nextState = !isFullscreen;
    setIsFullscreen(nextState);
    try {
      if (nextState && workspaceContainerRef.current?.requestFullscreen) {
        await workspaceContainerRef.current.requestFullscreen();
      } else if (!nextState && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Expanded CSS container mode handles fullscreen smoothly if browser restricts API.
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Threat correlation graph"
        description="Explore connections between reports, shared indicators and potential security campaigns."
        badge={user?.is_demo ? "Interactive Demo Workspace" : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Graph display mode"
              className="inline-flex rounded-md border border-border bg-surface p-0.5 shadow-sm"
            >
              <Button
                type="button"
                variant={viewMode === "graph" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("graph")}
              >
                <Network className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Graph
              </Button>
              <Button
                type="button"
                variant={viewMode === "list" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("list")}
              >
                <ListFilter className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                List
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || refreshing}
              onClick={() => void loadGraph({ backgroundRefresh: true })}
            >
              <RefreshCw
                className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        }
      />

      <BackendStartupBanner
        wakeState={wakeState}
        showImmediately={false}
        onRetry={() => {
          void retryBackendConnection().then((ok) => {
            if (ok) void loadGraph();
          });
        }}
      />

      {/* Top 4 Metrics */}
      {loading && !data ? (
        <CardGridSkeleton count={4} />
      ) : error && !data ? (
        <PortalErrorState
          error={error}
          onRetry={() => void loadGraph()}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card size="sm" accent="blue">
              <CardHeader className="flex flex-row items-center justify-between pb-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Related incidents
                </CardTitle>
                <Network
                  className="size-4 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </CardHeader>
              <CardContent>
                <div className="font-serif text-xl font-semibold text-foreground">
                  <MotionCountUp value={summary?.related_incidents ?? 0} />
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Of {pluralCount(summary?.total_matching_incidents ?? 0, "matching incident")}
                </p>
              </CardContent>
            </Card>

            <Card size="sm" accent="amber">
              <CardHeader className="flex flex-row items-center justify-between pb-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Shared indicators
                </CardTitle>
                <Share2
                  className="size-4 text-amber-dark"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </CardHeader>
              <CardContent>
                <div className="font-serif text-xl font-semibold text-foreground">
                  <MotionCountUp value={summary?.shared_indicators ?? 0} />
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Recurring domains and message patterns
                </p>
              </CardContent>
            </Card>

            <Card size="sm" accent="coral">
              <CardHeader className="flex flex-row items-center justify-between pb-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Potential campaigns
                </CardTitle>
                <ShieldAlert
                  className="size-4 text-danger"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </CardHeader>
              <CardContent>
                <div className="font-serif text-xl font-semibold text-foreground">
                  <MotionCountUp value={summary?.potential_campaigns ?? 0} />
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Heuristic multi-report groupings
                </p>
              </CardContent>
            </Card>

            <Card size="sm" accent="teal">
              <CardHeader className="flex flex-row items-center justify-between pb-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Affected departments
                </CardTitle>
                <Building2
                  className="size-4 text-teal-dark"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </CardHeader>
              <CardContent>
                <div className="font-serif text-xl font-semibold text-foreground">
                  <MotionCountUp value={summary?.affected_departments ?? 0} />
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Departments with linked reports
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Filter & Search Bar */}
          <Card size="sm">
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="space-y-1.5">
                  <Label htmlFor="tg-time-range">Time window</Label>
                  <ControlledSelect
                    id="tg-time-range"
                    placeholder="Select time window"
                    value={timeRange}
                    options={TIME_RANGE_OPTIONS}
                    onChange={(v) => setTimeRange(v as ThreatGraphTimeRange)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tg-department">Department</Label>
                  <ControlledSelect
                    id="tg-department"
                    placeholder="All Departments"
                    value={departmentFilter}
                    options={departmentOptions}
                    onChange={setDepartmentFilter}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tg-severity">Severity</Label>
                  <ControlledSelect
                    id="tg-severity"
                    placeholder="All Severities"
                    value={severityFilter}
                    options={SEVERITY_OPTIONS}
                    onChange={setSeverityFilter}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tg-status">Incident status</Label>
                  <ControlledSelect
                    id="tg-status"
                    placeholder="All Statuses"
                    value={statusFilter}
                    options={STATUS_OPTIONS}
                    onChange={setStatusFilter}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tg-confidence">Correlation confidence</Label>
                  <ControlledSelect
                    id="tg-confidence"
                    placeholder="All Confidence"
                    value={confidenceFilter}
                    options={CONFIDENCE_OPTIONS}
                    onChange={(v) =>
                      setConfidenceFilter(v as ThreatGraphConfidenceFilter)
                    }
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-border pt-3 lg:flex-row lg:items-center lg:justify-between">
                <form
                  onSubmit={handleSearchSubmit}
                  className="flex flex-1 flex-wrap items-center gap-2"
                >
                  <div className="relative min-w-[220px] flex-1 max-w-md">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <Input
                      id="tg-search"
                      aria-label="Search incident reference or hostname"
                      placeholder="Search incident reference or hostname..."
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      className="pl-8"
                    />
                  </div>
                  <Button type="submit" variant="secondary" size="sm">
                    Find &amp; center
                  </Button>
                  {hasExtraFilters && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleClearFilters}
                    >
                      Clear filters
                    </Button>
                  )}
                </form>

                {viewMode === "graph" && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label="Zoom in"
                      onClick={() => graphControlsRef.current?.zoomIn()}
                    >
                      <ZoomIn className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label="Zoom out"
                      onClick={() => graphControlsRef.current?.zoomOut()}
                    >
                      <ZoomOut className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => graphControlsRef.current?.fitToView()}
                    >
                      Fit view
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleResetView}
                    >
                      <RotateCcw className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      Reset view
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowLegend((v) => !v)}
                    >
                      {showLegend ? (
                        <EyeOff className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      ) : (
                        <Eye className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      )}
                      Legend
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                      onClick={() => void handleToggleFullscreen()}
                    >
                      {isFullscreen ? (
                        <Minimize2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      ) : (
                        <Maximize2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      )}
                    </Button>
                    {!desktopPanelOpen && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="hidden lg:inline-flex"
                        onClick={() => setDesktopPanelOpen(true)}
                      >
                        <PanelRightOpen className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                        Inspector
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {error && data && (
            <MotionFeedbackBanner show={true} tone="danger">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Unable to refresh graph data right now. Showing last loaded snapshot.</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadGraph({ backgroundRefresh: true })}
                >
                  Retry
                </Button>
              </div>
            </MotionFeedbackBanner>
          )}

          {data?.truncated && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-md border border-warning/35 bg-warning-subtle px-3.5 py-2.5 text-xs text-warning"
            >
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">Graph view bounded by safety limits</p>
                <p className="mt-0.5">
                  {data.summary.truncated_reasons.join(" ")} Refine time window,
                  department, or severity filters to inspect specific slices.
                </p>
              </div>
            </div>
          )}

          {/* Main Graph / Empty / List Surface */}
          {data && data.total_matching_incidents === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                <Network
                  className="size-7 text-muted-foreground"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h2 className="font-serif text-lg font-semibold text-foreground">
                  {hasExtraFilters
                    ? "No results after filtering"
                    : "No incidents available"}
                </h2>
                <p className="max-w-md text-sm text-muted-foreground">
                  {hasExtraFilters
                    ? "No institution incidents match the active time window, department, severity, or search criteria."
                    : "No security incidents have been submitted inside this time window for your institution yet."}
                </p>
                {hasExtraFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearFilters}
                  >
                    Reset all filters
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : data && data.nodes.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                <Share2
                  className="size-7 text-muted-foreground"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h2 className="font-serif text-lg font-semibold text-foreground">
                  No matching relationships
                </h2>
                <p className="max-w-lg text-sm text-muted-foreground">
                  {pluralCount(data.total_matching_incidents, "incident")} matched your filters,
                  but none shared a qualifying domain, URL, or message pattern
                  at the selected confidence level. Verified benign reports are
                  excluded from threat clusters.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setViewMode("list")}
                  >
                    View {pluralCount(data.total_matching_incidents, "report")} in list view
                  </Button>
                  {hasExtraFilters && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={handleClearFilters}
                    >
                      Reset filters
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : viewMode === "list" && data ? (
            <ThreatGraphListView
              nodes={data.nodes}
              campaigns={data.campaigns}
              isolatedIncidents={data.isolated_incidents}
              onInspectNodeInGraph={handleSelectNodeById}
            />
          ) : (
            <div
              ref={workspaceContainerRef}
              className={
                isFullscreen
                  ? "fixed inset-0 z-50 flex flex-col gap-3 bg-background p-4"
                  : "flex flex-col gap-4 lg:flex-row lg:items-start"
              }
            >
              {isFullscreen && (
                <div className="flex items-center justify-between rounded-md border border-border bg-surface px-4 py-2 shadow-sm">
                  <span className="font-serif text-base font-semibold text-foreground">
                    Threat correlation graph (Expanded view)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => graphControlsRef.current?.fitToView()}
                    >
                      Fit view
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      onClick={() => void handleToggleFullscreen()}
                    >
                      <Minimize2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      Exit fullscreen
                    </Button>
                  </div>
                </div>
              )}

              <div className="min-w-0 flex-1">
                <ForceGraphCanvas
                  nodes={canvasNodes}
                  edges={canvasEdges}
                  selectedNodeId={selectedNodeId}
                  selectedEdgeId={selectedEdgeId}
                  hoveredNodeId={hoveredNode?.id ?? null}
                  hoveredEdgeId={hoveredEdge?.id ?? null}
                  matchedSearchNodeIds={matchedSearchNodeIds}
                  reducedMotion={prefersReduced}
                  fullscreen={isFullscreen}
                  hoveredNode={hoveredNode}
                  hoveredEdge={hoveredEdge}
                  hoverCoords={hoverCoords}
                  showLegend={showLegend}
                  onSelectNode={handleSelectNode}
                  onSelectEdge={handleSelectEdge}
                  onHoverNode={(node, coords) => {
                    setHoveredNode(node);
                    setHoverCoords(coords ?? null);
                  }}
                  onHoverEdge={(edge, coords) => {
                    setHoveredEdge(edge);
                    setHoverCoords(coords ?? null);
                  }}
                  onControlsReady={(ctrl) => {
                    graphControlsRef.current = ctrl;
                  }}
                  onSwitchToList={() => setViewMode("list")}
                />
              </div>

              {!isFullscreen && data && (
                <InvestigationPanel
                  selectedNode={selectedNode}
                  selectedEdge={selectedEdge}
                  allNodes={data.nodes}
                  campaigns={data.campaigns}
                  neighborhoodFocused={neighborhoodFocused}
                  desktopOpen={desktopPanelOpen}
                  mobileOpen={mobileDrawerOpen}
                  onSelectNodeById={(id) => handleSelectNodeById(id, false)}
                  onToggleNeighborhoodFocus={() =>
                    setNeighborhoodFocused((v) => {
                      const next = !v;
                      window.setTimeout(() => {
                        graphControlsRef.current?.fitToView();
                      }, 120);
                      return next;
                    })
                  }
                  onClearSelection={() => {
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                    setNeighborhoodFocused(false);
                  }}
                  onCollapseDesktop={() => setDesktopPanelOpen(false)}
                  onCloseMobile={() => setMobileDrawerOpen(false)}
                />
              )}

              {/* Mobile floating button to re-open detail drawer when viewing graph */}
              {!isFullscreen && data && data.nodes.length > 0 && (
                <div className="flex justify-end lg:hidden">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setMobileDrawerOpen(true)}
                  >
                    <PanelRightOpen className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                    {selectedNode || selectedEdge
                      ? "Inspect selection details"
                      : `View campaigns & details (${data.campaigns.length})`}
                  </Button>
                </div>
              )}
            </div>
          )}

          {data && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {data.summary.disclaimer} Last updated{" "}
              {formatPortalDateTime(data.generated_at)}.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default function ThreatGraphPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <ThreatGraphContent />
    </RoleGuard>
  );
}
