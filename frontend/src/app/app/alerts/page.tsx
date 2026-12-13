"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  BellRing,
  Check,
  CheckCheck,
  ExternalLink,
  Megaphone,
  RefreshCw,
} from "lucide-react";
import { cn } from "cn";

import {
  formatPortalDateTime,
  PortalErrorState,
  TableRowsSkeleton,
} from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import type { NotificationType } from "@/lib/api/types";

const TYPE_STYLES: Record<NotificationType, string> = {
  critical_alert: "border-danger/45 bg-danger/10 text-danger",
  announcement: "border-warning/45 bg-warning/10 text-warning",
  incident_submitted: "border-primary/40 bg-primary/10 text-primary",
  incident_status: "border-success/45 bg-success/10 text-success",
  incident_assigned: "border-primary/40 bg-primary/10 text-primary",
  incident_note: "border-border bg-secondary text-secondary-foreground",
  account: "border-border bg-muted/40 text-muted-foreground",
};

const TYPE_LABELS: Record<NotificationType, string> = {
  critical_alert: "Critical Alert",
  announcement: "Announcement",
  incident_submitted: "Submitted",
  incident_status: "Status Update",
  incident_assigned: "Assigned",
  incident_note: "New Note",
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
    fetchNotifications(unreadOnly, offset)
      .then((res) => {
        if (active) {
          setItems(res.items);
          setTotal(res.total);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchNotifications, unreadOnly, offset]);

  const reloadNow = async (
    nextUnread = unreadOnly,
    nextOffset = offset,
  ) => {
    setLoading(true);
    try {
      const res = await fetchNotifications(nextUnread, nextOffset);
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
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Alerts &amp; Notifications
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Institution announcements, incident status updates, and high-risk
            triage alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={unreadOnly ? "default" : "outline"}
            size="sm"
            onClick={() => {
              const next = !unreadOnly;
              setUnreadOnly(next);
              setOffset(0);
              setLoading(true);
            }}
          >
            {unreadOnly ? "Showing Unread" : "Unread Only"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleMarkAllRead()}
            className="gap-1.5"
          >
            <CheckCheck className="size-3.5" />
            Mark all read
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void reloadNow()}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      <Card className="border-border/80 bg-card/90">
        <CardHeader className="border-b border-border/60">
          <CardTitle className="flex items-center gap-2 text-lg">
            <BellRing className="size-4 text-primary" aria-hidden="true" />
            Notification History ({total})
          </CardTitle>
          <CardDescription>
            Scoped strictly to your account and verified institution.
          </CardDescription>
        </CardHeader>

        <CardContent className="pt-5">
          {loading ? (
            <TableRowsSkeleton rows={5} />
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 p-10 text-center">
              <Megaphone
                className="mx-auto mb-2 size-7 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                {unreadOnly
                  ? "No unread notifications remaining"
                  : "No notifications yet"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Updates appear here when incidents are submitted, assigned,
                updated, or when campus admins broadcast announcements.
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
                      "flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors sm:flex-row sm:items-center",
                      isUnread
                        ? "border-primary/45 bg-primary/5"
                        : "border-border/75 bg-muted/20",
                    )}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={cn(
                            "font-mono text-[10px]",
                            TYPE_STYLES[item.type],
                          )}
                        >
                          {TYPE_LABELS[item.type]}
                        </Badge>
                        {isUnread && (
                          <Badge
                            variant="outline"
                            className="border-primary/45 bg-primary/15 font-mono text-[10px] text-primary"
                          >
                            Unread
                          </Badge>
                        )}
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {formatPortalDateTime(item.created_at)}
                        </span>
                      </div>
                      <p className="font-medium text-foreground">{item.title}</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {item.body}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isUnread && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleMarkRead(item, false)}
                          className="gap-1 text-xs"
                        >
                          <Check className="size-3.5" />
                          Mark read
                        </Button>
                      )}
                      {item.link && item.link.startsWith("/") && (
                        <Link
                          href={item.link}
                          onClick={() => void handleMarkRead(item, false)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/45 hover:text-primary"
                        >
                          Open
                          <ExternalLink className="size-3" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}

              {total > limit && (
                <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-4 text-xs text-muted-foreground">
                  <span>
                    Showing {offset + 1}–{Math.min(offset + items.length, total)}{" "}
                    of {total}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={offset === 0}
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
