"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Building2,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
} from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type AdminAwarenessAnalyticsResponse,
  getAdminAwarenessAnalytics,
} from "@/lib/api/awareness";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import { pluralCount } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { cn } from "cn";

export function AdminAwarenessAnalyticsPanel() {
  const { demoSessionEpoch } = useAuth();
  const [data, setData] = useState<AdminAwarenessAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const loadAnalytics = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetchWithColdStartRecovery(() =>
        getAdminAwarenessAnalytics({ bypassCache: !isInitial }),
      );
      setData(res);
      setError(null);
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        setError(err);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () => getAdminAwarenessAnalytics({ signal: controller.signal }),
      { signal: controller.signal },
    )
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (active && !(err instanceof Error && err.name === "AbortError")) {
          setError(err);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [demoSessionEpoch]);

  if (loading) return <CardGridSkeleton count={3} />;
  if (error || !data) {
    return <PortalErrorState error={error} onRetry={() => void loadAnalytics(true)} />;
  }

  return (
    <div className="space-y-5" data-testid="admin-awareness-analytics-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={data.is_synthetic_demo_data ? "amber" : "default"}>
            {data.is_synthetic_demo_data
              ? "Synthetic Demo Aggregate Telemetry"
              : "Institutional Aggregate Analytics"}
          </Badge>
          <span className="text-muted-foreground">{data.institution_name}</span>
          <span className="text-muted-foreground">
            · Updated {formatPortalDateTime(data.generated_at)}
          </span>
        </div>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => void loadAnalytics(false)}
          disabled={refreshing}
        >
          <RefreshCw
            className={cn("size-3.5", refreshing && "animate-spin")}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Privacy & Non-Individual Notice */}
      <p className="rounded-lg border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground">
        <ShieldCheck className="mr-1.5 inline size-3.5 text-primary" aria-hidden="true" />
        {data.privacy_notice}
      </p>

      {/* 4 Headline Aggregate Metrics */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card accent="blue" className="border-t-[3px] border-t-primary">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs">Eligible campus learners</CardDescription>
            <CardTitle className="font-serif text-3xl font-normal tabular-nums text-foreground">
              {data.eligible_learners}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {data.denominator_definitions.eligible_learners}
          </CardContent>
        </Card>

        <Card accent="teal" className="border-t-[3px] border-t-teal">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs">Participation rate</CardDescription>
            <CardTitle className="font-serif text-3xl font-normal tabular-nums text-teal-dark">
              {data.participation_pct}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs tabular-nums text-muted-foreground">
            {data.active_participants} of {data.eligible_learners} learners active
          </CardContent>
        </Card>

        <Card accent="blue" className="border-t-[3px] border-t-primary">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs">Overall module completion</CardDescription>
            <CardTitle className="font-serif text-3xl font-normal tabular-nums text-primary-dark">
              {data.completion_pct}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs tabular-nums text-muted-foreground">
            {pluralCount(data.fully_completed_learners, "learner")} passed all 8 modules
          </CardContent>
        </Card>

        <Card accent="amber" className="border-t-[3px] border-t-amber">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs">Average quiz performance</CardDescription>
            <CardTitle className="font-serif text-3xl font-normal tabular-nums text-foreground">
              {data.average_quiz_score_pct !== null
                ? `${data.average_quiz_score_pct}%`
                : "Suppressed"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {data.average_quiz_score_pct !== null
              ? "Across submitted module attempts (>= 5 learners)."
              : "Withheld until >= 5 learners attempt quizzes."}
          </CardContent>
        </Card>
      </section>

      {/* Module Engagement & Most Misunderstood Topics */}
      <section className="grid gap-4 lg:grid-cols-12">
        <Card accent="blue" className="lg:col-span-7">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="size-4 text-primary" aria-hidden="true" />
              <CardTitle className="text-base">Module engagement across 8 tracks</CardTitle>
            </div>
            <CardDescription className="text-xs">
              Lessons completed, quiz attempts, passes, and privacy-thresholded scores
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto pt-3">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Module</th>
                  <th className="px-2 py-2 font-medium">Lessons</th>
                  <th className="px-2 py-2 font-medium">Attempts</th>
                  <th className="px-2 py-2 font-medium">Passed</th>
                  <th className="py-2 pl-2 font-medium">Avg score</th>
                </tr>
              </thead>
              <tbody>
                {data.module_engagement.map((m) => (
                  <tr
                    key={m.slug}
                    className="border-b border-border/60 last:border-b-0"
                  >
                    <td className="py-2.5 pr-3 font-medium text-foreground">
                      <Link
                        href={`/app/awareness?module=${encodeURIComponent(m.slug)}`}
                        className="hover:text-primary hover:underline"
                      >
                        {m.title}
                      </Link>
                    </td>
                    <td className="px-2 py-2.5 tabular-nums">{m.lessons_completed_count}</td>
                    <td className="px-2 py-2.5 tabular-nums">{m.quiz_attempts_count}</td>
                    <td className="px-2 py-2.5 tabular-nums">{m.passed_count}</td>
                    <td className="py-2.5 pl-2 tabular-nums">
                      {m.average_score_pct !== null ? (
                        <Badge variant="teal">{m.average_score_pct}%</Badge>
                      ) : m.score_suppressed_reason ? (
                        <span className="text-[11px] text-muted-foreground">
                          Suppressed (&lt;5)
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card accent="amber" className="lg:col-span-5">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="size-4 text-amber-dark" aria-hidden="true" />
              <CardTitle className="text-base">Frequently misunderstood topics</CardTitle>
            </div>
            <CardDescription className="text-xs">
              Aggregate incorrect topic tags (individual responses are never disclosed)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            {data.misunderstood_topics.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No incorrect topic trends recorded yet.
              </p>
            ) : (
              <>
                <div className="h-44 w-full">
                  {mounted ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.misunderstood_topics}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
                      >
                        <CartesianGrid
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                          horizontal={false}
                        />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                        <YAxis
                          type="category"
                          dataKey="topic_tag"
                          width={120}
                          tick={{ fontSize: 10, fill: "var(--foreground)" }}
                        />
                        <Tooltip />
                        <Bar
                          dataKey="miss_count"
                          name="Aggregate misses"
                          fill="var(--primary)"
                          radius={[0, 4, 4, 0]}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full w-full rounded bg-background" />
                  )}
                </div>

                <div className="space-y-1.5 text-xs">
                  {data.recommended_campaigns.map((rec) => (
                    <div
                      key={rec}
                      className="flex items-start gap-2 rounded-md border border-border bg-background/70 px-3 py-2"
                    >
                      <CheckCircle2
                        className="mt-0.5 size-3.5 shrink-0 text-teal-dark"
                        aria-hidden="true"
                      />
                      <span className="text-foreground">{rec}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Privacy-Thresholded Department Participation + Denominator Definitions */}
      <section className="grid gap-4 lg:grid-cols-12">
        <Card accent="blue" className="lg:col-span-7" data-testid="dept-awareness-table">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Building2 className="size-4 text-primary" aria-hidden="true" />
              <CardTitle className="text-base">Department participation</CardTitle>
            </div>
            <CardDescription className="text-xs">
              Departments below the 5-learner group privacy threshold hide small-group metrics
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto pt-3">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Department</th>
                  <th className="px-2 py-2 font-medium">Eligible</th>
                  <th className="px-2 py-2 font-medium">Participation</th>
                  <th className="py-2 pl-2 font-medium">Privacy status</th>
                </tr>
              </thead>
              <tbody>
                {data.department_participation.map((dept) => (
                  <tr
                    key={dept.department_id}
                    className="border-b border-border/60 last:border-b-0"
                  >
                    <td className="py-2.5 pr-3 font-medium text-foreground">
                      {dept.department_name}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums">
                      {dept.eligible_learners ?? "Suppressed"}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums">
                      {dept.participation_pct !== null
                        ? `${dept.participation_pct}% (${dept.active_participants})`
                        : "Suppressed"}
                    </td>
                    <td className="py-2.5 pl-2">
                      {dept.privacy_suppressed ? (
                        <Badge variant="outline" className="gap-1">
                          <AlertCircle className="size-3 text-amber-dark" aria-hidden="true" />
                          <span>Protected (&lt;5 threshold)</span>
                        </Badge>
                      ) : (
                        <Badge variant="teal">Aggregate OK</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card accent="blue" className="lg:col-span-5">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-primary" aria-hidden="true" />
              <CardTitle className="text-base">Exact metric denominators</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 pt-3 text-xs text-muted-foreground">
            {Object.entries(data.denominator_definitions).map(([k, desc]) => (
              <div
                key={k}
                className="rounded-md border border-border bg-background/60 px-3 py-2"
              >
                <p className="font-semibold text-foreground">{k}</p>
                <p className="mt-0.5 leading-relaxed">{desc}</p>
              </div>
            ))}
            <p className="pt-1 text-[11px]">
              <Info className="mr-1 inline size-3 text-primary" aria-hidden="true" />
              Need predictive trend context alongside outreach planning?{" "}
              <Link href="/app/predictions" className="text-primary hover:underline">
                Open Predictive Security Intelligence →
              </Link>
            </p>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
