"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { getBackendHealth } from "@/lib/api";

type HealthState = "checking" | "connected" | "unreachable";

export function BackendHealthPill() {
  const [state, setState] = useState<HealthState>("checking");

  useEffect(() => {
    let active = true;

    getBackendHealth()
      .then((data) => {
        if (!active) return;
        setState(data.status === "ok" ? "connected" : "unreachable");
      })
      .catch(() => {
        if (!active) return;
        setState("unreachable");
      });

    return () => {
      active = false;
    };
  }, []);

  const label =
    state === "connected"
      ? "Backend: connected"
      : state === "unreachable"
        ? "Backend: unreachable"
        : "Backend: checking...";

  const badgeClass =
    state === "connected"
      ? "border-success/40 bg-success/15 text-success"
      : state === "unreachable"
        ? "border-danger/40 bg-danger/15 text-danger"
        : "border-border bg-muted text-muted-foreground";

  return (
    <Badge
      variant="outline"
      className={`gap-1.5 px-2.5 py-1 font-mono text-[11px] ${badgeClass}`}
    >
      <Activity className="size-3" aria-hidden="true" />
      {label}
    </Badge>
  );
}
