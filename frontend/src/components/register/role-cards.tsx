"use client";

import { BookOpen, GraduationCap, ShieldCheck, type LucideIcon } from "lucide-react";
import { cn } from "cn";

import { TONE_CLASSES, type PaletteTone } from "@/lib/motion";

export type RegistrationRole = "student" | "faculty" | "admin";

interface RoleCardConfig {
  role: RegistrationRole;
  title: string;
  description: string;
  tone: PaletteTone;
  icon: LucideIcon;
}

const ROLE_OPTIONS: readonly RoleCardConfig[] = [
  {
    role: "student",
    title: "Student",
    description: "Report suspicious messages and track your submissions.",
    tone: "blue",
    icon: GraduationCap,
  },
  {
    role: "faculty",
    title: "Faculty",
    description: "Submit incidents and view department-level summaries.",
    tone: "teal",
    icon: BookOpen,
  },
  {
    role: "admin",
    title: "Administrator",
    description: "Manage institution triage queues with an invitation code.",
    tone: "violet",
    icon: ShieldCheck,
  },
];

interface RoleCardsProps {
  selectedRole: RegistrationRole | null;
  onSelectRole: (role: RegistrationRole) => void;
}

export function RoleCards({ selectedRole, onSelectRole }: RoleCardsProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Select account role"
      className="grid gap-2.5 sm:grid-cols-3"
    >
      {ROLE_OPTIONS.map((option) => {
        const isSelected = selectedRole === option.role;
        const Icon = option.icon;
        const toneStyle = TONE_CLASSES[option.tone];

        return (
          <button
            key={option.role}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onSelectRole(option.role)}
            className={cn(
              "flex flex-col rounded-md border px-3.5 py-3 text-left shadow-sm transition-all duration-150 active:scale-[0.99] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isSelected
                ? "border-primary bg-primary-tint/55 ring-1 ring-primary/35"
                : "border-border bg-surface hover:bg-background hover:shadow-md",
            )}
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-md",
                  toneStyle.iconBox,
                )}
              >
                <Icon className="size-3.5" strokeWidth={1.75} />
              </span>
              <span
                className={cn(
                  "text-sm font-medium",
                  isSelected ? "text-primary-dark" : "text-foreground",
                )}
              >
                {option.title}
              </span>
            </div>
            <span className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {option.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
