"use client";

import {
  AdminDashboard,
  SuperAdminOverview,
} from "@/components/app/admin-dashboard";
import { ReporterDashboard } from "@/components/app/reporter-dashboard";
import { useAuth } from "@/lib/auth";

export default function AppDashboardPage() {
  const { user } = useAuth();

  if (user?.role === "super_admin") {
    return <SuperAdminOverview />;
  }

  if (user?.role === "admin") {
    return <AdminDashboard />;
  }

  return <ReporterDashboard />;
}
