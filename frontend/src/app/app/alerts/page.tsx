import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function AlertsPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Campus Security Alerts"
      moduleCode="M2"
      phase="P2"
      description="Real-time campus phishing advisories and incident status notifications for students and faculty."
      highlights={[
        "Live unread alert feeds tied to your institution_id.",
        "Status notifications whenever campus SOC updates your reported tickets.",
        "Urgent institution-wide threat warnings approved by security admins.",
      ]}
    />
  );
}
