"use client";

import { useEffect, useState } from "react";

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

  const variant = state === "unreachable" ? "destructive" : "secondary";

  return <Badge variant={variant}>{label}</Badge>;
}
