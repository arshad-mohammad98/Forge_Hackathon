"use client";

import { useState } from "react";
import { Check, Copy, ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Render a user-submitted suspicious URL strictly as plain non-clickable text
 * with a copy button so analysts/reporters never click an untrusted link by accident.
 */
export function SafeUrlDisplay({ url }: { url: string | null }) {
  const [copied, setCopied] = useState(false);

  if (!url) {
    return (
      <span className="text-xs text-muted-foreground">No URL submitted.</span>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-warning/35 bg-warning/5 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-warning">
          <ShieldAlert className="size-3.5" aria-hidden="true" />
          Submitted URL (non-clickable plain text)
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void handleCopy()}
          className="h-7 gap-1.5 px-2.5 text-xs"
        >
          {copied ? (
            <>
              <Check className="size-3 text-success" />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-3" />
              Copy URL
            </>
          )}
        </Button>
      </div>
      <code className="block break-all rounded border border-border/70 bg-background/80 px-2.5 py-2 font-mono text-xs text-foreground select-all">
        {url}
      </code>
    </div>
  );
}
