import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function ThreatGraphPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Interactive Threat Graph"
      moduleCode="M4"
      phase="P3"
      description="Force-directed correlation graph linking related incidents, shared malicious URLs, and campaign clusters within each institution."
      highlights={[
        "Interactive graph visualization powered by react-force-graph.",
        "Automatic linking of matching senders, domains, and target departments.",
        "Strict institution_id scoping to isolate tenant intelligence.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
