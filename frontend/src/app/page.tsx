import type { Metadata } from "next";

import { LandingClosingCta } from "@/components/landing/landing-closing-cta";
import { LandingFactsStrip } from "@/components/landing/landing-facts-strip";
import { LandingFaq } from "@/components/landing/landing-faq";
import { LandingFeatures } from "@/components/landing/landing-features";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingHowItWorks } from "@/components/landing/landing-how-it-works";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import { LandingProblemApproach } from "@/components/landing/landing-problem-approach";
import { LandingSafetyTrust } from "@/components/landing/landing-safety-trust";
import { LandingWhoItsFor } from "@/components/landing/landing-who-its-for";
import { BRAND_NAME } from "@/lib/brand";

const LANDING_TITLE = `${BRAND_NAME} — Report suspicious activity. Get it handled.`;
const LANDING_DESCRIPTION =
  "An institutional security reporting and incident response portal for colleges and universities. Students and faculty report threats, and campus administrators investigate, approve responses, and record audit logs.";

export const metadata: Metadata = {
  title: LANDING_TITLE,
  description: LANDING_DESCRIPTION,
  openGraph: {
    title: LANDING_TITLE,
    description: LANDING_DESCRIPTION,
  },
};

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-base text-foreground">
      <LandingNavbar />
      <main className="flex-1">
        <LandingHero />
        <LandingFactsStrip />
        <LandingProblemApproach />
        <LandingHowItWorks />
        <LandingFeatures />
        <LandingWhoItsFor />
        <LandingSafetyTrust />
        <LandingFaq />
        <LandingClosingCta />
      </main>
      <LandingFooter />
    </div>
  );
}
