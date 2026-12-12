"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  Bell,
  Bot,
  CheckCheck,
  ChevronDown,
  ClipboardList,
  DatabaseZap,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Radar,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  User,
  X,
} from "lucide-react";
import { cn } from "cn";

import { usePrototypeApp } from "@/components/app/prototype-role-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PROTOTYPE_PERSONAS, type PrototypeRole } from "@/lib/mock-data";

interface NavItem {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
}

const REPORTER_NAV_ITEMS: readonly NavItem[] = [
  { label: "Dashboard", href: "/app", icon: LayoutDashboard },
  { label: "Report Incident", href: "/app/report", icon: ShieldAlert },
  { label: "Scan Link/Message", href: "/app/scan", icon: ScanSearch },
  { label: "My Reports", href: "/app/reports", icon: FileText },
  { label: "Alerts", href: "/app/alerts", icon: Bell },
  { label: "Awareness", href: "/app/awareness", icon: GraduationCap },
];

const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { label: "Dashboard", href: "/app", icon: LayoutDashboard },
  { label: "Incidents", href: "/app/incidents", icon: ShieldAlert },
  { label: "Threat Graph", href: "/app/threat-graph", icon: Network },
  { label: "AI Analyst", href: "/app/ai-analyst", icon: Bot },
  { label: "Approvals", href: "/app/approvals", icon: CheckCheck },
  { label: "Simulator", href: "/app/simulator", icon: Radar },
  { label: "Leak Scanner", href: "/app/leak-scanner", icon: DatabaseZap },
  { label: "Network", href: "/app/network", icon: Activity },
  { label: "Predictions", href: "/app/predictions", icon: TrendingUp },
  { label: "Audit Logs", href: "/app/audit-logs", icon: ClipboardList },
];

const ROLE_OPTIONS: { value: PrototypeRole; label: string }[] = [
  { value: "student", label: "Student" },
  { value: "faculty", label: "Faculty" },
  { value: "admin", label: "Admin" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { role, setRole, notifications, markAllNotificationsRead } =
    usePrototypeApp();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const navItems =
    role === "admin" ? ADMIN_NAV_ITEMS : REPORTER_NAV_ITEMS;
  const persona = PROTOTYPE_PERSONAS[role];
  const unreadCount = notifications.filter((n) => n.unread).length;

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      const target = event.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotificationsOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  function isActivePath(href: string): boolean {
    if (href === "/app") return pathname === "/app";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function renderSidebarContent(onNavigate?: () => void) {
    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
        <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4">
          <Link
            href="/"
            onClick={onNavigate}
            className="flex items-center gap-2.5 font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-8 items-center justify-center rounded-lg border border-primary/35 bg-primary/10 text-primary">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </span>
            <span className="text-sm">CyberShield Campus</span>
          </Link>
          {onNavigate && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close navigation"
              onClick={onNavigate}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>

        <div className="px-4 pt-4 pb-2">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            {role === "admin" ? "SOC Administration" : "Campus Reporter Portal"}
          </p>
        </div>

        <nav
          aria-label="Portal navigation"
          className="flex-1 space-y-1 overflow-y-auto px-3 py-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-sidebar-border p-3">
          <div className="rounded-lg border border-border/80 bg-card/60 p-2.5 text-xs">
            <p className="font-medium text-foreground">{persona.institution}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Prototype mock workspace
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop persistent sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border lg:flex lg:flex-col">
        <div className="sticky top-0 h-screen w-64">
          {renderSidebarContent()}
        </div>
      </aside>

      {/* Mobile collapsible sidebar drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[82vw] border-r border-sidebar-border shadow-2xl">
            {renderSidebarContent(() => setMobileNavOpen(false))}
          </div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border/80 bg-background/85 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className="lg:hidden"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu className="size-4" />
            </Button>
            <Badge
              variant="outline"
              className="hidden border-primary/35 bg-primary/10 font-mono text-[11px] text-primary sm:inline-flex"
            >
              {persona.institution}
            </Badge>
            <span className="truncate text-xs text-muted-foreground sm:hidden">
              {persona.badge} View
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* PROTOTYPE ONLY: Client-side mock role switcher.
                Replace with real backend-verified roles (JWT + RBAC) in P1. */}
            <div className="flex items-center gap-2">
              <span className="hidden font-mono text-[11px] text-muted-foreground md:inline">
                Prototype role
              </span>
              <Select
                items={ROLE_OPTIONS}
                value={role}
                onValueChange={(nextRole) => {
                  if (nextRole) setRole(nextRole as PrototypeRole);
                }}
              >
                <SelectTrigger
                  aria-label="Prototype role"
                  className="h-8 w-[124px] border-primary/35 bg-card text-xs font-medium sm:w-[136px]"
                >
                  <SelectValue placeholder="Prototype role" />
                </SelectTrigger>
                <SelectContent align="end">
                  {ROLE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Notifications Bell */}
            <div ref={notifRef} className="relative">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Toggle notifications"
                aria-expanded={notificationsOpen}
                onClick={() => {
                  setNotificationsOpen((open) => !open);
                  setUserMenuOpen(false);
                }}
                className="relative"
              >
                <Bell className="size-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-danger text-[10px] font-semibold text-danger-foreground">
                    {unreadCount}
                  </span>
                )}
              </Button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover p-3 shadow-2xl">
                  <div className="mb-2.5 flex items-center justify-between border-b border-border/70 pb-2">
                    <span className="text-xs font-semibold text-foreground">
                      Notifications ({notifications.length})
                    </span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-[11px] font-medium text-primary hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="flex flex-col gap-2">
                    {notifications.map((notif) => (
                      <div
                        key={notif.id}
                        className={cn(
                          "rounded-lg border p-2.5 text-xs transition-colors",
                          notif.unread
                            ? "border-primary/30 bg-primary/5"
                            : "border-border/70 bg-card/40 opacity-80",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium text-foreground">
                            {notif.title}
                          </p>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {notif.timeAgo}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {notif.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* User Menu */}
            <div ref={userMenuRef} className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={userMenuOpen}
                onClick={() => {
                  setUserMenuOpen((open) => !open);
                  setNotificationsOpen(false);
                }}
                className="gap-1.5 px-2.5"
              >
                <span className="flex size-5 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <User className="size-3" aria-hidden="true" />
                </span>
                <span className="hidden max-w-[110px] truncate text-xs sm:inline">
                  {persona.name}
                </span>
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </Button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-border bg-popover p-2 shadow-2xl">
                  <div className="border-b border-border/70 px-2.5 py-2">
                    <p className="text-sm font-medium text-foreground">
                      {persona.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {persona.email}
                    </p>
                    <Badge
                      variant="outline"
                      className="mt-1.5 border-primary/35 bg-primary/10 font-mono text-[10px] text-primary"
                    >
                      {persona.badge} (Prototype)
                    </Badge>
                  </div>
                  <div className="mt-1.5 flex flex-col gap-1 text-xs">
                    <Link
                      href="/"
                      onClick={() => setUserMenuOpen(false)}
                      className="rounded-lg px-2.5 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      Public Landing Page
                    </Link>
                    <Link
                      href="/login"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <LogOut className="size-3.5" aria-hidden="true" />
                      Sign Out (Prototype Login)
                    </Link>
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
