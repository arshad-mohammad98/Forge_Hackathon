"use client";

import dynamic from "next/dynamic";

import { CardGridSkeleton } from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";

const PredictionsDashboard = dynamic(
  () =>
    import("@/components/app/predictions/predictions-dashboard").then((m) => ({
      default: m.PredictionsDashboard,
    })),
  {
    ssr: false,
    loading: () => <CardGridSkeleton count={4} />,
  },
);

export default function PredictionsPage() {
  return (
    <RoleGuard allowedRoles={["admin", "faculty"]}>
      <PredictionsDashboard />
    </RoleGuard>
  );
}
