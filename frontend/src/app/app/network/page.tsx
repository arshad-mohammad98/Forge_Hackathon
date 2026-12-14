import Link from "next/link";

import { PageHeader } from "@/components/app/page-header";
import { RoleGuard } from "@/components/app/role-guard";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function NetworkPlaceholderPage() {
  return (
    <RoleGuard allowedRoles={["admin", "super_admin"]}>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Campus Network Anomaly Monitor"
          description="Analyzes synthetic campus authentication velocity and subnet anomaly patterns."
          actions={
            <Link href="/app/security" className={buttonVariants()}>
              Open Security Signals
            </Link>
          }
        />

        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Login anomaly detection is active</CardTitle>
              <Badge variant="success">Live in Security Signals</Badge>
            </div>
            <CardDescription>
              Authentication anomaly rules and Isolation Forest telemetry live on the Security Signals page; packet-level campus subnet telemetry arrives in phase P4.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <p>
              Inspect brute-force bursts, password spraying, unusual hours, and model metrics on Security Signals.
            </p>
            <Link
              href="/app/security"
              className={buttonVariants({ variant: "outline" })}
            >
              Go to Security Signals
            </Link>
          </CardContent>
        </Card>
      </div>
    </RoleGuard>
  );
}
