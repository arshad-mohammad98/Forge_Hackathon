import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";

interface PageHeaderProps {
  title: string;
  description: string;
  badge?: string;
  actions?: ReactNode;
}

/**
 * Shared institutional page header pattern: serif h1 title, one-line muted
 * description, and primary actions aligned right.
 */
export function PageHeader({
  title,
  description,
  badge,
  actions,
}: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-3 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-[28px] sm:leading-tight">
            {title}
          </h1>
          {badge && <Badge variant="default">{badge}</Badge>}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 lg:max-w-[55%] lg:justify-end">
          {actions}
        </div>
      )}
    </header>
  );
}
