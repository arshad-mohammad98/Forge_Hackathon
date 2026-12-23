import { redirect } from "next/navigation";

export default function NetworkMonitorRedirectPage() {
  redirect("/app/security-monitoring?section=anomalies");
}
