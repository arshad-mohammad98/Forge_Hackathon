"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "cn";

import { PageHeader } from "@/components/app/page-header";
import {
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/lib/api/notifications";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import type { NotificationType } from "@/lib/api/types";

const TYPE_VARIANTS: Record<
  NotificationType,
  "destructive" | "secondary" | "success" | "default"
> = {
  critical_alert: "destructive",
  announcement: "secondary",
  incident_submitted: "secondary",
  incident_status: "secondary",
  incident_assigned: "secondary",
  incident_note: "secondary",
  account: "secondary",
};

const TYPE_LABELS: Record<NotificationType, string> = {
  critical_alert: "Critical alert",
  announcement: "Announcement",
  incident_submitted: "Submitted",
  incident_status: "Status update",
  incident_assigned: "Assigned",
  incident_note: "New note",
  account: "Account",
};

export default function AlertsPage() {
  const router = useRouter();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const fetchNotifications = useCallback(
    async (unreadFlag: boolean, nextOffset: number) => {
      return listNotifications({
        unread_only: unreadFlag,
        limit,
        offset: nextOffset,
      });
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => fetchNotifications(unreadOnly, offset), {
      signal: controller.signal,
    })
      .then((res) => {
        if (active) {
          setItems(res.items);
          setTotal(res.total);
          setError(null);
        }
      })
      .catch((err) => {
        if (active && !(err instanceof Error && err.name === "AbortError")) {
          setError(err);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [fetchNotifications, unreadOnly, offset]);

  const reloadNow = async (
    nextUnread = unreadOnly,
    nextOffset = offset,
  ) => {
    setLoading(true);
    try {
      const res = await fetchWithColdStartRecovery(() =>
        fetchNotifications(nextUnread, nextOffset),
      );
      setItems(res.items);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleMarkRead = async (
    notif: NotificationItem,
    navigateAfter = false,
  ) => {
    if (!notif.read_at) {
      try {
        const updated = await markNotificationRead(notif.id);
        setItems((prev) =>
          unreadOnly
            ? prev.filter((item) => item.id !== updated.id)
            : prev.map((item) => (item.id === updated.id ? updated : item)),
        );
        if (unreadOnly) {
          setTotal((prev) => Math.max(0, prev - 1));
        }
        window.dispatchEvent(
          new CustomEvent("cybershield:notifications-updated"),
        );
      } catch {
        // Ignore transient failure when navigating.
      }
    }
    if (navigateAfter && notif.link && notif.link.startsWith("/")) {
      router.push(notif.link);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      window.dispatchEvent(new CustomEvent("cybershield:notifications-updated"));
      await reloadNow(unreadOnly, 0);
      setOffset(0);
    } catch (err) {
      setError(err);
    }
  };

  if (error && items.length === 0) {
    return (
      <PortalErrorState
        error={error}
        backHref="/app"
        backLabel="Back to Dashboard"
        onRetry={() => void reloadNow()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Alerts and notifications"
        description="Institution announcements, incident status updates, and high-severity triage notices."
        actions={
          <>
            <Button
              type="button"
              variant={unreadOnly ? "default" : "outline"}
              onClick={() => {
                const next = !unreadOnly;
                setUnreadOnly(next);
                setOffset(0);
                setLoading(true);
              }}
            >
              {unreadOnly ? "Showing unread" : "Unread only"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleMarkAllRead()}
            >
              Mark all read
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void reloadNow()}
              disabled={loading}
            >
              <RefreshCw className="size-4" strokeWidth={1.5} />
              Refresh
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Notification history ({total})</CardTitle>
          <CardDescription>
            Scoped strictly to your account and verified institution.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {loading ? (
            <TableRowsSkeleton rows={5} />
          ) : items.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-muted-foreground">
                {unreadOnly
                  ? "No unread notifications remaining."
                  : "No notifications yet."}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {items.map((item) => {
                const isUnread = !item.read_at;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex flex-col justify-between gap-3 rounded-md border p-3 transition-colors duration-150 sm:flex-row sm:items-center sm:p-4",
                      isUnread
                        ? "border-primary/40 bg-accent-subtle/40"
                        : "border-border bg-surface",
                    )}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={TYPE_VARIANTS[item.type]}>
                          {TYPE_LABELS[item.type]}
                        </Badge>
                        {isUnread && <Badge variant="default">Unread</Badge>}
                        <span className="text-xs text-muted-foreground">
                          {formatPortalDateTime(item.created_at)}
                        </span>
                      </div>
                      <p className="font-medium text-foreground">{item.title}</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {item.body}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {isUnread && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
                          onClick={() => void handleMarkRead(item, false)}
                        >
                          Mark read
                        </Button>
                      )}
                      {item.link && item.link.startsWith("/") && (
                        <Link
                          href={item.link}
                          onClick={() => void handleMarkRead(item, false)}
                          className={cn(
                            buttonVariants({
                              variant: "outline",
                              size: "sm",
                            }),
                            "min-h-9 flex-1 sm:min-h-8 sm:flex-initial",
                          )}
                        >
                          Open
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}

              {total > limit && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-muted-foreground">
                  <span>
                    Showing {offset + 1}–{Math.min(offset + items.length, total)}{" "}
                    of {total}
                  </span>
                  <div className="flex w-full gap-2 sm:w-auto">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={offset === 0}
                      className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
                      onClick={() => {
                        setLoading(true);
                        setOffset((prev) => Math.max(0, prev - limit));
                      }}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={offset + limit >= total}
                      className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
                      onClick={() => {
                        setLoading(true);
                        setOffset((prev) => prev + limit);
                      }}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
