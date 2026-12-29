"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Bot,
  CheckSquare,
  Crosshair,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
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

import {
  MotionPageContent,
  useSafeReducedMotion,
} from "@/components/motion/primitives";
import { DemoGuidedTour } from "@/components/app/demo-guided-tour";
import { DemoToolbar } from "@/components/app/demo-toolbar";
import { formatPortalDateTime } from "@/components/app/portal-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { dropdownScaleVariants, FAST_TRANSITION, MOTION_EASE } from "@/lib/motion";
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/lib/api/notifications";
import { useAuth, type UserRole } from "@/lib/auth";
import { BRAND_NAME } from "@/lib/brand";
import { usePrivacyConsent } from "@/lib/privacy-consent";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

interface NavGroup {
  title?: string;
  items: readonly NavItem[];
}

const STUDENT_NAV: readonly NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/app", icon: LayoutDashboard },
      { label: "Report incident", href: "/app/report", icon: AlertTriangle },
      { label: "Scan link or message", href: "/app/scan", icon: ScanSearch },
      { label: "My reports", href: "/app/reports", icon: FileText },
      { label: "Alerts", href: "/app/alerts", icon: BellRing },
      { label: "Awareness", href: "/app/awareness", icon: BookOpen },
      { label: "Profile", href: "/app/profile", icon: UserCircle },
    ],
  },
];

const FACULTY_NAV: readonly NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/app", icon: LayoutDashboard },
      { label: "Department insights", href: "/app/predictions", icon: TrendingUp },
      { label: "Report incident", href: "/app/report", icon: AlertTriangle },
      { label: "Scan link or message", href: "/app/scan", icon: ScanSearch },
      { label: "My reports", href: "/app/reports", icon: FileText },
      { label: "Alerts", href: "/app/alerts", icon: BellRing },
      { label: "Awareness", href: "/app/awareness", icon: BookOpen },
      { label: "Profile", href: "/app/profile", icon: UserCircle },
    ],
  },
];

const ADMIN_NAV: readonly NavGroup[] = [
  {
    title: "Overview",
    items: [
      { label: "Security dashboard", href: "/app", icon: LayoutDashboard },
      { label: "Analytics", href: "/app/analytics", icon: BarChart3 },
      { label: "Reports", href: "/app/analytics/reports", icon: FileSpreadsheet },
    ],
  },
  {
    title: "Detection and response",
    items: [
      { label: "Incidents", href: "/app/incidents", icon: ShieldAlert },
      { label: "Threat graph", href: "/app/threat-graph", icon: Network },
      { label: "AI analyst", href: "/app/ai-analyst", icon: Bot },
      { label: "Approvals", href: "/app/approvals", icon: CheckSquare },
    ],
  },
  {
    title: "Intelligence and simulation",
    items: [
      { label: "Security monitoring", href: "/app/security-monitoring", icon: Activity },
      { label: "Digital twin", href: "/app/digital-twin", icon: Crosshair },
      { label: "Predictions", href: "/app/predictions", icon: TrendingUp },
      { label: "Security signals", href: "/app/security", icon: ShieldCheck },
    ],
  },
  {
    title: "Education",
    items: [
      { label: "Awareness", href: "/app/awareness", icon: BookOpen },
    ],
  },
  {
    title: "Administration",
    items: [
      { label: "Users", href: "/app/users", icon: Users },
      { label: "Audit logs", href: "/app/audit-logs", icon: ScrollText },
      { label: "Alerts", href: "/app/alerts", icon: BellRing },
      { label: "Profile", href: "/app/profile", icon: UserCircle },
    ],
  },
];

const SUPER_ADMIN_NAV: readonly NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/app", icon: LayoutDashboard },
      { label: "Users & institutions", href: "/app/users", icon: Users },
      { label: "Alerts", href: "/app/alerts", icon: BellRing },
      { label: "Audit logs", href: "/app/audit-logs", icon: ScrollText },
      { label: "Profile", href: "/app/profile", icon: UserCircle },
    ],
  },
];

const DEMO_STUDENT_NAV: readonly NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/app", icon: LayoutDashboard },
      { label: "Scan link or message", href: "/app/scan", icon: ScanSearch },
      { label: "Report incident", href: "/app/report", icon: AlertTriangle },
      { label: "My reports", href: "/app/reports", icon: FileText },
      { label: "Awareness", href: "/app/awareness", icon: BookOpen },
      { label: "Alerts", href: "/app/alerts", icon: BellRing },
      { label: "Profile", href: "/app/profile", icon: UserCircle },
    ],
  },
];

