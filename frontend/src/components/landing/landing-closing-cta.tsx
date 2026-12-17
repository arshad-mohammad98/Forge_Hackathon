"use client";

import Link from "next/link";

import { MotionReveal } from "@/components/motion/primitives";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

export function LandingClosingCta() {
  return (
    <section
      aria-labelledby="closing-cta-heading"
      className="bg-surface text-primary-foreground"
    >
      {/* Soft Curved Top Edge transitioning FAQ white into solid Primary Blue */}
      <div aria-hidden="true" className="-mb-px w-full leading-none">
        <svg
          viewBox="0 0 1440 52"
          preserveAspectRatio="none"
          className="block h-9 w-full sm:h-12"
        >
          <path
            d="M0,44 C420,0 1020,0 1440,44 L1440,52 L0,52 Z"
            className="fill-primary"
          />
        </svg>
      </div>

      <div className="bg-primary py-14 lg:py-20">
        <MotionReveal className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-4 sm:px-6 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <h2
              id="closing-cta-heading"
              className="font-serif text-2xl font-semibold tracking-tight text-primary-foreground sm:text-3xl"
            >
              Start with one report
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-primary-foreground/90 sm:text-base">
              Create an institutional account or sign in to submit and track
              campus security incidents.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/demo"
              className={cn(
                buttonVariants({ variant: "secondary" }),
                "border-surface bg-surface font-medium text-primary-hover hover:bg-sky-100 focus-visible:ring-primary-foreground focus-visible:ring-offset-primary",
              )}
            >
              Explore Live Demo
            </Link>
            <Link
              href="/register"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "border-primary-foreground/75 bg-transparent text-primary-foreground shadow-none hover:bg-primary-hover hover:text-primary-foreground focus-visible:ring-primary-foreground focus-visible:ring-offset-primary",
              )}
            >
              Create account
            </Link>
            <Link
              href="/login"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "border-primary-foreground/75 bg-transparent text-primary-foreground shadow-none hover:bg-primary-hover hover:text-primary-foreground focus-visible:ring-primary-foreground focus-visible:ring-offset-primary",
              )}
            >
              Sign in
            </Link>
          </div>
        </MotionReveal>
      </div>
    </section>
  );
}
