import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function AuditLogsPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Institution Audit Logs"
      moduleCode="M6"
      phase="P4"
      description="Searchable, institution-scoped audit trail recording every consequential analyst and administrator action."
      highlights={[
        "Backed by the audit_logs foundation table.",
        "Filterable by actor, action, entity type, and date range.",
        "Enforces strict tenant isolation via backend institution_id scoping.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
