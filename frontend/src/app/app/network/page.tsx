import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function NetworkPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Campus Network Anomaly Monitor"
      moduleCode="M7"
      phase="P4"
      description="Analyzes synthetic campus login velocity, impossible travel, and traffic anomaly patterns."
      highlights={[
        "Correlates login_history signals across campus subnets.",
        "Flags anomalous authentication spikes for admin triage.",
        "Operates strictly on institution-scoped telemetry.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
