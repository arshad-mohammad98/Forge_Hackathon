const PRODUCT_FACTS = [
  {
    value: "5",
    label: "Steps from report to record",
  },
  {
    value: "3",
    label: "Roles with separate permissions",
  },
  {
    value: "1",
    label: "Audit trail for every action",
  },
  {
    value: "0",
    label: "Automatic actions without approval",
  },
] as const;

export function LandingFactsStrip() {
  return (
    <section
      aria-labelledby="facts-strip-heading"
      className="border-y border-border bg-surface py-12"
    >
      <h2 id="facts-strip-heading" className="sr-only">
        Platform design facts
      </h2>
      <div className="mx-auto grid max-w-[1200px] gap-8 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        {PRODUCT_FACTS.map((fact) => (
          <div key={fact.label} className="flex flex-col gap-1.5">
            <p className="font-serif text-4xl font-semibold tracking-tight text-foreground">
              {fact.value}
            </p>
            <p className="text-sm text-muted-foreground">{fact.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
