import Link from "next/link";

import { BRAND_NAME, BRAND_TAGLINE } from "@/lib/brand";

export function LandingFooter() {
  return (
    <footer className="border-t border-border bg-surface py-12">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-6">
            <Link
              href="/"
              className="font-serif text-lg font-semibold tracking-tight text-ink transition-colors duration-150 hover:text-primary"
            >
              {BRAND_NAME}
            </Link>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              {BRAND_TAGLINE}. Built for colleges and universities to coordinate
              reporting, triage, and audit records.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:gap-12 md:col-span-6 md:justify-self-end">
            <div>
              <h2 className="text-xs font-semibold text-ink">Product</h2>
              <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <a
                    href="#how-it-works"
                    className="link-underline transition-colors duration-150 hover:text-primary-hover"
                  >
                    How it works
                  </a>
                </li>
                <li>
                  <a
                    href="#features"
                    className="link-underline transition-colors duration-150 hover:text-primary-hover"
                  >
                    Features
                  </a>
                </li>
                <li>
                  <a
                    href="#who-its-for"
                    className="link-underline transition-colors duration-150 hover:text-primary-hover"
                  >
                    Who it&apos;s for
                  </a>
                </li>
                <li>
                  <a
                    href="#faq"
                    className="link-underline transition-colors duration-150 hover:text-primary-hover"
                  >
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-xs font-semibold text-ink">Account</h2>
              <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <Link
                    href="/login"
                    className="link-underline transition-colors duration-150 hover:text-primary-hover"
                  >
                    Sign in
                  </Link>
                </li>
                <li>
                  <Link
                    href="/register"
                    className="link-underline transition-colors duration-150 hover:text-primary-hover"
                  >
                    Create account
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 border-t border-border pt-6 text-xs text-muted-foreground">
          Prototype. All data shown is synthetic.
        </div>
      </div>
    </footer>
  );
}