const DEMO_FACULTY_NAV: readonly NavGroup[] = [
  {
    items: [
      { label: "Department overview", href: "/app", icon: LayoutDashboard },
      { label: "Department insights", href: "/app/predictions", icon: TrendingUp },
      { label: "Scan link or message", href: "/app/scan", icon: ScanSearch },
      { label: "Report incident", href: "/app/report", icon: AlertTriangle },
      { label: "My reports", href: "/app/reports", icon: FileText },
      { label: "Awareness", href: "/app/awareness", icon: BookOpen },
      { label: "Alerts", href: "/app/alerts", icon: BellRing },
      { label: "Profile", href: "/app/profile", icon: UserCircle },
    ],
  },
];

const DEMO_ADMIN_NAV: readonly NavGroup[] = [
  {
    title: "Overview",
    items: [
      { label: "Security dashboard", href: "/app", icon: LayoutDashboard },
      { label: "Analytics", href: "/app/analytics", icon: BarChart3 },
      { label: "Reports", href: "/app/analytics/reports", icon: FileSpreadsheet },
    ],
  },
  {
    title: "Detection and response",
    items: [
      { label: "Incidents", href: "/app/incidents", icon: ShieldAlert },
      { label: "Threat graph", href: "/app/threat-graph", icon: Network },
      { label: "AI analyst", href: "/app/ai-analyst", icon: Bot },
      { label: "Approvals", href: "/app/approvals", icon: CheckSquare },
    ],
  },
  {
    title: "Intelligence and simulation",
    items: [
      { label: "Security monitoring", href: "/app/security-monitoring", icon: Activity },
      { label: "Digital twin", href: "/app/digital-twin", icon: Crosshair },
      { label: "Predictions", href: "/app/predictions", icon: TrendingUp },
      { label: "Security signals", href: "/app/security", icon: ShieldCheck },
    ],
  },
  {
    title: "Education",
    items: [
      { label: "Awareness", href: "/app/awareness", icon: BookOpen },
    ],
  },
  {
    title: "Administration",
    items: [
      { label: "Audit logs", href: "/app/audit-logs", icon: ScrollText },
      { label: "Alerts", href: "/app/alerts", icon: BellRing },
      { label: "Profile", href: "/app/profile", icon: UserCircle },
    ],
  },
];

const ROLE_LABELS: Record<UserRole, string> = {
  student: "Student",
  faculty: "Faculty",
  admin: "Institution admin",
  super_admin: "Super admin",
};

// Sidebar links reflect the authenticated user.role for navigation UX only;
// the backend remains the source of truth for authorization on every endpoint.
function getNavGroupsForRole(role: UserRole, isDemo = false): readonly NavGroup[] {
  if (isDemo) {
    if (role === "admin") {
      return DEMO_ADMIN_NAV;
    }
    if (role === "faculty") {
      return DEMO_FACULTY_NAV;
    }
    return DEMO_STUDENT_NAV;
  }
  if (role === "super_admin") {
    return SUPER_ADMIN_NAV;
  }
  if (role === "admin") {
    return ADMIN_NAV;
  }
  if (role === "faculty") {
    return FACULTY_NAV;
  }
  return STUDENT_NAV;
}

