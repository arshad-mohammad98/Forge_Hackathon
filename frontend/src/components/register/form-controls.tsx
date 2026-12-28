"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "cn";

import { useSafeReducedMotion } from "@/components/motion/primitives";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorSlideVariants } from "@/lib/motion";
import { evaluatePasswordStrength } from "@/lib/validation";

interface FieldWrapperProps {
  id: string;
  label: string;
  optional?: boolean;
  error?: string;
  hint?: string;
  children: ReactNode;
}

export function FieldWrapper({
  id,
  label,
  optional = false,
  error,
  hint,
  children,
}: FieldWrapperProps) {
  const prefersReduced = useSafeReducedMotion();

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>
          {label}
          {!optional && <span className="text-danger">*</span>}
        </Label>
        {optional && (
          <span className="text-xs text-muted-foreground">Optional</span>
        )}
      </div>
      {children}
      {hint && !error && (
        <p className="text-xs text-muted-foreground">{hint}</p>
      )}
      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            key={error}
            variants={prefersReduced ? undefined : errorSlideVariants}
            initial={prefersReduced ? false : "hidden"}
            animate="visible"
            exit={prefersReduced ? undefined : "exit"}
            className="text-xs text-danger"
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

interface ControlledSelectProps {
  id: string;
  placeholder: string;
  value: string;
  options: readonly SelectOption[];
  invalid?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export function ControlledSelect({
  id,
  placeholder,
  value,
  options,
  invalid = false,
  disabled = false,
  onChange,
}: ControlledSelectProps) {
  return (
    <Select
      items={options}
      value={value || null}
      disabled={disabled}
      onValueChange={(nextValue) => onChange(nextValue ?? "")}
    >
      <SelectTrigger
        id={id}
        aria-invalid={invalid}
        className={cn(
          "w-full",
          invalid && "border-danger ring-2 ring-danger/25",
        )}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent align="start">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface PasswordStrengthMeterProps {
  password: string;
}

export function PasswordStrengthMeter({ password }: PasswordStrengthMeterProps) {
  const strength = evaluatePasswordStrength(password);
  const barColors = [
    "bg-danger",
    "bg-danger",
    "bg-warning",
    "bg-primary",
    "bg-success",
  ];
  const labelColors = [
    "text-muted-foreground",
    "text-danger",
    "text-warning",
    "text-primary",
    "text-success",
  ];

  const activeSegments = password.length === 0 ? 0 : Math.max(1, strength.score);

  return (
    <div className="flex flex-col gap-1.5 pt-0.5">
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={cn(
              "h-1.5 rounded-full transition-colors duration-150",
              segment <= activeSegments
                ? barColors[strength.score]
                : "bg-neutral-subtle",
            )}
          />
        ))}
      </div>
      <div className="flex flex-col gap-0.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-2">
        <span className={labelColors[strength.score]}>
          Strength: {password.length === 0 ? "Not set" : strength.label}
        </span>
        <span className="text-muted-foreground sm:text-right">
          {strength.hint}
        </span>
      </div>
    </div>
  );
}
