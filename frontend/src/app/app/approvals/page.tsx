import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function ApprovalsPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Human-in-the-Loop Approvals"
      moduleCode="M5"
      phase="P3"
      description="Administrator review queue for approving or rejecting AI-suggested response actions."
      highlights={[
        "Mandatory human approval gate before any response plan executes.",
        "Side-by-side evidence, risk score, and proposed remediation steps.",
        "Every approval and rejection writes an immutable audit_log entry.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
