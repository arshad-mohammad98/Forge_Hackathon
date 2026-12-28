"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";

import { buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { BRAND_NAME } from "@/lib/brand";

export function SiteNavbar() {
  const pathname = usePathname();
  const { user, logout, logoutStatus } = useAuth();
  const portalHref = user?.role === "super_admin" ? "/app/users" : "/app";

  return (
    <header className="w-full border-b border-border bg-surface shadow-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-4 sm:gap-8">
          <Link
            href="/"
            className="truncate font-serif text-lg font-semibold tracking-tight text-foreground transition-colors duration-150 hover:text-primary sm:text-xl"
          >
            {BRAND_NAME}
          </Link>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-6 text-sm text-muted-foreground md:flex"
          >
            <Link
              href="/#how-it-works"
              className="link-underline transition-colors duration-150 hover:text-primary-dark"
            >
              How it works
            </Link>
            <Link
              href="/#features"
              className="link-underline transition-colors duration-150 hover:text-primary-dark"
            >
              Features
            </Link>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          {user ? (
            <>
              <Link
                href={portalHref}
                className={cn(buttonVariants({ variant: "default" }), "px-3 sm:px-4")}
              >
                Open portal
              </Link>
              <button
                type="button"
                disabled={logoutStatus === "signing_out"}
                onClick={() => void logout()}
                className={cn(buttonVariants({ variant: "outline" }), "px-2.5 sm:px-4")}
              >
                {logoutStatus === "signing_out" ? "Signing out..." : "Sign out"}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "px-2.5 sm:px-4",
                  pathname === "/login" && "bg-neutral-subtle text-foreground",
                )}
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className={cn(
                  buttonVariants({ variant: "default" }),
                  "px-3 sm:px-4",
                  pathname === "/register" && "ring-2 ring-ring ring-offset-1",
                )}
              >
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
