import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function AiAnalystPlaceholderPage() {
  return (
    <ComingSoonModule
      title="AI Security Analyst"
      moduleCode="M5"
      phase="P3"
      description="Gemini-assisted incident investigation briefs and draft response plans with prompt-injection boundaries."
      highlights={[
        "Treats all user-submitted URLs and messages strictly as untrusted data.",
        "Produces investigation summaries and proposed containment actions.",
        "Never executes actions directly — every proposal waits in Approvals.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
