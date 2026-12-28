"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "cn";

import { useSafeReducedMotion } from "@/components/motion/primitives";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { BRAND_NAME } from "@/lib/brand";
import { FAST_TRANSITION, MOTION_EASE } from "@/lib/motion";

const NAV_ANCHORS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
  { label: "Who it's for", href: "#who-its-for" },
  { label: "FAQ", href: "#faq" },
] as const;

export function LandingNavbar() {
  const { user, logout, logoutStatus } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const prefersReduced = useSafeReducedMotion();

  const portalHref = user?.role === "super_admin" ? "/app/users" : "/app";

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full border-b border-border bg-surface transition-shadow duration-150",
        scrolled ? "shadow-sm" : "shadow-none",
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="rounded-sm font-serif text-xl font-semibold tracking-tight text-foreground transition-colors duration-150 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {BRAND_NAME}
          </Link>

          <nav
            aria-label="Primary sections"
            className="hidden items-center gap-6 md:flex"
          >
            {NAV_ANCHORS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="link-underline rounded-sm text-sm text-muted-foreground transition-colors duration-150 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>

        <div className="hidden items-center gap-2 md:flex">
          {user ? (
            <>
              <button
                type="button"
                disabled={logoutStatus === "signing_out"}
                onClick={() => void logout()}
                className={buttonVariants({ variant: "ghost" })}
              >
                {logoutStatus === "signing_out" ? "Signing out..." : "Sign out"}
              </button>
              <Link
                href={portalHref}
                className={buttonVariants({ variant: "default" })}
              >
                Open portal
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/demo"
                className={buttonVariants({ variant: "default" })}
              >
                Explore Live Demo
              </Link>
              <Link
                href="/login"
                className={buttonVariants({ variant: "ghost" })}
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className={buttonVariants({ variant: "outline" })}
              >
                Create account
              </Link>
            </>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Open navigation menu"
          aria-expanded={drawerOpen}
          aria-controls="landing-mobile-drawer"
          onClick={() => setDrawerOpen(true)}
          className="md:hidden"
        >
          <Menu className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>

      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex justify-end md:hidden">
            <motion.button
              type="button"
              aria-label="Close navigation backdrop"
              initial={prefersReduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0 }}
              transition={FAST_TRANSITION}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 bg-foreground/25"
            />
            <motion.aside
              id="landing-mobile-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Site navigation"
              initial={prefersReduced ? false : { x: 24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={prefersReduced ? undefined : { x: 24, opacity: 0 }}
              transition={{ duration: 0.2, ease: MOTION_EASE }}
              className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-l border-border bg-surface shadow-lg"
            >
              <div className="flex h-16 items-center justify-between border-b border-border px-5">
                <span className="font-serif text-lg font-semibold text-foreground">
                  {BRAND_NAME}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Close navigation menu"
                  onClick={() => setDrawerOpen(false)}
                >
                  <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </Button>
              </div>

              <nav
                aria-label="Mobile sections"
                className="flex flex-1 flex-col gap-1 p-4"
              >
                {NAV_ANCHORS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    className="flex h-10 items-center rounded-md px-3 text-sm font-medium text-foreground transition-colors duration-150 hover:bg-sky-100 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.label}
                  </a>
                ))}
              </nav>

              <div className="flex flex-col gap-2 border-t border-border p-4">
                {user ? (
                  <>
                    <Link
                      href={portalHref}
                      onClick={() => setDrawerOpen(false)}
                      className={buttonVariants({ variant: "default" })}
                    >
                      Open portal
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={logoutStatus === "signing_out"}
                      onClick={() => {
                        setDrawerOpen(false);
                        void logout();
                      }}
                    >
                      {logoutStatus === "signing_out" ? "Signing out..." : "Sign out"}
                    </Button>
                  </>
                ) : (
                  <>
                    <Link
                      href="/demo"
                      onClick={() => setDrawerOpen(false)}
                      className={buttonVariants({ variant: "default" })}
                    >
                      Explore Live Demo
                    </Link>
                    <Link
                      href="/login"
                      onClick={() => setDrawerOpen(false)}
                      className={buttonVariants({ variant: "outline" })}
                    >
                      Sign in
                    </Link>
                    <Link
                      href="/register"
                      onClick={() => setDrawerOpen(false)}
                      className={buttonVariants({ variant: "outline" })}
                    >
                      Create account
                    </Link>
                  </>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </header>
  );
}
