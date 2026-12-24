"use client";

import { Suspense } from "react";
import dynamic from "next/dynamic";

import { CardGridSkeleton } from "@/components/app/portal-states";

const DigitalTwinWorkbench = dynamic(
  () =>
    import("@/components/app/digital-twin/digital-twin-workbench").then(
      (mod) => ({
        default: mod.DigitalTwinWorkbench,
      }),
    ),
  {
    ssr: false,
    loading: () => <CardGridSkeleton count={3} />,
  },
);

export default function DigitalTwinPage() {
  return (
    <Suspense fallback={<CardGridSkeleton count={3} />}>
      <DigitalTwinWorkbench />
    </Suspense>
  );
}
