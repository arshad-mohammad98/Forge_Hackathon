import Link from "next/link";
import { cn } from "cn";

import { BackendHealthPill } from "@/components/backend-health-pill";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";

const SAMPLE_STEPS = [
  "New",
  "Under review",
  "Investigating",
  "Resolved",
  "Closed",
] as const;

export function LandingHero() {
  const currentStepIndex = 2; // "Investigating"

  return (
    <section
      aria-labelledby="landing-hero-heading"
      className="bg-background py-14 lg:py-24"
    >
      <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 sm:px-6 lg:grid-cols-12">
        <div className="flex flex-col items-start gap-5 lg:col-span-6">
          <Badge variant="secondary">Built for colleges and universities</Badge>

          <h1
            id="landing-hero-heading"
            className="font-serif text-4xl font-semibold tracking-tight text-foreground sm:text-[46px] sm:leading-[1.12]"
          >
            Report suspicious activity. Get it handled.
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
            Students and faculty can report phishing emails, unusual logins, and
            questionable links in one shared portal. Campus security teams
            review connected cases, approve next steps, and keep a clear record
            from intake to resolution.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/register"
              className={buttonVariants({ variant: "default" })}
            >
              Create account
            </Link>
            <Link
              href="/login"
              className={buttonVariants({ variant: "outline" })}
            >
              Sign in
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <p className="text-xs text-muted-foreground">
              Every action is recorded. Important actions need administrator
              approval.
            </p>
            <BackendHealthPill />
          </div>
        </div>

        {/* Layered Static Product Preview */}
        <div
          aria-label="Sample incident report and notification preview"
          className="lg:col-span-6"
        >
          <div className="relative">
            <div className="rounded-lg border border-border bg-surface p-5 shadow-(--shadow-popover) sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium text-primary">
                    INC-2026-0042
                  </span>
                  <Badge variant="secondary">Phishing</Badge>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  Sample data
                </span>
              </div>

              {/* Horizontal Status Stepper ("Investigating" active) */}
              <div className="py-4">
                <p className="mb-2.5 text-xs font-medium text-muted-foreground">
                  Status progression
                </p>
                <ol className="flex flex-wrap items-center gap-y-2 sm:flex-nowrap">
                  {SAMPLE_STEPS.map((label, idx) => {
                    const isDone = idx < currentStepIndex;
                    const isCurrent = idx === currentStepIndex;
                    return (
                      <li
                        key={label}
                        className={cn(
                          "flex items-center",
                          idx < SAMPLE_STEPS.length - 1
                            ? "mr-3 sm:mr-0 sm:flex-1"
                            : "",
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "size-3 shrink-0 rounded-full border",
                              isDone
                                ? "border-primary bg-primary"
                                : isCurrent
                                  ? "border-2 border-primary bg-surface ring-2 ring-primary/25"
                                  : "border-border bg-surface",
                            )}
                          />
                          <span
                            className={cn(
                              "whitespace-nowrap text-[11px]",
                              isCurrent
                                ? "font-semibold text-primary"
                                : isDone
                                  ? "font-medium text-foreground"
                                  : "text-muted-foreground",
                            )}
                          >
                            {label}
                          </span>
                        </div>
                        {idx < SAMPLE_STEPS.length - 1 && (
                          <div
                            aria-hidden="true"
                            className="mx-2 hidden h-px flex-1 bg-border sm:block"
                          />
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>

              <p className="rounded-md border border-border bg-background p-3.5 text-sm leading-relaxed text-foreground">
                Message asks students to confirm financial aid details on{" "}
                <span className="font-mono text-xs">
                  aid-portal.example.test
                </span>{" "}
                before end of day.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                <span>Assigned to: Campus security analyst</span>
                <span>Department: Financial Aid</span>
              </div>
            </div>

            {/* Overlapping Notification Card */}
            <div className="relative z-10 mt-3 rounded-lg border border-border bg-surface p-4 shadow-(--shadow-popover) sm:-mt-5 sm:ml-auto sm:w-[340px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Notification
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Sample data · 14m ago
                </span>
              </div>
              <p className="mt-1.5 text-sm text-foreground">
                Your report INC-2026-0042 is now under review.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
