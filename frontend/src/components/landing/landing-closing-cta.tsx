"use client";

import Link from "next/link";

import { MotionReveal } from "@/components/motion/primitives";
import { buttonVariants } from "@/components/ui/button";

export function LandingClosingCta() {
  return (
    <section
      aria-labelledby="closing-cta-heading"
      className="bg-wash-cta border-t border-border py-14 lg:py-20"
    >
      <MotionReveal className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-4 sm:px-6 lg:flex-row lg:items-center">
        <div className="max-w-xl">
          <h2
            id="closing-cta-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            Start with one report
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Create an institutional account or sign in to submit and track
            campus security incidents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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
      </MotionReveal>
    </section>
  );
}