function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/app" || href === "/app/analytics") {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, demoSessionEpoch, logout, logoutStatus } = useAuth();
  const { openPreferences } = usePrivacyConsent();
  const prefersReduced = useSafeReducedMotion();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const [unreadCount, setUnreadCount] = useState(0);
  const [bellShakeKey, setBellShakeKey] = useState(0);
  const prevUnreadRef = useRef<number | null>(null);
  const [recentNotifications, setRecentNotifications] = useState<
    NotificationItem[]
  >([]);
  const [notifsLoading, setNotifsLoading] = useState(false);

  const applyUnreadCount = useCallback((nextCount: number) => {
    setUnreadCount(nextCount);
    if (
      prevUnreadRef.current !== null &&
      nextCount > prevUnreadRef.current
    ) {
      setBellShakeKey((k) => k + 1);
    }
    prevUnreadRef.current = nextCount;
  }, []);

  const refreshUnreadCount = useCallback(async () => {
    if (!user || logoutStatus !== "idle") return;
    try {
      const count = await getUnreadNotificationCount();
      applyUnreadCount(count);
    } catch {
      // Ignore transient poll errors; auth failures are handled by apiFetch.
    }
  }, [user, logoutStatus, applyUnreadCount]);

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
    if (!user || logoutStatus !== "idle") return;

    let active = true;
    prevUnreadRef.current = null;

    const syncInitial = async () => {
      try {
        const count = await getUnreadNotificationCount();
        if (active) {
          setRecentNotifications([]);
          setNotifOpen(false);
          setUserMenuOpen(false);
          setMobileNavOpen(false);
          applyUnreadCount(count);
        }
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
  }, [user, logoutStatus, demoSessionEpoch, refreshUnreadCount, applyUnreadCount]);

  if (!user) {
    return null;
  }

  const navGroups = getNavGroupsForRole(user.role, Boolean(user.is_demo));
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

  const renderSidebarContent = (
    onNavigate?: () => void,
    enableLayoutId = true,
  ) => (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-14 items-center border-b border-border px-5 lg:h-16">
        <Link
          href="/"
          onClick={onNavigate}
          className="font-serif text-lg font-semibold tracking-tight text-foreground transition-colors duration-150 hover:text-primary"
        >
          {BRAND_NAME}
        </Link>
      </div>

      <nav
        aria-label="Portal navigation"
        className="flex-1 overflow-y-auto px-3 py-3"
      >
        <p className="mb-1.5 px-2.5 text-xs font-medium text-muted-foreground">
          {roleLabel}
        </p>
        <div className="space-y-2.5">
          {navGroups.map((group, groupIdx) => (
            <div key={group.title ?? `group-${groupIdx}`}>
              {group.title && (
                <p className="px-2.5 pb-1 text-[11px] font-semibold text-muted-foreground">
                  {group.title}
                </p>
              )}
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(pathname, item.href);
                  return (
                    <li key={item.href} className="relative">
                      <Link
                        href={item.href}
                        onClick={() => {
                          closeMenus();
                          onNavigate?.();
                        }}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-8.5",
                          active
                            ? "font-medium text-primary-dark"
                            : "text-muted-foreground hover:bg-primary-tint/55 hover:text-foreground",
                        )}
                      >
                        {active &&
                          (enableLayoutId && !prefersReduced ? (
                            <motion.span
                              layoutId="portal-sidebar-active"
                              transition={{ duration: 0.2, ease: MOTION_EASE }}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-md bg-primary-tint"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="absolute inset-0 rounded-md bg-primary-tint"
                            />
                          ))}
                        <Icon
                          className={cn(
                            "relative z-10 size-4 shrink-0 transition-colors duration-150",
                            active ? "text-primary" : "text-muted-foreground",
                          )}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="relative z-10 truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      <div className="space-y-2 border-t border-border px-4 py-3 text-xs">
        <div>
          <p className="truncate font-medium text-foreground">{user.full_name}</p>
          <p className="mt-0.5 truncate text-muted-foreground">{user.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <Link
            href="/privacy"
            onClick={() => {
              closeMenus();
              onNavigate?.();
            }}
            className="hover:text-primary hover:underline"
          >
            Privacy notice
          </Link>
          <Link
            href="/grievance"
            onClick={() => {
              closeMenus();
              onNavigate?.();
            }}
            className="hover:text-primary hover:underline"
          >
            Grievance desk
          </Link>
          <button
            type="button"
            onClick={() => {
              closeMenus();
              onNavigate?.();
              openPreferences();
            }}
            className="hover:text-primary hover:underline"
          >
            Privacy choices
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-sm text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-border bg-surface lg:block">
        <div className="sticky top-0 h-screen">
          {renderSidebarContent(undefined, true)}
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.button
              type="button"
              aria-label="Close navigation drawer"
              initial={prefersReduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0 }}
              transition={FAST_TRANSITION}
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 bg-foreground/25"
            />
            <motion.aside
              id="portal-mobile-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Portal navigation"
              initial={prefersReduced ? false : { x: -24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={prefersReduced ? undefined : { x: -24, opacity: 0 }}
              transition={{ duration: 0.2, ease: MOTION_EASE }}
              className="relative z-10 flex h-full w-60 max-w-[85vw] flex-col border-r border-border bg-surface shadow-lg"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Close navigation menu"
                onClick={() => setMobileNavOpen(false)}
                className="absolute top-3.5 right-3 z-20"
              >
                <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
              </Button>
              {renderSidebarContent(() => setMobileNavOpen(false), false)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-3 shadow-sm sm:px-6 lg:h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              aria-controls="portal-mobile-drawer"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden"
            >
              <Menu className="size-4" strokeWidth={1.5} aria-hidden="true" />
            </Button>
            <span className="truncate text-sm text-muted-foreground">
              {user.institution_id
                ? `Institutional portal · ${roleLabel}`
                : `Platform administration · ${roleLabel}`}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Notifications Bell */}
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={
                  unreadCount > 0
                    ? `Notifications (${unreadCount} unread)`
                    : "Notifications"
                }
                aria-expanded={notifOpen}
                aria-haspopup="menu"
                aria-controls="portal-notifications-popover"
                onClick={handleToggleNotifBell}
                className="relative"
              >
                <motion.span
                  key={bellShakeKey}
                  animate={
                    bellShakeKey > 0 && !prefersReduced
                      ? { rotate: [0, -12, 12, -8, 8, 0] }
                      : { rotate: 0 }
                  }
                  transition={{ duration: 0.45, ease: MOTION_EASE }}
                  className="inline-flex"
                >
                  <Bell className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </motion.span>
                {unreadCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1.5 -right-1.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-medium text-danger-foreground"
                  >
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </Button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    id="portal-notifications-popover"
                    role="region"
                    aria-label="Recent notifications"
                    variants={prefersReduced ? undefined : dropdownScaleVariants}
                    initial={prefersReduced ? false : "hidden"}
                    animate="visible"
                    exit={prefersReduced ? undefined : "exit"}
                    className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] origin-top-right rounded-lg border border-border bg-popover p-3 shadow-lg"
                  >
                    <div className="mb-2 flex items-center justify-between border-b border-border pb-2">
                      <span className="text-xs font-semibold text-foreground">
                        Recent notifications
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleMarkAllRead()}
                        className="rounded-sm text-xs font-medium text-primary transition-colors duration-150 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Mark all read
                      </button>
                    </div>

                    {notifsLoading ? (
                      <div className="flex flex-col gap-2 py-2">
                        <div className="skeleton-shimmer h-12 rounded-md" />
                        <div className="skeleton-shimmer h-12 rounded-md" />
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
                                "rounded-md border p-2.5 text-left transition-colors duration-150 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                isUnread
                                  ? "border-primary/40 bg-primary-tint/50"
                                  : "border-border bg-surface",
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-medium text-foreground">
                                  {item.title}
                                </span>
                                {isUnread && <Badge variant="default">Unread</Badge>}
                              </div>
                              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                {item.body}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {formatPortalDateTime(item.created_at)}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="mt-2 border-t border-border pt-2 text-center">
                      <Link
                        href="/app/alerts"
                        onClick={closeMenus}
                        className="rounded-sm text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        View all alerts
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* User Menu */}
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                aria-label="User menu"
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                aria-controls="portal-user-menu"
                onClick={() => {
                  setNotifOpen(false);
                  setUserMenuOpen((prev) => !prev);
                }}
                className="gap-2 px-3"
              >
                <span className="hidden max-w-36 truncate sm:inline">
                  {user.full_name}
                </span>
                <span className="sm:hidden">Account</span>
              </Button>

              <AnimatePresence>
                {userMenuOpen && (
                  <motion.div
                    id="portal-user-menu"
                    role="menu"
                    aria-label="Account actions"
                    variants={prefersReduced ? undefined : dropdownScaleVariants}
                    initial={prefersReduced ? false : "hidden"}
                    animate="visible"
                    exit={prefersReduced ? undefined : "exit"}
                    className="absolute right-0 mt-2 w-60 origin-top-right rounded-lg border border-border bg-popover p-3 shadow-lg"
                  >
                    <div className="border-b border-border pb-2.5">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {user.full_name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {user.email}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Role: {roleLabel}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-col gap-1">
                      <Link
                        href="/app/profile"
                        role="menuitem"
                        onClick={closeMenus}
                        className="flex h-8 items-center gap-2 rounded-md px-2 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <UserCircle
                          className="size-4 text-muted-foreground"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        Profile and login history
                      </Link>
                      {(user.role === "admin" || user.role === "super_admin") &&
                        !user.is_demo && (
                        <Link
                          href="/app/users"
                          role="menuitem"
                          onClick={closeMenus}
                          className="flex h-8 items-center gap-2 rounded-md px-2 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Users
                            className="size-4 text-muted-foreground"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          Users and approvals
                        </Link>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        disabled={logoutStatus === "signing_out"}
                        onClick={() => {
                          closeMenus();
                          void logout();
                        }}
                        className="flex h-8 items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-danger transition-colors duration-150 hover:bg-danger-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <LogOut className="size-4" strokeWidth={1.5} aria-hidden="true" />
                        {logoutStatus === "signing_out"
                          ? user.is_demo
                            ? "Closing demo..."
                            : "Signing out..."
                          : user.is_demo
                            ? "Exit demo"
                            : "Sign out"}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {user.is_demo && !user.is_evaluation && <DemoToolbar />}

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-[1200px]">
            <MotionPageContent
              routeKey={`${pathname}:${user.id}:${user.role}:${demoSessionEpoch}`}
            >
              <div key={`${user.id}:${user.role}:${demoSessionEpoch}`}>
                {children}
              </div>
            </MotionPageContent>
          </div>
        </main>

        <DemoGuidedTour />
      </div>
    </div>
  );
}
