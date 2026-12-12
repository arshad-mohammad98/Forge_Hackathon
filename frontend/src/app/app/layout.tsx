import { Suspense, type ReactNode } from "react";

import { AppShell } from "@/components/app/app-shell";
import { PrototypeAppProvider } from "@/components/app/prototype-role-context";

export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <PrototypeAppProvider>
      <Suspense fallback={<div className="min-h-screen bg-background" />}>
        <AppShell>{children}</AppShell>
      </Suspense>
    </PrototypeAppProvider>
  );
}
