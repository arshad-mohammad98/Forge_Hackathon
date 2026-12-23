import { redirect } from "next/navigation";

export default function LeakScannerRedirectPage() {
  redirect("/app/security-monitoring?section=exposures");
}
