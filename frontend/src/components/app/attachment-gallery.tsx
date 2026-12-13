"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { fetchAttachmentBlob } from "@/lib/api/incidents";
import type { IncidentAttachmentPublic } from "@/lib/api/types";

interface AttachmentGalleryProps {
  incidentId: string;
  attachments: IncidentAttachmentPublic[];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function AuthenticatedAttachmentCard({
  incidentId,
  attachment,
}: {
  incidentId: string;
  attachment: IncidentAttachmentPublic;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    fetchAttachmentBlob(incidentId, attachment.id)
      .then((blob) => {
        createdUrl = URL.createObjectURL(blob);
        if (active) {
          setObjectUrl(createdUrl);
          setError(false);
        } else {
          URL.revokeObjectURL(createdUrl);
        }
      })
      .catch(() => {
        if (active) {
          setError(true);
        }
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [incidentId, attachment.id]);

  const handleDownload = async () => {
    try {
      const urlToDownload =
        objectUrl ??
        URL.createObjectURL(
          await fetchAttachmentBlob(incidentId, attachment.id),
        );
      const anchor = document.createElement("a");
      anchor.href = urlToDownload;
      anchor.download = attachment.original_filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      if (!objectUrl) {
        URL.revokeObjectURL(urlToDownload);
      }
    } catch {
      setError(true);
    }
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex h-36 items-center justify-center bg-background p-2">
        {objectUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={objectUrl}
            alt={attachment.original_filename}
            className="max-h-full max-w-full rounded-md object-contain"
          />
        ) : error ? (
          <span className="text-xs text-danger">Preview unavailable</span>
        ) : (
          <div className="h-24 w-36 rounded-md bg-neutral-subtle" />
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border p-2.5">
        <div className="min-w-0">
          <p
            className="truncate text-xs font-medium text-foreground"
            title={attachment.original_filename}
          >
            {attachment.original_filename}
          </p>
          <p className="text-xs text-muted-foreground">
            {attachment.content_type} · {formatBytes(attachment.size_bytes)}
          </p>
        </div>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => void handleDownload()}
          aria-label={`Download ${attachment.original_filename}`}
          className="shrink-0"
        >
          Save
        </Button>
      </div>
    </div>
  );
}

/**
 * Renders incident screenshot thumbnails via authenticated Bearer fetch -> Object URL.
 */
export function AttachmentGallery({
  incidentId,
  attachments,
}: AttachmentGalleryProps) {
  if (attachments.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No image screenshots attached to this report.
      </p>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {attachments.map((att) => (
        <AuthenticatedAttachmentCard
          key={att.id}
          incidentId={incidentId}
          attachment={att}
        />
      ))}
    </div>
  );
}
