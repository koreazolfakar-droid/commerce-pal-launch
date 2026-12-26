import { useEffect, useRef, useState } from "react";
import { FileDown, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import type { BillingSettings, Invoice } from "@/dashboard/data/billing";

type Lang = "en" | "ar";

export function invoicePdfFilename(number: string, kind: string) {
  const safe =
    number
      .replace(/[^\p{L}\p{N}._-]+/gu, "-")
      .replace(/^\.+/, "")
      .slice(0, 100) || "document";
  return `Space-Call-${kind}-${safe}.pdf`;
}

function savePdf(file: File) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Some mobile browsers start handling the file asynchronously.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function canShareFile(file: File) {
  try {
    return (
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    );
  } catch {
    return false;
  }
}

/** Explicit user actions only. The PDF stays in browser memory until the
 * employee downloads it or selects a destination in the OS share sheet. */
export function PdfFileActions({
  createPdf,
  filename,
  lang,
  disabled = false,
  className = "dashboard-button",
}: {
  createPdf: () => Promise<Blob>;
  filename: string;
  lang: Lang;
  disabled?: boolean;
  className?: string;
}) {
  const ar = lang === "ar";
  const l = (en: string, arabic: string) => (ar ? arabic : en);
  const [busy, setBusy] = useState<"download" | "share" | null>(null);
  const [ready, setReady] = useState(false);
  const prepared = useRef<File | null>(null);
  const active = useRef(false);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const lock = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      prepared.current = null;
    };
  }, []);

  async function act(action: "download" | "share") {
    if (disabled || lock.current) return;
    lock.current = true;
    setBusy(action);
    try {
      let file = action === "share" ? prepared.current : null;
      if (!file) {
        const blob = await createPdf();
        if (!active.current || disabledRef.current) return;
        if (blob.type !== "application/pdf" || blob.size === 0) throw new Error("Invalid PDF");
        file = new File([blob], filename, { type: "application/pdf" });
      }
      if (action === "download") {
        savePdf(file);
        toast.success(l("PDF download started.", "بدأ تنزيل ملف PDF."));
        return;
      }
      if (!canShareFile(file)) {
        savePdf(file);
        toast.info(
          l(
            "PDF downloaded. Attach it manually in WhatsApp or email.",
            "تم تنزيل PDF. أرفقه يدويًا في واتساب أو البريد.",
          ),
        );
        return;
      }
      // Web Share needs transient user activation. If rendering took longer
      // than that, the next click invokes share directly from the gesture.
      if (navigator.userActivation && !navigator.userActivation.isActive) {
        prepared.current = file;
        setReady(true);
        toast.info(
          l(
            "PDF ready. Tap Share PDF again to choose the recipient.",
            "ملف PDF جاهز. اضغط مشاركة PDF مرة أخرى لاختيار المستلم.",
          ),
        );
        return;
      }
      try {
        await navigator.share({ files: [file], title: filename });
      } catch (error) {
        if (!active.current) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (
          error instanceof DOMException &&
          error.name === "NotAllowedError" &&
          !prepared.current
        ) {
          prepared.current = file;
          setReady(true);
          toast.info(l("PDF ready. Tap Share PDF again.", "ملف PDF جاهز. اضغط مشاركة PDF مجددًا."));
          return;
        }
        savePdf(file);
        toast.info(
          l(
            "File sharing unavailable. PDF downloaded for manual sending.",
            "المشاركة المباشرة غير متاحة. تم تنزيل PDF للإرسال يدويًا.",
          ),
        );
      }
      prepared.current = null;
      setReady(false);
    } catch {
      if (active.current)
        toast.error(l("Could not prepare the PDF. Try again.", "تعذّر تجهيز ملف PDF. حاول مجددًا."));
    } finally {
      lock.current = false;
      if (active.current) setBusy(null);
    }
  }

  return (
    <>
      <button
        type="button"
        title={l("A4 PDF file", "ملف PDF بحجم A4")}
        className={className}
        disabled={disabled || Boolean(busy)}
        onClick={() => void act("download")}
      >
        {busy === "download" ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <FileDown className="size-4" aria-hidden="true" />
        )}
        {busy === "download" ? l("Preparing…", "جارٍ التجهيز…") : l("Download PDF", "تنزيل PDF")}
      </button>
      <button
        type="button"
        title={l("A4 PDF file", "ملف PDF بحجم A4")}
        className={className}
        disabled={disabled || Boolean(busy)}
        onClick={() => void act("share")}
      >
        {busy === "share" ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <Share2 className="size-4" aria-hidden="true" />
        )}
        {busy === "share"
          ? l("Preparing…", "جارٍ التجهيز…")
          : ready
            ? l("Share ready PDF", "مشاركة PDF الجاهز")
            : l("Share PDF", "مشاركة PDF")}
      </button>
    </>
  );
}

export function InvoicePdfActions({
  invoice,
  settings,
  lang,
  docLang,
  disabled,
}: {
  invoice: Invoice;
  settings: BillingSettings;
  lang: Lang;
  docLang: Lang;
  disabled?: boolean;
}) {
  return (
    <PdfFileActions
      key={`${invoice.id}:${invoice.version}:${settings.version}:${docLang}`}
      lang={lang}
      disabled={disabled}
      filename={invoicePdfFilename(
        invoice.number,
        invoice.kind === "credit_note" ? "Credit-Note" : "Invoice",
      )}
      createPdf={async () => {
        const { createBillingInvoicePdfBlob } = await import("./billingInvoicePdf");
        return createBillingInvoicePdfBlob(invoice, settings, docLang);
      }}
    />
  );
}
