const ROLE_CARDS = [
  {
    title: "Students",
    summary:
      "Report suspicious emails, messages, or links quickly and stay informed until your case is closed.",
    capabilities: [
      "Submit phishing, malware, or account reports with screenshots",
      "Check suspicious URLs or text without opening unknown links",
      "Follow live status steps and read updates from security staff",
      "Receive campus-wide alerts and notification inbox updates",
    ],
  },
  {
    title: "Faculty",
    summary:
      "Protect classes and research groups while tracking high-level incident trends in your department.",
    capabilities: [
      "Submit targeted threat reports tied to your verified college email",
      "Add follow-up context directly inside open incident threads",
      "View anonymized department-level incident totals and open counts",
      "Receive verified advisories affecting campus systems and courses",
    ],
  },
  {
    title: "Administrators",
    summary:
      "Coordinate campus response inside one scoped queue where every action requires explicit review.",
    capabilities: [
      "Filter, assign, and move incidents through strict status steps",
      "Separate private internal notes from reporter-visible updates",
      "Approve verified faculty registrations and manage institution users",
      "Inspect and export read-only audit logs scoped to your campus",
    ],
  },
] as const;

export function LandingWhoItsFor() {
  return (
    <section
      id="who-its-for"
      aria-labelledby="who-its-for-heading"
      className="scroll-mt-16 border-y border-border bg-surface py-14 lg:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="mb-10 max-w-2xl">
          <h2
            id="who-its-for-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            Designed for everyone on campus
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Each role sees only the tools and records appropriate to its
            responsibilities.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {ROLE_CARDS.map((role) => (
            <div
              key={role.title}
              className="flex flex-col rounded-lg border border-border bg-background p-6"
            >
              <h3 className="font-serif text-xl font-semibold text-foreground">
                {role.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {role.summary}
              </p>
              <ul className="mt-5 space-y-2.5 border-t border-border pt-4 text-sm text-foreground">
                {role.capabilities.map((bullet) => (
                  <li key={bullet} className="flex gap-2">
                    <span aria-hidden="true" className="text-muted-foreground">
                      -
                    </span>
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
