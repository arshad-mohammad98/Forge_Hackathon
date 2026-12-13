"use client";

import Link from "next/link";
import { AlertCircle, FileSearch, Lock, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApiError } from "@/lib/api";

export function formatPortalDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} className="border-border/70 bg-card/80">
          <CardHeader className="pb-2">
            <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
            <div className="mt-2 h-8 w-16 animate-pulse rounded bg-muted" />
          </CardHeader>
          <CardContent>
            <div className="h-3 w-36 animate-pulse rounded bg-muted/70" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function TableRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 py-2">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="h-12 w-full animate-pulse rounded-lg border border-border/60 bg-muted/35"
        />
      ))}
    </div>
  );
}

export function PortalErrorState({
  error,
  backHref = "/app",
  backLabel = "Return to Portal",
  onRetry,
}: {
  error: unknown;
  backHref?: string;
  backLabel?: string;
  onRetry?: () => void;
}) {
  const status = error instanceof ApiError ? error.status : null;
  const isForbidden = status === 403;
  const isNotFound = status === 404;

  const title = isForbidden
    ? "Not authorized"
    : isNotFound
      ? "Record not found"
      : "Unable to load data";
  const description = isForbidden
    ? "You do not have permission to access this resource."
    : isNotFound
      ? "The requested record does not exist or belongs to another institution."
      : error instanceof Error
        ? error.message
        : "An unexpected error occurred while contacting the backend.";

  const Icon = isForbidden ? Lock : isNotFound ? FileSearch : AlertCircle;

  return (
    <div className="mx-auto max-w-xl py-8">
      <Card className="border-danger/40 bg-card/90 shadow-lg">
        <CardHeader className="border-b border-border/60">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-lg text-danger">
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              {title}
            </CardTitle>
            {status && (
              <Badge
                variant="outline"
                className="border-danger/45 bg-danger/10 font-mono text-xs text-danger"
              >
                HTTP {status}
              </Badge>
            )}
          </div>
          <CardDescription className="pt-1 text-foreground/85">
            {description}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3 pt-5">
          <Link
            href={backHref}
            className={buttonVariants({ variant: "default" })}
          >
            {backLabel}
          </Link>
          {onRetry && !isForbidden && !isNotFound && (
            <Button
              type="button"
              variant="outline"
              onClick={onRetry}
              className="gap-1.5"
            >
              <RefreshCw className="size-3.5" />
              Retry
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
