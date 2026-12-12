"use client";

import { BookOpenCheck, GraduationCap, ShieldAlert } from "lucide-react";
import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export type RegistrationRole = "student" | "faculty" | "admin";

interface RoleCardConfig {
  role: RegistrationRole;
  title: string;
  subtitle: string;
  statusPreview: string;
  icon: typeof GraduationCap;
}

const ROLE_CARDS: readonly RoleCardConfig[] = [
  {
    role: "student",
    title: "Student",
    subtitle:
      "Report suspicious emails or campus links, track ticket progress, and build cyber awareness.",
    statusPreview: "Pending Verification",
    icon: GraduationCap,
  },
  {
    role: "faculty",
    title: "Faculty",
    subtitle:
      "Submit research, department, or classroom threat reports and receive priority triage alerts.",
    statusPreview: "Pending Approval",
    icon: BookOpenCheck,
  },
  {
    role: "admin",
    title: "Administrator",
    subtitle:
      "Investigate correlated incidents, approve AI-proposed response plans, and inspect audit logs.",
    statusPreview: "Invitation Only",
    icon: ShieldAlert,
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
      className="grid gap-4 md:grid-cols-3"
    >
      {ROLE_CARDS.map((card) => {
        const Icon = card.icon;
        const isSelected = selectedRole === card.role;

        return (
          <button
            key={card.role}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onSelectRole(card.role)}
            className="text-left focus-visible:outline-none"
          >
            <Card
              className={cn(
                "h-full cursor-pointer border-border/80 bg-card/85 transition-all hover:border-primary/50",
                isSelected &&
                  "border-primary bg-primary/10 ring-2 ring-primary/35",
              )}
            >
              <CardHeader className="gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "flex size-10 items-center justify-center rounded-lg border transition-colors",
                      isSelected
                        ? "border-primary/40 bg-primary/20 text-primary"
                        : "border-border bg-secondary text-muted-foreground",
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "font-mono text-[10px]",
                      card.role === "admin"
                        ? "border-warning/40 bg-warning/10 text-warning"
                        : isSelected
                          ? "border-primary/40 bg-primary/15 text-primary"
                          : "border-border bg-muted/50 text-muted-foreground",
                    )}
                  >
                    {card.statusPreview}
                  </Badge>
                </div>
                <CardTitle className="text-base">{card.title}</CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  {card.subtitle}
                </CardDescription>
              </CardHeader>
            </Card>
          </button>
        );
      })}
    </div>
  );
}
