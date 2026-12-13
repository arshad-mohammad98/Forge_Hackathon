"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  BookOpenCheck,
  Bot,
  CheckCheck,
  CheckSquare,
  Crosshair,
  FileText,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Network,
  ScanSearch,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCircle,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";

import { formatPortalDateTime } from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/lib/api/notifications";
import { useAuth, type UserRole } from "@/lib/auth";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
}

const REPORTER_NAV: readonly NavItem[] = [
  { label: "Dashboard", href: "/app", icon: LayoutDashboard },
  { label: "Report Incident", href: "/app/report", icon: AlertTriangle },
  { label: "Scan Link/Message", href: "/app/scan", icon: ScanSearch },
  { label: "My Reports", href: "/app/reports", icon: FileText },
  { label: "Alerts", href: "/app/alerts", icon: BellRing },
  { label: "Awareness", href: "/app/awareness", icon: BookOpenCheck },
  { label: "Profile", href: "/app/profile", icon: UserCircle },
];

const ADMIN_NAV: readonly NavItem[] = [
  { label: "Dashboard", href: "/app", icon: LayoutDashboard },
  { label: "Incidents", href: "/app/incidents", icon: ShieldAlert },
  { label: "Users", href: "/app/users", icon: Users },
  { label: "Alerts", href: "/app/alerts", icon: BellRing },
  { label: "Threat Graph", href: "/app/threat-graph", icon: Network },
  { label: "AI Analyst", href: "/app/ai-analyst", icon: Bot },
  { label: "Approvals", href: "/app/approvals", icon: CheckSquare },
  { label: "Simulator", href: "/app/simulator", icon: Crosshair },
  { label: "Leak Scanner", href: "/app/leak-scanner", icon: KeyRound },
  { label: "Network", href: "/app/network", icon: Activity },
  { label: "Predictions", href: "/app/predictions", icon: TrendingUp },
  { label: "Audit Logs", href: "/app/audit-logs", icon: ScrollText },
  { label: "Profile", href: "/app/profile", icon: UserCircle },
];

const ROLE_LABELS: Record<UserRole, string> = {
  student: "Student",
  faculty: "Faculty",
  admin: "Institution Admin",
  super_admin: "Super Admin",
};

// Sidebar links reflect the authenticated user.role for navigation UX only;
// the backend remains the source of truth for authorization on every endpoint.
function getNavForRole(role: UserRole): readonly NavItem[] {
  if (role === "admin" || role === "super_admin") {
    return ADMIN_NAV;
  }
  return REPORTER_NAV;
}

