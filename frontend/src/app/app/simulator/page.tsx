import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function SimulatorPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Digital Twin & Attack Simulator"
      moduleCode="M8"
      phase="P5"
      description="Institutional infrastructure digital twin modeling simulated attack paths and blast radius estimates."
      highlights={[
        "Uses synthetic campus topology models only.",
        "Simulated attack path outcomes are explicitly labeled as estimates.",
        "Helps campus admins prioritize segmentation and MFA controls.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
