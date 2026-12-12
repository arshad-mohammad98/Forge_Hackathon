import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/80 bg-card/40">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-2 text-foreground/90">
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <span className="font-medium">CyberShield Campus</span>
          <span className="text-muted-foreground">
            — AI-Powered Cybersecurity for Educational Institutions
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground/90">
            Report · Analyze · Connect · Respond · Audit
          </span>
          <div className="flex items-center gap-4">
            <Link href="/login" className="transition-colors hover:text-foreground">
              Login
            </Link>
            <Link
              href="/register"
              className="transition-colors hover:text-foreground"
            >
              Register
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
