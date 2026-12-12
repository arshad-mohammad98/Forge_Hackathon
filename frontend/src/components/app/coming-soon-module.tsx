import Link from "next/link";
import { ArrowLeft, Construction } from "lucide-react";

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
import { cn } from "cn";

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
    <div className="mx-auto max-w-4xl">
      <div className="mb-6">
        <Link
          href="/app"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "gap-1.5",
          )}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to Dashboard
        </Link>
      </div>

      <Card className="border-border/90 bg-card/95 shadow-xl">
        <CardHeader className="gap-3 border-b border-border/70 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge
              variant="outline"
              className="border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
            >
              {moduleCode}
            </Badge>
            <Badge
              variant="outline"
              className="border-warning/45 bg-warning/15 font-mono text-[11px] text-warning"
            >
              Coming in phase {phase}
            </Badge>
          </div>
          <div className="flex items-center gap-3 pt-1">
            <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
              <Construction className="size-5" aria-hidden="true" />
            </span>
            <div>
              <CardTitle className="text-xl sm:text-2xl">{title}</CardTitle>
              <CardDescription className="mt-1">{description}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Planned Capabilities
          </p>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {highlights.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="text-primary">•</span>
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
