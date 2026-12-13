import type { ReactNode } from "react";

import { SiteFooter } from "@/components/layout/footer";
import { SiteNavbar } from "@/components/layout/navbar";

interface SiteShellProps {
  children: ReactNode;
}

export function SiteShell({ children }: SiteShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-base text-foreground">
      <SiteNavbar />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
