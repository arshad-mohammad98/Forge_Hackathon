"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  animate,
  AnimatePresence,
  MotionConfig,
  motion,
  useInView,
  useReducedMotion,
} from "motion/react";
import { cn } from "cn";

import {
  BASE_TRANSITION,
  errorSlideVariants,
  fadeUpVariants,
  MOTION_DURATIONS,
  MOTION_EASE,
  staggerContainerVariants,
  toastSlideVariants,
  VIEWPORT_ONCE,
} from "@/lib/motion";

function subscribeNoop(): () => void {
  return () => {};
}

/** Hydration-safe reduced-motion check (false during SSR & initial hydration). */
export function useSafeReducedMotion(): boolean {
  const isHydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const reduced = useReducedMotion();
  return isHydrated && Boolean(reduced);
}

export function AppMotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** Fades content up 14px once on viewport entry; disabled safely under reduced motion. */
export function MotionReveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const prefersReduced = useSafeReducedMotion();

  return (
    <motion.div
      data-cg-motion="true"
      initial={{ opacity: 0, y: 14 }}
      animate={prefersReduced ? { opacity: 1, y: 0 } : undefined}
      whileInView={prefersReduced ? undefined : { opacity: 1, y: 0 }}
      viewport={VIEWPORT_ONCE}
      transition={
        prefersReduced ? { duration: 0 } : { ...BASE_TRANSITION, delay }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Container that staggers child `MotionStaggerItem` cards/rows at 60ms once in view. */
export function MotionStaggerGroup({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  return (
    <motion.div
      data-cg-motion="true"
      variants={staggerContainerVariants}
      initial="hidden"
      animate={prefersReduced ? "visible" : undefined}
      whileInView={prefersReduced ? undefined : "visible"}
      viewport={VIEWPORT_ONCE}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionStaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  return (
    <motion.div
      data-cg-motion="true"
      variants={fadeUpVariants}
      animate={prefersReduced ? "visible" : undefined}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Counts up a numeric value from 0 once when entering viewport (1.2s ease-out). */
export function MotionCountUp({
  value,
  duration = MOTION_DURATIONS.countUp,
  suffix = "",
  className,
}: {
  value: number;
  duration?: number;
  suffix?: string;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.25 });
  const [display, setDisplay] = useState(value);
  const prevValueRef = useRef<number | null>(null);

  useEffect(() => {
    if (prefersReduced || !inView) {
      return;
    }
    const startVal = prevValueRef.current ?? 0;
    prevValueRef.current = value;

    const controls = animate(startVal, value, {
      duration: startVal === 0 ? duration : 0.45,
      ease: MOTION_EASE,
      onUpdate: (latest) => {
        setDisplay(Math.round(latest));
      },
    });
    return () => controls.stop();
  }, [inView, value, prefersReduced, duration]);

  return (
    <span ref={ref} className={className}>
      {prefersReduced ? value : display}
      {suffix}
    </span>
  );
}

/** Thin 6px progress bar that fills smoothly to `percent` (0..100). */
export function MotionProgressBar({
  percent,
  barClassName = "bg-primary",
  trackClassName,
  onView = false,
}: {
  percent: number;
  barClassName?: string;
  trackClassName?: string;
  onView?: boolean;
}) {
  const prefersReduced = useSafeReducedMotion();
  const safePercent = Math.min(100, Math.max(0, percent));

  return (
    <div
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-neutral-subtle",
        trackClassName,
      )}
    >
      <motion.div
        className={cn("h-full origin-left rounded-full", barClassName)}
        initial={{ width: "0%" }}
        animate={
          prefersReduced
            ? { width: `${safePercent}%` }
            : onView
              ? undefined
              : { width: `${safePercent}%` }
        }
        whileInView={
          prefersReduced || !onView ? undefined : { width: `${safePercent}%` }
        }
        viewport={VIEWPORT_ONCE}
        transition={
          prefersReduced
            ? { duration: 0 }
            : { duration: MOTION_DURATIONS.slow, ease: MOTION_EASE }
        }
      />
    </div>
  );
}

/** 200ms subtle fade-in for portal route transitions. */
export function MotionPageContent({
  routeKey,
  children,
  className,
}: {
  routeKey: string;
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  return (
    <motion.div
      data-cg-motion="true"
      key={routeKey}
      initial={prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        prefersReduced
          ? { duration: 0 }
          : { duration: MOTION_DURATIONS.page, ease: MOTION_EASE }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Table row that cascades in once (20ms stagger, capped at 15 rows). */
export function MotionTableRow({
  index,
  animateRow = true,
  className,
  children,
}: {
  index: number;
  animateRow?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const prefersReduced = useSafeReducedMotion();
  const skip = prefersReduced || !animateRow;

  return (
    <motion.tr
      data-cg-motion="true"
      initial={skip ? { opacity: 1, y: 0 } : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        skip
          ? { duration: 0 }
          : {
              duration: 0.18,
              ease: MOTION_EASE,
              delay: Math.min(index, 14) * 0.02,
            }
      }
      className={className}
    >
      {children}
    </motion.tr>
  );
}

/** Smooth slide-in status toast or feedback banner. */
export function MotionFeedbackBanner({
  show,
  tone = "success",
  children,
  className,
}: {
  show: boolean;
  tone?: "success" | "danger";
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();
  const variants = tone === "danger" ? errorSlideVariants : toastSlideVariants;

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          role={tone === "danger" ? "alert" : "status"}
          variants={prefersReduced ? undefined : variants}
          initial={prefersReduced ? false : "hidden"}
          animate="visible"
          exit={prefersReduced ? undefined : "exit"}
          className={cn(
            "rounded-md border px-3 py-2 text-xs",
            tone === "danger"
              ? "border-danger/30 bg-danger-subtle text-danger"
              : "border-success/30 bg-success-subtle text-success",
            className,
          )}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
