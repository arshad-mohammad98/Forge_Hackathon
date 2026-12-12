"use client";

import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { API_BASE_URL, getBackendHealth, type HealthStatus } from "@/lib/api";

type ConnectionState = "checking" | "connected" | "unreachable";

export default function Home() {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("checking");
  const [health, setHealth] = useState<HealthStatus | null>(null);

  const checkHealth = useCallback(async () => {
    try {
      const data = await getBackendHealth();
      if (data.status === "ok") {
        setHealth(data);
        setConnectionState("connected");
      } else {
        setHealth(null);
        setConnectionState("unreachable");
      }
    } catch {
      setHealth(null);
      setConnectionState("unreachable");
    }
  }, []);

  useEffect(() => {
    let active = true;

    getBackendHealth()
      .then((data) => {
        if (!active) return;
        if (data.status === "ok") {
          setHealth(data);
          setConnectionState("connected");
        } else {
          setHealth(null);
          setConnectionState("unreachable");
        }
      })
      .catch(() => {
        if (!active) return;
        setHealth(null);
        setConnectionState("unreachable");
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleRecheck() {
    setConnectionState("checking");
    await checkHealth();
  }

  const statusText =
    connectionState === "connected"
      ? "Backend: connected"
      : connectionState === "unreachable"
        ? "Backend: unreachable"
        : "Backend: checking...";

  const badgeVariant =
    connectionState === "connected"
      ? "default"
      : connectionState === "unreachable"
        ? "destructive"
        : "secondary";

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>
            AI-Powered Intelligent Cybersecurity Platform for Educational
            Institutions
          </CardTitle>
          <CardDescription>
            Minimal P0 scaffold verifying frontend-to-backend connectivity.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">{statusText}</span>
              <span className="text-xs text-muted-foreground">
                Target: {API_BASE_URL}/api/health
                {health ? ` (${health.service})` : ""}
              </span>
            </div>
            <Badge variant={badgeVariant}>
              {connectionState === "connected"
                ? "Online"
                : connectionState === "unreachable"
                  ? "Offline"
                  : "Checking"}
            </Badge>
          </div>
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRecheck()}
              disabled={connectionState === "checking"}
            >
              Re-check Health
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
