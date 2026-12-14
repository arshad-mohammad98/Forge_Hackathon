import type { Transition, Variants } from "motion/react";

/** Shared timing scale (seconds unless noted). */
export const MOTION_DURATIONS = {
  fast: 0.15,
  base: 0.25,
  slow: 0.5,
  page: 0.2,
  stepper: 0.3,
  countUp: 1.2,
  chartMs: 800,
} as const;

/** Shared easing curve matching architectural transitions across CSS and Motion. */
export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;

export const VIEWPORT_ONCE = { once: true, amount: 0.15 } as const;

export const BASE_TRANSITION: Transition = {
  duration: MOTION_DURATIONS.base,
  ease: MOTION_EASE,
};

export const FAST_TRANSITION: Transition = {
  duration: MOTION_DURATIONS.fast,
  ease: MOTION_EASE,
};

export const SLOW_TRANSITION: Transition = {
  duration: MOTION_DURATIONS.slow,
  ease: MOTION_EASE,
};

export const fadeUpVariants: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: BASE_TRANSITION,
  },
};

export const staggerContainerVariants: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.06,
    },
  },
};

export const tableStaggerVariants: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.02,
    },
  },
};

export const tableRowVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.18, ease: MOTION_EASE },
  },
};

export const dropdownScaleVariants: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: -4 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: FAST_TRANSITION,
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: -2,
    transition: { duration: 0.12, ease: MOTION_EASE },
  },
};

export const errorSlideVariants: Variants = {
  hidden: { opacity: 0, y: -6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: FAST_TRANSITION,
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.12, ease: MOTION_EASE },
  },
};

export const toastSlideVariants: Variants = {
  hidden: { opacity: 0, x: 18 },
  visible: {
    opacity: 1,
    x: 0,
    transition: BASE_TRANSITION,
  },
  exit: {
    opacity: 0,
    x: 18,
    transition: FAST_TRANSITION,
  },
};

export type PaletteTone = "blue" | "teal" | "amber" | "coral" | "violet" | "neutral";

/** Coordinated palette helper for 3px card borders, 36px tinted icon boxes, and labels. */
export const TONE_CLASSES: Record<
  PaletteTone,
  {
    topBorder: string;
    iconBox: string;
    badge: string;
    bar: string;
    textDark: string;
  }
> = {
  blue: {
    topBorder: "border-t-[3px] border-t-primary",
    iconBox: "bg-primary-tint text-primary",
    badge: "bg-primary-tint text-primary-dark",
    bar: "bg-primary",
    textDark: "text-primary-dark",
  },
  teal: {
    topBorder: "border-t-[3px] border-t-teal",
    iconBox: "bg-teal-tint text-teal-dark",
    badge: "bg-teal-tint text-teal-dark",
    bar: "bg-teal",
    textDark: "text-teal-dark",
  },
  amber: {
    topBorder: "border-t-[3px] border-t-amber",
    iconBox: "bg-amber-tint text-amber-dark",
    badge: "bg-amber-tint text-amber-dark",
    bar: "bg-amber",
    textDark: "text-amber-dark",
  },
  coral: {
    topBorder: "border-t-[3px] border-t-coral",
    iconBox: "bg-coral-tint text-coral-dark",
    badge: "bg-coral-tint text-coral-dark",
    bar: "bg-coral",
    textDark: "text-coral-dark",
  },
  violet: {
    topBorder: "border-t-[3px] border-t-violet",
    iconBox: "bg-violet-tint text-violet-dark",
    badge: "bg-violet-tint text-violet-dark",
    bar: "bg-violet",
    textDark: "text-violet-dark",
  },
  neutral: {
    topBorder: "border-t-[3px] border-t-neutral",
    iconBox: "bg-neutral-subtle text-neutral",
    badge: "bg-neutral-subtle text-neutral",
    bar: "bg-neutral",
    textDark: "text-neutral",
  },
};
