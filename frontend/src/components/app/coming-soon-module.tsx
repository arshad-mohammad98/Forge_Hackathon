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
import type { UserRole } from "@/lib/auth";

interface ComingSoonModuleProps {
  title: string;
  moduleCode: string;
  phase: string;
  description: string;
  highlights: readonly string[];
  allowedRoles?: readonly UserRole[];
}

export function ComingSoonModule({
  title,
  moduleCode,
  phase,
  description,
  highlights,
  allowedRoles,
}: ComingSoonModuleProps) {
  const content = (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        description={description}
        actions={
          <Link
            href="/app"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to dashboard
          </Link>
        }
      />

      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Module status</CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant="secondary">{moduleCode}</Badge>
              <Badge variant="secondary">Scheduled for phase {phase}</Badge>
            </div>
          </div>
          <CardDescription>
            This section is planned for a later milestone and does not yet execute backend requests.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm font-medium text-foreground">
            Planned capabilities
          </p>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {highlights.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden="true">-</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );

  if (allowedRoles && allowedRoles.length > 0) {
    return <RoleGuard allowedRoles={allowedRoles}>{content}</RoleGuard>;
  }

  return content;
}
