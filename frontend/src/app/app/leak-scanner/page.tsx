import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function LeakScannerPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Credential & Data Leak Scanner"
      moduleCode="M7"
      phase="P4"
      description="Proactive detection of exposed campus email domains and institutional credentials using synthetic/authorized datasets."
      highlights={[
        "Institution-scoped credential and domain leak alerts.",
        "Uses only synthetic or authorized breach intelligence feeds.",
        "Links exposed accounts to remediation approval workflows.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