function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/app") {
    return pathname === "/app";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const [unreadCount, setUnreadCount] = useState(0);
  const [recentNotifications, setRecentNotifications] = useState<
    NotificationItem[]
  >([]);
  const [notifsLoading, setNotifsLoading] = useState(false);

  const refreshUnreadCount = useCallback(async () => {
    if (!user) return;
    try {
      const count = await getUnreadNotificationCount();
      setUnreadCount(count);
    } catch {
      // Ignore transient poll errors; auth failures are handled by apiFetch.
    }
  }, [user]);

  const loadLatestFive = useCallback(async () => {
    if (!user) return;
    setNotifsLoading(true);
    try {
      const res = await listNotifications({ limit: 5, offset: 0 });
      setRecentNotifications(res.items);
    } catch {
      setRecentNotifications([]);
    } finally {
      setNotifsLoading(false);
    }
  }, [user]);

  // Poll unread count every 30 seconds and sync on custom alerts page updates.
  useEffect(() => {
    if (!user) return;

    let active = true;
    const syncInitial = async () => {
      try {
        const count = await getUnreadNotificationCount();
        if (active) setUnreadCount(count);
      } catch {
        // Ignore transient network failures.
      }
    };
    void syncInitial();

    const intervalId = setInterval(() => {
      void refreshUnreadCount();
    }, 30_000);

    const onUpdated = () => {
      void refreshUnreadCount();
    };
    window.addEventListener("cybershield:notifications-updated", onUpdated);

    return () => {
      active = false;
      clearInterval(intervalId);
      window.removeEventListener(
        "cybershield:notifications-updated",
        onUpdated,
      );
    };
  }, [user, refreshUnreadCount]);

  if (!user) {
    return null;
  }

  const navItems = getNavForRole(user.role);
  const roleLabel = ROLE_LABELS[user.role];

  const closeMenus = () => {
    setNotifOpen(false);
    setUserMenuOpen(false);
  };

  const handleToggleNotifBell = () => {
    setUserMenuOpen(false);
    const nextOpen = !notifOpen;
    setNotifOpen(nextOpen);
    if (nextOpen) {
      void loadLatestFive();
      void refreshUnreadCount();
    }
  };

  const handleNotificationClick = async (item: NotificationItem) => {
    if (!item.read_at) {
      try {
        const updated = await markNotificationRead(item.id);
        setRecentNotifications((prev) =>
          prev.map((n) => (n.id === updated.id ? updated : n)),
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
        window.dispatchEvent(
          new CustomEvent("cybershield:notifications-updated"),
        );
      } catch {
        // Navigate cleanly even if read mark fails transiently.
      }
    }
    setNotifOpen(false);
    if (item.link && item.link.startsWith("/")) {
      router.push(item.link);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setRecentNotifications((prev) =>
        prev.map((n) => (n.read_at ? n : { ...n, read_at: nowIso })),
      );
      setUnreadCount(0);
      window.dispatchEvent(new CustomEvent("cybershield:notifications-updated"));
    } catch {
      // Keep UI responsive on transient error.
    }
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 border-b border-border/80 px-4">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex min-w-0 items-center gap-2.5 font-semibold tracking-tight text-foreground"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/35 bg-primary/10 text-primary">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">CyberShield</p>
            <p className="truncate font-mono text-[10px] text-primary">
              {user.role === "admin" || user.role === "super_admin"
                ? "SOC Operations"
                : "Campus Portal"}
            </p>
          </div>
        </Link>
      </div>

      <nav
        aria-label="Portal Navigation"
        className="flex-1 overflow-y-auto px-3 py-4"
      >
        <p className="mb-2 px-2.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          {roleLabel}
        </p>
        <ul className="flex flex-col gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => {
                    closeMenus();
                    onNavigate?.();
                  }}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                    active
                      ? "border border-primary/35 bg-primary/12 text-primary shadow-xs"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && (
                    <Badge
                      variant="outline"
                      className="h-4 border-border/80 px-1 font-mono text-[9px]"
                    >
                      {item.badge}
                    </Badge>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-border/80 p-3">
        <div className="rounded-lg border border-border/70 bg-muted/35 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-foreground">
              {user.full_name}
            </span>
            <Badge
              variant="outline"
              className="border-primary/35 bg-primary/10 font-mono text-[10px] text-primary"
            >
              {user.role}
            </Badge>
          </div>
          <p className="mt-1 truncate text-[11px] text-muted-foreground">
            {user.email}
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border/80 bg-card/70 lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation drawer"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-border bg-card shadow-2xl">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close navigation menu"
              onClick={() => setMobileNavOpen(false)}
              className="absolute top-3.5 right-3"
            >
              <X className="size-4" />
            </Button>
            {renderSidebarContent(() => setMobileNavOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border/80 bg-background/85 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden"
            >
              <Menu className="size-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold sm:text-base">
                  CyberShield Portal
                </span>
                <Badge
                  variant="outline"
                  className="hidden border-success/40 bg-success/10 font-mono text-[10px] text-success sm:inline-flex"
                >
                  Authenticated
                </Badge>
              </div>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">
                {user.institution_id
                  ? `Institution-scoped session (${roleLabel})`
                  : "Platform-wide governance session (Super Admin)"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Notifications Bell */}
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Notifications"
                aria-expanded={notifOpen}
                onClick={handleToggleNotifBell}
                className="relative"
              >
                <Bell className="size-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 font-mono text-[10px] font-semibold text-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </Button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-3 shadow-2xl">
                  <div className="mb-2 flex items-center justify-between border-b border-border/70 pb-2">
                    <span className="text-xs font-semibold">
                      Recent Notifications
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      <CheckCheck className="size-3" />
                      Mark all read
                    </button>
                  </div>

                  {notifsLoading ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                      Loading notifications...
                    </div>
                  ) : recentNotifications.length === 0 ? (
                    <p className="py-5 text-center text-xs text-muted-foreground">
                      No notifications yet.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {recentNotifications.map((item) => {
                        const isUnread = !item.read_at;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => void handleNotificationClick(item)}
                            className={cn(
                              "rounded-lg border p-2.5 text-left transition-colors hover:border-primary/45",
                              isUnread
                                ? "border-primary/40 bg-primary/5"
                                : "border-border/60 bg-muted/20 opacity-85",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-medium text-foreground">
                                {item.title}
                              </span>
                              {isUnread && (
                                <span className="size-2 shrink-0 rounded-full bg-primary" />
                              )}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                              {item.body}
                            </p>
                            <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                              {formatPortalDateTime(item.created_at)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-2 border-t border-border/70 pt-2 text-center">
                    <Link
                      href="/app/alerts"
                      onClick={closeMenus}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      View all alerts
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* User Menu */}
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="User menu"
                aria-expanded={userMenuOpen}
                onClick={() => {
                  setNotifOpen(false);
                  setUserMenuOpen((prev) => !prev);
                }}
                className="h-9 gap-2 px-2.5"
              >
                <span className="flex size-6 items-center justify-center rounded-full bg-primary/15 font-mono text-xs font-semibold text-primary">
                  {user.full_name.charAt(0).toUpperCase()}
                </span>
                <span className="hidden max-w-28 truncate text-xs font-medium sm:inline">
                  {user.full_name}
                </span>
              </Button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-border bg-card p-3 shadow-2xl">
                  <div className="border-b border-border/70 pb-2.5">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {user.full_name}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {user.email}
                    </p>
                    <Badge
                      variant="outline"
                      className="mt-1.5 border-primary/35 bg-primary/10 font-mono text-[10px] text-primary"
                    >
                      {roleLabel}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-col gap-1">
                    <Link
                      href="/app/profile"
                      onClick={closeMenus}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60"
                    >
                      <UserCircle className="size-3.5 text-primary" />
                      Profile & Login History
                    </Link>
                    {(user.role === "admin" || user.role === "super_admin") && (
                      <Link
                        href="/app/users"
                        onClick={closeMenus}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60"
                      >
                        <Users className="size-3.5 text-primary" />
                        Users & Approvals
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        closeMenus();
                        void logout();
                      }}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-danger transition-colors hover:bg-danger/10"
                    >
                      <LogOut className="size-3.5" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
