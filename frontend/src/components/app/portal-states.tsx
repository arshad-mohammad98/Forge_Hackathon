"use client";

import Link from "next/link";

import { BackendStartupBanner } from "@/components/app/backend-startup-banner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApiError, isTransientError } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import { retryBackendConnection } from "@/lib/api/readiness";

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
            <div className="skeleton-shimmer h-3.5 w-24 rounded-md" />
            <div className="skeleton-shimmer mt-2 h-7 w-16 rounded-md" />
          </CardHeader>
          <CardContent>
            <div className="skeleton-shimmer h-3 w-36 rounded-md" />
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
          className="skeleton-shimmer h-11 w-full rounded-md border border-border"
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
  const transient = isTransientError(error);

  if (transient) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-8">
        <BackendStartupBanner
          onRetry={() => {
            void retryBackendConnection().then((ready) => {
              if (ready) {
                onRetry?.();
              }
            });
          }}
        />
        <div className="flex flex-wrap gap-3">
          <Link href={backHref} className={buttonVariants({ variant: "outline" })}>
            {backLabel}
          </Link>
          {onRetry && (
            <Button type="button" variant="default" onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      </div>
    );
  }

  const title = isForbidden
    ? "Not authorized"
    : isNotFound
      ? "Record not found"
      : transient
        ? "Service temporarily unavailable"
        : "Unable to load data";
  const description = isForbidden
    ? "You do not have permission to access this resource with your current account role."
    : isNotFound
      ? "The requested record does not exist or belongs to another institution."
      : formatApiError(
          error,
          "An unexpected error prevented this view from loading. Retry below or return to your portal home.",
        );

  return (
    <div className="mx-auto max-w-xl py-8">
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex items-center justify-between gap-2">
            <CardTitle
              className={transient ? "text-lg text-warning" : "text-lg text-danger"}
            >
              {title}
            </CardTitle>
            {status && !transient && (
              <Badge variant="destructive">HTTP {status}</Badge>
            )}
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
