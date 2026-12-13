import Link from "next/link";

import { BRAND_NAME } from "@/lib/brand";

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <span className="font-serif text-sm font-semibold text-foreground">
            {BRAND_NAME}
          </span>
          <span>
            Prototype platform using synthetic demonstration data.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <Link
            href="/#how-it-works"
            className="transition-colors duration-150 hover:text-foreground"
          >
            How it works
          </Link>
          <Link
            href="/login"
            className="transition-colors duration-150 hover:text-foreground"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="transition-colors duration-150 hover:text-foreground"
          >
            Create account
          </Link>
        </div>
      </div>
    </footer>
  );
}
