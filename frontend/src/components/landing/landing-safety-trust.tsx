const TRUST_PILLARS = [
  {
    title: "Humans approve important actions",
    description:
      "Suggested responses and triage changes remain proposals until an authorized campus administrator explicitly approves them.",
  },
  {
    title: "Every action is recorded",
    description:
      "Registrations, account approvals, assignments, severity overrides, and resolutions write entries to a read-only audit log.",
  },
  {
    title: "Each institution's data stays separate",
    description:
      "Backend queries scope incidents, directories, notifications, and logs strictly by institution ID so cross-tenant access is blocked.",
  },
] as const;

export function LandingSafetyTrust() {
  return (
    <section
      aria-labelledby="safety-trust-heading"
      className="border-b border-border bg-accent-subtle py-14 lg:py-20"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <h2
          id="safety-trust-heading"
          className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
        >
          Built so people stay in control
        </h2>

        <div className="mt-8 grid gap-8 md:grid-cols-3">
          {TRUST_PILLARS.map((pillar) => (
            <div key={pillar.title} className="flex flex-col gap-2">
              <h3 className="text-base font-semibold text-foreground">
                {pillar.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {pillar.description}
              </p>
            </div>
          ))}
        </div>

        <p className="mt-8 text-xs text-muted-foreground">
          Automated results are estimates and are labeled that way.
        </p>
      </div>
    </section>
  );
}
