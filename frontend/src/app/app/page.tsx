"use client";

import { AdminDashboard } from "@/components/app/admin-dashboard";
import { usePrototypeApp } from "@/components/app/prototype-role-context";
import { ReporterDashboard } from "@/components/app/reporter-dashboard";

export default function AppDashboardPage() {
  const { role } = usePrototypeApp();

  if (role === "admin") {
    return <AdminDashboard />;
  }

  return <ReporterDashboard />;
}
