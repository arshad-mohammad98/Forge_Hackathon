import Link from "next/link";
import { Shield } from "lucide-react";

interface CollectionPrivacyNoticeProps {
  title: string;
  purpose: string;
  retention: string;
  aiNotice?: string;
}

export function CollectionPrivacyNotice({
  title,
  purpose,
  retention,
  aiNotice,
}: CollectionPrivacyNoticeProps) {
  return (
    <div
      role="note"
      aria-label="Privacy notice at collection"
      className="rounded-md border border-border bg-sky-100/60 p-3.5 text-xs leading-relaxed text-muted-foreground"
    >
      <div className="flex items-start gap-2">
        <Shield
          className="mt-0.5 size-4 shrink-0 text-primary"
          strokeWidth={1.6}
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="font-semibold text-foreground">{title}</p>
          <p>
            <span className="font-medium text-foreground">Purpose:</span> {purpose}
          </p>
          <p>
            <span className="font-medium text-foreground">Retention:</span>{" "}
            {retention}
          </p>
          {aiNotice && (
            <p>
              <span className="font-medium text-foreground">AI safeguard:</span>{" "}
              {aiNotice}
            </p>
          )}
          <p className="pt-0.5">
            Read our{" "}
            <Link href="/privacy" className="font-medium text-primary hover:underline">
              Privacy Notice
            </Link>{" "}
            or contact our{" "}
            <Link
              href="/grievance"
              className="font-medium text-primary hover:underline"
            >
              Grievance Officer
            </Link>{" "}
            to request data access, consent withdrawal, or erasure.
          </p>
        </div>
      </div>
    </div>
  );
}
