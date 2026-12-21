import type { Metadata } from "next";
import { Inter, Source_Serif_4 } from "next/font/google";

import { AppMotionProvider } from "@/components/motion/primitives";
import { PrivacyConsentBanner } from "@/components/privacy/privacy-consent-banner";
import { AuthProvider } from "@/lib/auth";
import { BRAND_NAME, BRAND_TAGLINE } from "@/lib/brand";
import { PrivacyConsentProvider } from "@/lib/privacy-consent";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-source-serif",
  weight: ["500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: `${BRAND_NAME} — ${BRAND_TAGLINE}`,
  description:
    "Multi-institution cybersecurity reporting, investigation, and audit platform for colleges and universities.",
  openGraph: {
    title: `${BRAND_NAME} — ${BRAND_TAGLINE}`,
    description:
      "Multi-institution cybersecurity reporting, investigation, and audit platform for colleges and universities.",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${sourceSerif.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background font-sans text-base text-foreground">
        <AppMotionProvider>
          <AuthProvider>
            <PrivacyConsentProvider>
              {children}
              <PrivacyConsentBanner />
            </PrivacyConsentProvider>
          </AuthProvider>
        </AppMotionProvider>
      </body>
    </html>
  );
}
