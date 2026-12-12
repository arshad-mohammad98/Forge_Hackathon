import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function AwarenessPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Cybersecurity Awareness Center"
      moduleCode="M9"
      phase="P5"
      description="Tailored phishing recognition guides, safe-reporting checklists, and campus hygiene insights."
      highlights={[
        "Role-specific training modules for students and faculty.",
        "Interactive phishing spot-the-red-flag scenarios.",
        "Institutional risk readiness summaries labeled clearly as estimates.",
      ]}
    />
  );
}
