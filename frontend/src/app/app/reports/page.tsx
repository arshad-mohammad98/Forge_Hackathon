"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, PlusCircle } from "lucide-react";

import {
  SeverityBadge,
  StatusBadge,
  TypeBadge,
} from "@/components/app/incident-badges";
import { useMockIncidents } from "@/components/app/mock-incidents-context";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/lib/auth";
import { cn } from "cn";

export default function MyReportsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { incidents } = useMockIncidents();
  const role = user?.role ?? "student";
  const persona = {
    name: user?.full_name ?? "Reporter",
    email: user?.email ?? "",
    institution: user?.institution_id ? "Your Institution" : "CyberShield Campus",
    badge: role,
  };

  // For admin prototype preview, show student reports fallback or all;
  // for student/faculty, scope list to current mock persona's submissions.
  const visibleReports =
    role === "admin"
      ? incidents
      : incidents.filter((inc) => inc.reporterEmail === persona.email);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            My Reports
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Click any submission row to open its read-only incident detail view.
          </p>
        </div>

        <Link
          href="/app/report"
          className={cn(
            buttonVariants({ variant: "default" }),
            "w-fit gap-2 font-semibold",
          )}
        >
          <PlusCircle className="size-4" aria-hidden="true" />
          Report Incident
        </Link>
      </div>

      <Card className="border-border/80 bg-card/90">
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="size-4 text-primary" aria-hidden="true" />
            Submitted Incidents ({visibleReports.length})
          </CardTitle>
          <CardDescription>
            Showing mock reports for {persona.name} ({persona.badge})
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {visibleReports.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No reports found for this mock persona yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/35 text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-3 font-medium">ID</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="hidden px-4 py-3 font-medium md:table-cell">
                      Summary
                    </th>
                    <th className="px-4 py-3 font-medium">Severity</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {visibleReports.map((inc) => (
                    <tr
                      key={inc.id}
                      onClick={() => router.push(`/app/reports/${inc.id}`)}
                      className="cursor-pointer transition-colors hover:bg-muted/40"
                    >
                      <td className="px-4 py-3.5 font-mono text-xs font-medium text-primary">
                        <Link
                          href={`/app/reports/${inc.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline"
                        >
                          {inc.id}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        <TypeBadge type={inc.type} />
                      </td>
                      <td className="hidden max-w-xs truncate px-4 py-3.5 text-foreground md:table-cell">
                        {inc.title}
                      </td>
                      <td className="px-4 py-3.5">
                        <SeverityBadge severity={inc.severity} />
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={inc.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-muted-foreground">
                        {inc.reportedAt}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
