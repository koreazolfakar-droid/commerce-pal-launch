import { useState } from "react";

import { useCareCopy } from "@/components/care/useCareCopy";
import { getMyCareAttachmentLink } from "@/lib/care/api";
import type { CareCopyKey } from "@/lib/care/copy";
import type { CareOwnerAttachment } from "@/lib/care/types";

const INLINE_IMAGES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Files the shop shared with the owner. Each link is fetched on demand and kept only in memory. */
export function CareOwnerAttachments({
  reference,
  attachments,
}: {
  reference: string;
  attachments: CareOwnerAttachment[];
}) {
  const { copy } = useCareCopy();
  if (!attachments.length) return null;
  return (
    <section
      aria-labelledby="care-files-heading"
      className="rounded-xl border border-border p-4 sm:p-5"
      data-testid="care-owner-files"
    >
      <h2 id="care-files-heading" className="text-sm font-semibold">
        {copy["mine.files"]}
      </h2>
      <ul className="mt-3 grid gap-3">
        {attachments.map((attachment) => (
          <OwnerFile key={attachment.id} reference={reference} attachment={attachment} />
        ))}
      </ul>
    </section>
  );
}

function OwnerFile({
  reference,
  attachment,
}: {
  reference: string;
  attachment: CareOwnerAttachment;
}) {
  const { copy, ar } = useCareCopy();
  const [link, setLink] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const image = INLINE_IMAGES.has(attachment.mime_type);
  const label =
    (copy[`mine.file.${attachment.kind}` as CareCopyKey] as string | undefined) ??
    copy["mine.file.document"];

  const toggle = async () => {
    if (link) {
      setLink(null);
      return;
    }
    setState("loading");
    try {
      const { url } = await getMyCareAttachmentLink(reference, attachment.id);
      setLink(url);
      setState("idle");
    } catch {
      setState("error");
    }
  };

  return (
    <li className="rounded-lg bg-muted/50 p-3" data-testid="care-owner-file">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 text-xs text-muted-foreground">
          {label}
          {" · "}
          <time dateTime={attachment.created_at}>
            {new Date(attachment.created_at).toLocaleDateString(ar ? "ar" : "en-US", {
              dateStyle: "medium",
            })}
          </time>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={state === "loading"}
          className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-60"
        >
          {state === "loading"
            ? copy["mine.file.loading"]
            : link
              ? copy["mine.file.hide"]
              : image
                ? copy["mine.file.show"]
                : copy["mine.file.open"]}
        </button>
      </div>
      {attachment.caption ? (
        <p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm">
          {attachment.caption}
        </p>
      ) : null}
      {state === "error" ? (
        <p role="alert" className="mt-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {copy["mine.file.error"]}
        </p>
      ) : null}
      {link && image ? (
        <img
          src={link}
          alt={attachment.caption ?? label}
          referrerPolicy="no-referrer"
          className="mt-2 max-h-80 w-full rounded-lg border border-border object-contain"
        />
      ) : null}
      {link && !image ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          className="mt-2 inline-block text-sm font-semibold underline"
        >
          {copy["mine.file.open"]}
        </a>
      ) : null}
    </li>
  );
}
