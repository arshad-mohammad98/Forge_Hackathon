"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Render a user-submitted suspicious URL strictly as plain non-clickable text
 * with a copy button so analysts and reporters do not click an untrusted link.
 */
export function SafeUrlDisplay({ url }: { url: string | null }) {
  const [copied, setCopied] = useState(false);

  if (!url) {
    return (
      <span className="text-sm text-muted-foreground">No URL submitted.</span>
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
    <div className="flex flex-col gap-2 rounded-md border border-border bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Submitted URL (non-clickable plain text)
        </span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => void handleCopy()}
        >
          {copied ? (
            <>
              <Check className="size-3.5 text-success" strokeWidth={1.5} />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-3.5" strokeWidth={1.5} />
              Copy URL
            </>
          )}
        </Button>
      </div>
      <code className="block break-all rounded-md border border-border bg-surface px-2.5 py-2 font-mono text-xs text-foreground select-all">
        {url}
      </code>
    </div>
  );
}
