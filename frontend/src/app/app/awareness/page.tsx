"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";

import { CardGridSkeleton } from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";

const AwarenessHub = dynamic(
  () =>
    import("@/components/app/awareness/awareness-hub").then((m) => ({
      default: m.AwarenessHub,
    })),
  {
    ssr: false,
    loading: () => <CardGridSkeleton count={4} />,
  },
);

export default function AwarenessPage() {
  return (
    <RoleGuard allowedRoles={["student", "faculty", "admin"]}>
      <Suspense fallback={<CardGridSkeleton count={4} />}>
        <AwarenessHub />
      </Suspense>
    </RoleGuard>
  );
}
