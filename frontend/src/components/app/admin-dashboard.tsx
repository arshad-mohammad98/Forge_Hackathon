"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  ShieldAlert,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "cn";

import { useMockIncidents } from "@/components/app/mock-incidents-context";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  MOCK_ACTIVITY_FEED,
  MOCK_DEPARTMENT_RISK,
  MOCK_INCIDENTS_TIMELINE,
} from "@/lib/mock-data";

export function AdminDashboard() {
  const { incidents } = useMockIncidents();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(timer);
  }, []);

  const totalIncidents = incidents.length;
  const highRiskCount = incidents.filter(
    (inc) => inc.severity === "critical" || inc.severity === "high",
  ).length;
  const openCount = incidents.filter(
    (inc) =>
      inc.status === "new" ||
      inc.status === "under_review" ||
      inc.status === "investigating",
  ).length;
  const resolvedThisWeek = incidents.filter(
    (inc) => inc.status === "resolved" || inc.status === "closed",
  ).length;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <Badge
            variant="outline"
            className="border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
          >
            Institution SOC Overview (Mock)
          </Badge>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            Security Operations Dashboard
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Campus-wide incident triage metrics, department risk estimates, and
            analyst activity.
          </p>
        </div>

        <Link
          href="/app/incidents"
          className={cn(
            buttonVariants({ variant: "default", size: "lg" }),
            "w-fit gap-2 font-semibold",
          )}
        >
          Open Incident Queue
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>

      {/* Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>Total incidents</span>
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-3xl font-semibold">
              {totalIncidents}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Mock campus queue records
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>High-risk alerts</span>
              <AlertTriangle
                className="size-4 text-danger"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="text-3xl font-semibold text-danger">
              {highRiskCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Critical &amp; high severity reports
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>Open</span>
              <FolderOpen className="size-4 text-warning" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-3xl font-semibold text-warning">
              {openCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            New, under review, or investigating
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs uppercase tracking-wider">
              <span>Resolved this week</span>
              <CheckCircle2
                className="size-4 text-success"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="text-3xl font-semibold text-success">
              {resolvedThisWeek}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Resolved or closed incidents
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-border/80 bg-card/90 lg:col-span-7">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="text-base">Incidents Over Time</CardTitle>
            <CardDescription>
              7-day mock trend of reported vs. resolved incidents
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <div className="h-64 w-full">
              {mounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={[...MOCK_INCIDENTS_TIMELINE]}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#1d2b44" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="day"
                      stroke="#94a3b8"
                      fontSize={12}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="#94a3b8"
                      fontSize={12}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0c1424",
                        borderColor: "#1d2b44",
                        borderRadius: "0.75rem",
                        color: "#f1f5f9",
                        fontSize: "12px",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="incidents"
                      name="Reported"
                      stroke="#06b6d4"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: "#06b6d4" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="resolved"
                      name="Resolved"
                      stroke="#10b981"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#10b981" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Loading chart...
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/90 lg:col-span-5">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="text-base">
              Risk by Department (Estimated)
            </CardTitle>
            <CardDescription>
              Mock departmental risk index (0–100)
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <div className="h-64 w-full">
              {mounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[...MOCK_DEPARTMENT_RISK]}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#1d2b44" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="department"
                      stroke="#94a3b8"
                      fontSize={11}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="#94a3b8"
                      fontSize={12}
                      domain={[0, 100]}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0c1424",
                        borderColor: "#1d2b44",
                        borderRadius: "0.75rem",
                        color: "#f1f5f9",
                        fontSize: "12px",
                      }}
                    />
                    <Bar
                      dataKey="riskScore"
                      name="Estimated Risk"
                      fill="#f59e0b"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Loading chart...
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Activity Feed */}
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="flex flex-row items-center justify-between border-b border-border/70 pb-4">
          <div>
            <CardTitle className="text-base">Recent Activity Feed</CardTitle>
            <CardDescription>
              Latest triage updates, indicator links, and resolutions
            </CardDescription>
          </div>
          <Link
            href="/app/incidents"
            className="text-xs font-medium text-primary hover:underline"
          >
            View all incidents
          </Link>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pt-4">
          {MOCK_ACTIVITY_FEED.map((item) => {
            const dotClass =
              item.tone === "danger"
                ? "bg-danger"
                : item.tone === "warning"
                  ? "bg-warning"
                  : item.tone === "success"
                    ? "bg-success"
                    : "bg-primary";

            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/75 bg-muted/30 px-3.5 py-2.5 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span
                    className={cn("size-2 shrink-0 rounded-full", dotClass)}
                    aria-hidden="true"
                  />
                  <p className="text-xs sm:text-sm">
                    <span className="font-medium text-foreground">
                      {item.actor}
                    </span>{" "}
                    <span className="text-muted-foreground">{item.action}</span>{" "}
                    <span className="font-mono text-primary">{item.target}</span>
                  </p>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {item.timeAgo}
                </span>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
