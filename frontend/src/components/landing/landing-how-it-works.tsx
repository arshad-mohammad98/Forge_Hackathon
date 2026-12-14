const FIVE_STEPS = [
  {
    number: "1",
    title: "Report",
    description:
      "Students and faculty log suspicious emails, links, or account activity with optional screenshots.",
  },
  {
    number: "2",
    title: "Check",
    description:
      "Automated checks score phishing and risk signals while treating submitted content strictly as text.",
  },
  {
    number: "3",
    title: "Connect",
    description:
      "Related campus reports sharing senders, URLs, or domains are grouped inside the same institution.",
  },
  {
    number: "4",
    title: "Respond",
    description:
      "Campus administrators review evidence, assign owners, and explicitly approve any proposed response.",
  },
  {
    number: "5",
    title: "Record",
    description:
      "Every status change, note, approval, and resolution is saved in a read-only audit log.",
  },
] as const;

export function LandingHowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-16 border-y border-border bg-surface py-14 lg:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="mb-10 max-w-2xl">
          <h2
            id="how-it-works-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            From report to record in five steps
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Every submission follows one consistent path from initial intake to
            reviewed closure.
          </p>
        </div>

        {/* Desktop horizontal row with thin connecting line / Mobile vertical stack with thin vertical line */}
        <ol className="relative flex flex-col gap-8 pl-8 md:grid md:grid-cols-5 md:gap-6 md:pl-0">
          {/* Mobile vertical connecting line */}
          <div
            aria-hidden="true"
            className="absolute top-3 bottom-3 left-3 w-px bg-border md:hidden"
          />
          {/* Desktop horizontal connecting line */}
          <div
            aria-hidden="true"
            className="absolute top-5 right-8 left-0 hidden h-px bg-border md:block"
          />

          {FIVE_STEPS.map((step) => (
            <li
              key={step.number}
              className="relative flex flex-col gap-2 md:pt-8"
            >
              {/* Mobile step dot on vertical line */}
              <span
                aria-hidden="true"
                className="absolute top-2 -left-8 flex size-6 items-center justify-center rounded-full border border-border bg-surface font-serif text-sm font-semibold text-primary md:hidden"
              >
                {step.number}
              </span>

              {/* Desktop large serif numeral anchored under horizontal line */}
              <span
                aria-hidden="true"
                className="hidden font-serif text-3xl font-semibold text-primary md:inline-block"
              >
                {step.number}
              </span>

              <h3 className="text-base font-semibold text-foreground">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {step.description}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
