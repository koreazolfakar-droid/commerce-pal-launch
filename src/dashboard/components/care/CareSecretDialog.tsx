import { Copy, Link2, MessageCircle, Printer, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "@/dashboard/lib/toast";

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
        <button type="button" className="sc-btn is-tall is-primary" onClick={onClose}>
          {t("Done")}
        </button>
      }
    >
      <p className="sc-muted">
        {t("Give the customer the reference and this code. They need both to follow the repair.")}
      </p>
      <dl className="cr-secret">
        <div>
          <dt>{t("Reference")}</dt>
          <dd dir="ltr">{reference}</dd>
        </div>
        <div>
          <dt>{t("Tracking code")}</dt>
          <dd data-secret className="is-code" dir="ltr">
            {secret}
          </dd>
        </div>
      </dl>
      <p className="sc-notice">
        <ShieldAlert aria-hidden="true" />
        <span className="grow">
          {t(
            "This code is shown only once. It cannot be displayed again; issue a new one if it is lost.",
          )}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="sc-btn" onClick={() => void copy()}>
          <Copy aria-hidden="true" />
          {t("Copy")}
        </button>
        <button type="button" className="sc-btn" onClick={print}>
          <Printer aria-hidden="true" />
          {t("Print")}
        </button>
        {link ? (
          <>
            <button
              type="button"
              className="sc-btn"
              onClick={() => void copyText(link, t("Link copied."))}
            >
              <Link2 aria-hidden="true" />
              {t("Copy link")}
            </button>
            <button type="button" className="sc-btn" onClick={() => void whatsapp()}>
              <MessageCircle aria-hidden="true" />
              {t("WhatsApp")}
              {recipient ? (
                <span dir="ltr" className="cr-quiet">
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
            <p role="status" className="sc-strong">
              {shareNote}
            </p>
          ) : null}
          <div className="cr-message">
            <p className="sc-muted">{t("Suggested message")}</p>
            <p className="break-words" dir="auto" data-testid="care-suggested-message">
              {message}
            </p>
            <button
              type="button"
              className="sc-btn justify-self-start"
              onClick={() => void copyText(message, t("Copied."))}
            >
              <Copy aria-hidden="true" />
              {t("Copy message")}
            </button>
          </div>
        </>
      ) : CARE_PORTAL_BUILD_ENABLED ? (
        <p className="sc-muted">{t("Online tracking is off.")}</p>
      ) : null}
    </CareDialog>
  );
}
