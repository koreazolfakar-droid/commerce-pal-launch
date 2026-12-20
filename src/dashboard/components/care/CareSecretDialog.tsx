import { Copy, Link2, MessageCircle, Printer, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useCareText } from "@/dashboard/care/useCareText";
import { CARE_PORTAL_BUILD_ENABLED } from "@/lib/care/env";
import { buildCareTrackingLink, CARE_TRACK_PATH } from "@/lib/care/trackingLink";
import { careWhatsAppChatUrl, careWhatsAppRecipient } from "@/lib/care/whatsapp";
import { SITE_URL } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";
import { CareDialog } from "./CareDialog";

function safeLink(reference: string, secret: string) {
  try {
    return buildCareTrackingLink(SITE_URL, reference, secret);
  } catch {
    return null;
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * Shows a tracking code once. The code lives only in the parent's state while
 * this dialog is open: it is never stored, logged or shown again.
 */
export function CareSecretDialog({
  reference,
  secret,
  contactPhone = null,
  trackingOn = false,
  onClose,
}: {
  reference: string;
  secret: string;
  /** The repair's contact phone, for the customer's WhatsApp chat. */
  contactPhone?: string | null;
  /** Build switch on and the store's public tracking on. */
  trackingOn?: boolean;
  onClose: () => void;
}) {
  const { t, lang } = useCareText();
  const [shareNote, setShareNote] = useState<string | null>(null);
  const link = trackingOn ? safeLink(reference, secret) : null;
  const recipient = careWhatsAppRecipient(contactPhone);
  const trackAddress = `${SITE_URL.replace(/^https?:\/\//, "").replace(/\/+$/, "")}${CARE_TRACK_PATH}`;
  const message = link
    ? `${STORE_NAME}: ${t("your repair")} ${reference}. ${t("Follow it here:")} ${link} ${t("Keep this link private.")}`
    : "";

  const copyText = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
      return true;
    } catch {
      toast.error(t("Copy failed. Select the code and copy it manually."));
      return false;
    }
  };

  // The link goes on the clipboard, never into the wa.me address: the chat
  // opens with no text and the staff member pastes it.
  const whatsapp = async () => {
    if (!link) return;
    const copied = await copyText(link, t("Link copied."));
    if (!copied) return;
    if (!recipient) {
      setShareNote(t("Open the customer's chat in WhatsApp and paste it."));
      return;
    }
    window.open(careWhatsAppChatUrl(recipient), "_blank", "noopener,noreferrer");
    setShareNote(t("Link copied. Paste it in the customer's chat."));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${reference} ${secret}`);
      toast.success(t("Copied."));
    } catch {
      toast.error(t("Copy failed. Select the code and copy it manually."));
    }
  };

  // Print a small slip from a throwaway frame, so the dashboard is not printed.
  const print = () => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.position = "fixed";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    if (!doc) {
      frame.remove();
      return;
    }
    doc.open();
    doc.write(
      `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${escapeHtml(t("Repair tracking"))}</title></head>` +
        `<body style="font-family:system-ui,sans-serif;padding:24px">` +
        `<h1 style="font-size:18px">${escapeHtml(t("Repair tracking"))}</h1>` +
        `<p>${escapeHtml(t("Reference"))}: <strong dir="ltr">${escapeHtml(reference)}</strong></p>` +
        `<p>${escapeHtml(t("Tracking code"))}: <strong dir="ltr">${escapeHtml(secret)}</strong></p>` +
        (link
          ? `<p>${escapeHtml(t("Track online:"))} <strong dir="ltr">${escapeHtml(trackAddress)}</strong></p>`
          : "") +
        `<p style="font-size:12px">${escapeHtml(t("Keep this slip. You need both values to follow your repair."))}</p>` +
        `</body></html>`,
    );
    doc.close();
    const cleanup = () => window.setTimeout(() => frame.remove(), 500);
    frame.contentWindow?.addEventListener("afterprint", cleanup, { once: true });
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };

  return (
    <CareDialog
      title={t("Tracking code")}
      onClose={onClose}
      footer={
        <button
          type="button"
          className="dashboard-button dashboard-button-primary"
          onClick={onClose}
        >
          {t("Done")}
        </button>
      }
    >
      <p className="text-[13px] text-muted-foreground">
        {t("Give the customer the reference and this code. They need both to follow the repair.")}
      </p>
      <dl className="grid gap-3 rounded-2xl border border-border bg-muted/40 p-4">
        <div>
          <dt className="text-[11px] text-muted-foreground">{t("Reference")}</dt>
          <dd className="font-mono text-base font-bold" dir="ltr">
            {reference}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">{t("Tracking code")}</dt>
          <dd
            data-secret
            className="select-all break-all font-mono text-lg font-bold tracking-wider"
            dir="ltr"
          >
            {secret}
          </dd>
        </div>
      </dl>
      <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {t(
          "This code is shown only once. It cannot be displayed again; issue a new one if it is lost.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="dashboard-button" onClick={() => void copy()}>
          <Copy className="size-4" aria-hidden="true" />
          {t("Copy")}
        </button>
        <button type="button" className="dashboard-button" onClick={print}>
          <Printer className="size-4" aria-hidden="true" />
          {t("Print")}
        </button>
        {link ? (
          <>
            <button
              type="button"
              className="dashboard-button"
              onClick={() => void copyText(link, t("Link copied."))}
            >
              <Link2 className="size-4" aria-hidden="true" />
              {t("Copy link")}
            </button>
            <button type="button" className="dashboard-button" onClick={() => void whatsapp()}>
              <MessageCircle className="size-4" aria-hidden="true" />
              {t("WhatsApp")}
              {recipient ? (
                <span dir="ltr" className="font-mono text-[11px] text-muted-foreground">
                  +{recipient}
                </span>
              ) : null}
            </button>
          </>
        ) : null}
      </div>
      {link ? (
        <>
          {shareNote ? (
            <p role="status" className="text-[12px] font-semibold text-foreground">
              {shareNote}
            </p>
          ) : null}
          <div className="grid gap-2 rounded-xl border border-border p-3">
            <p className="text-[11px] font-semibold text-muted-foreground">
              {t("Suggested message")}
            </p>
            <p
              className="break-words text-[12px]"
              dir="auto"
              data-testid="care-suggested-message"
            >
              {message}
            </p>
            <button
              type="button"
              className="dashboard-button justify-self-start"
              onClick={() => void copyText(message, t("Copied."))}
            >
              <Copy className="size-4" aria-hidden="true" />
              {t("Copy message")}
            </button>
          </div>
        </>
      ) : CARE_PORTAL_BUILD_ENABLED ? (
        <p className="text-[12px] text-muted-foreground">{t("Online tracking is off.")}</p>
      ) : null}
    </CareDialog>
  );
}
