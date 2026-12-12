import { ComingSoonModule } from "@/components/app/coming-soon-module";

export default function PredictionsPlaceholderPage() {
  return (
    <ComingSoonModule
      title="Threat Predictions & Forecasting"
      moduleCode="M9"
      phase="P5"
      description="Forward-looking campus threat trend forecasts based on historical institution incident patterns (labeled as estimates)."
      highlights={[
        "Seasonal academic threat forecasting (registration, exams, financial aid).",
        "All predictive risk outputs are clearly labeled as estimates.",
        "Feeds proactive awareness campaigns for targeted departments.",
      ]}
      allowedRoles={["admin", "super_admin"]}
    />
  );
}
