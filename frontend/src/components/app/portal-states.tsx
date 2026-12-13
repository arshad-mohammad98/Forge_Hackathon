"use client";

import Link from "next/link";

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
        <Card key={idx}>
          <CardHeader className="pb-2">
            <div className="h-3.5 w-24 rounded-md bg-neutral-subtle" />
            <div className="mt-2 h-7 w-16 rounded-md bg-neutral-subtle" />
          </CardHeader>
          <CardContent>
            <div className="h-3 w-36 rounded-md bg-neutral-subtle" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function TableRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2.5 py-2">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="h-11 w-full rounded-md border border-border bg-neutral-subtle"
        />
      ))}
    </div>
  );
}

export function PortalErrorState({
  error,
  backHref = "/app",
  backLabel = "Return to portal",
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

  return (
    <div className="mx-auto max-w-xl py-8">
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-lg text-danger">{title}</CardTitle>
            {status && <Badge variant="destructive">HTTP {status}</Badge>}
          </div>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3 pt-1">
          <Link
            href={backHref}
            className={buttonVariants({ variant: "default" })}
          >
            {backLabel}
          </Link>
          {onRetry && !isForbidden && !isNotFound && (
            <Button type="button" variant="outline" onClick={onRetry}>
              Retry
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
