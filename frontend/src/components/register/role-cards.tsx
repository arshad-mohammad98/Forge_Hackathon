"use client";

import { cn } from "cn";

export type RegistrationRole = "student" | "faculty" | "admin";

interface RoleCardConfig {
  role: RegistrationRole;
  title: string;
  description: string;
}

const ROLE_OPTIONS: readonly RoleCardConfig[] = [
  {
    role: "student",
    title: "Student",
    description: "Report suspicious messages and track your submissions.",
  },
  {
    role: "faculty",
    title: "Faculty",
    description: "Submit incidents and view department-level summaries.",
  },
  {
    role: "admin",
    title: "Administrator",
    description: "Manage institution triage queues with an invitation code.",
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

        return (
          <button
            key={option.role}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onSelectRole(option.role)}
            className={cn(
              "flex flex-col rounded-md border px-3.5 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isSelected
                ? "border-primary bg-accent-subtle"
                : "border-border bg-surface hover:bg-background",
            )}
          >
            <span
              className={cn(
                "text-sm font-medium",
                isSelected ? "text-primary" : "text-foreground",
              )}
            >
              {option.title}
            </span>
            <span className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {option.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
