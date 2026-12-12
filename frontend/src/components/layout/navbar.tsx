"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { cn } from "cn";

import { buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

export function SiteNavbar() {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const portalHref = user?.role === "super_admin" ? "/app/users" : "/app";

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/80 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-2 font-semibold tracking-tight text-foreground transition-opacity hover:opacity-90 sm:gap-2.5"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary shadow-sm sm:size-9">
            <ShieldCheck className="size-4 sm:size-5" aria-hidden="true" />
          </span>
          <span className="truncate text-sm sm:text-lg">CyberShield Campus</span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden items-center gap-6 text-sm text-muted-foreground md:flex"
        >
          <Link
            href="/#how-it-works"
            className="transition-colors hover:text-foreground"
          >
            How It Works
          </Link>
          <Link
            href="/#features"
            className="transition-colors hover:text-foreground"
          >
            Capabilities
          </Link>
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          {user ? (
            <>
              <Link
                href={portalHref}
                className={cn(
                  buttonVariants({ variant: "default", size: "default" }),
                  "px-2.5 font-semibold sm:px-3.5",
                )}
              >
                Open Portal
              </Link>
              <button
                type="button"
                onClick={() => void logout()}
                className={cn(
                  buttonVariants({ variant: "outline", size: "default" }),
                  "px-2.5 sm:px-3.5",
                )}
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({
                    variant: pathname === "/login" ? "secondary" : "outline",
                    size: "default",
                  }),
                  "px-2.5 sm:px-3.5",
                )}
              >
                Login
              </Link>
              <Link
                href="/register"
                className={cn(
                  buttonVariants({ variant: "default", size: "default" }),
                  "px-2.5 font-semibold sm:px-3.5",
                  pathname === "/register" && "ring-2 ring-ring/60",
                )}
              >
                Register
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
