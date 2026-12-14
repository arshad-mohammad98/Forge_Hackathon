import { Minus, Plus } from "lucide-react";

const FAQ_ITEMS = [
  {
    question: "Who can create an account?",
    answer:
      "Students, faculty, and invited administrators belonging to an active onboarded institution can register. During signup, your email domain must match the institution you choose from the directory, and you must verify your email address before signing in.",
  },
  {
    question: "How are administrator accounts created?",
    answer:
      "Administrator access is by invitation only. A platform super administrator generates a single-use invitation code for an institution, and the invited administrator registers with that code, verifies their email, and awaits final approval.",
  },
  {
    question: "Does it visit the links I check?",
    answer:
      "No. Submitted URLs are validated for syntax, stored strictly as plain non-clickable text, and are never opened or fetched automatically by the application or the browser.",
  },
  {
    question: "Can the system take action on its own?",
    answer:
      "No. Automated checks and suggested responses remain estimates or proposals only. Every assignment, severity override, status change, and containment action requires an authorized administrator to review and approve it.",
  },
  {
    question: "Is my data shared with other institutions?",
    answer:
      "No. Every database query on incidents, attachments, user accounts, notifications, and audit logs is scoped on the backend by institution ID, and cross-institution lookups are rejected.",
  },
  {
    question: "Is this a finished product?",
    answer:
      "This is a working hackathon prototype built in phases using synthetic demonstration data. Authentication, incident intake, triage workflows, dashboards, and audit logging are live, while advanced analysis modules are scheduled for upcoming phases.",
  },
] as const;

export function LandingFaq() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="scroll-mt-16 bg-background py-14 lg:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="mb-10 max-w-2xl">
          <h2
            id="faq-heading"
            className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            Frequently asked questions
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Direct answers about access, data boundaries, link safety, and how
            the prototype operates.
          </p>
        </div>

        <div className="max-w-3xl divide-y divide-border rounded-lg border border-border bg-surface">
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="group px-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 text-left text-base font-medium text-foreground transition-colors duration-150 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                <span>{item.question}</span>
                <Plus
                  className="size-4 shrink-0 text-muted-foreground group-open:hidden"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <Minus
                  className="hidden size-4 shrink-0 text-primary group-open:block"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </summary>
              <div className="pb-4 pr-8 text-sm leading-relaxed text-muted-foreground">
                {item.answer}
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
