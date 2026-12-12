"use client";

import { AdminDashboard } from "@/components/app/admin-dashboard";
import { ReporterDashboard } from "@/components/app/reporter-dashboard";
import { useAuth } from "@/lib/auth";

export default function AppDashboardPage() {
  const { user } = useAuth();

  if (user?.role === "admin" || user?.role === "super_admin") {
    return <AdminDashboard />;
  }

  return <ReporterDashboard />;
}
