"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import { formatPortalDateTime } from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatApiError } from "@/lib/api/error-messages";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import {
  listAdminGrievances,
  reviewAdminGrievance,
  type AdminPrivacyGrievanceItem,
} from "@/lib/api/privacy";

export function AdminGrievancesCard() {
  const [items, setItems] = useState<AdminPrivacyGrievanceItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadGrievances = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listAdminGrievances({ limit: 20, offset: 0 });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(
        formatApiError(err, "Unable to load privacy grievances right now."),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () => listAdminGrievances({ limit: 20, offset: 0 }),
      { signal: controller.signal },
    )
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setError(
          formatApiError(err, "Unable to load privacy grievances right now."),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const handleReview = async (
    itemId: string,
    nextStatus: "in_review" | "resolved",
  ) => {
    const note = (notes[itemId] ?? "").trim();
    if (note.length < 5) {
      setError("Enter a resolution note of at least 5 characters before saving.");
      return;
    }
    setBusyId(itemId);
    setError(null);
    try {
      const updated = await reviewAdminGrievance(itemId, {
        status: nextStatus,
        resolution_note: note,
      });
      setItems((prev) =>
        prev.map((row) => (row.id === itemId ? updated : row)),
      );
    } catch (err) {
      setError(formatApiError(err, "Failed to update grievance status."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle>Privacy and grievance requests</CardTitle>
            <Badge variant={total > 0 ? "secondary" : "outline"}>{total}</Badge>
          </div>
          <CardDescription className="mt-1">
            Institution-scoped Data Principal inquiries, correction requests, and
            grievances awaiting review.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadGrievances()}
          disabled={loading}
        >
          <RefreshCw className="size-4" strokeWidth={1.5} aria-hidden="true" />
          Refresh
        </Button>
      </CardHeader>

      <CardContent className="space-y-3">
        {error && (
          <div
            role="alert"
            className="rounded-md border border-danger/30 bg-danger-subtle p-3 text-xs text-danger"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-2 py-2">
            <div className="h-12 rounded-md bg-neutral-subtle" />
            <div className="h-12 rounded-md bg-neutral-subtle" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No privacy inquiries or grievances have been submitted for this scope.
          </p>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 rounded-md border border-border bg-background p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-primary">
                      {item.reference}
                    </span>
                    <Badge variant="secondary">{item.category}</Badge>
                    <Badge
                      variant={
                        item.status === "resolved" ? "success" : "warning"
                      }
                    >
                      {item.status}
                    </Badge>
                  </div>
                  <span className="text-muted-foreground">
                    {formatPortalDateTime(item.created_at)}
                  </span>
                </div>

                <p className="text-foreground">
                  <span className="font-medium">{item.contact_name}</span> (
                  {item.contact_email})
                </p>
                <p className="leading-relaxed text-muted-foreground">
                  {item.details}
                </p>

                {item.resolution_note && (
                  <p className="rounded-md border border-border bg-surface px-3 py-2 text-muted-foreground">
                    <span className="font-medium text-foreground">
                      Resolution note:
                    </span>{" "}
                    {item.resolution_note}
                  </p>
                )}

                {item.status !== "resolved" && (
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                    <Input
                      placeholder="Enter response or resolution summary..."
                      value={notes[item.id] ?? ""}
                      onChange={(e) =>
                        setNotes((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                    />
                    <div className="flex shrink-0 gap-2">
                      {item.status === "open" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === item.id}
                          onClick={() => void handleReview(item.id, "in_review")}
                        >
                          Mark in review
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleReview(item.id, "resolved")}
                      >
                        Resolve
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
