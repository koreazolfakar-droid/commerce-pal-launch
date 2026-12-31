import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, Ban, CreditCard, Loader2, Printer, RotateCcw } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import DashboardModal from "@/dashboard/components/DashboardModal";
import { BillingPrintRoot, InvoiceDocument } from "@/dashboard/components/billing/InvoiceDocument";
import {
  printBillingDocument,
  type PrintFormat,
} from "@/dashboard/components/billing/billingPrint";
import { InvoicePdfActions } from "@/dashboard/components/billing/PdfFileActions";
import { ReturnDialog } from "@/dashboard/components/billing/ReturnDialog";
import { TenderEditor } from "@/dashboard/components/billing/TenderEditor";
import "@/dashboard/components/billing/billing.css";
import "@/dashboard/styles/sales-invoices.css";
import {
  billingErrorMessage,
  getBillingSettings,
  getInvoice,
  recordInvoicePayment,
  voidInvoice,
  type BillingSettings,
  type Invoice,
} from "@/dashboard/data/billing";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime, formatMoney, METHOD_LABELS } from "@/dashboard/lib/billingFormat";
import { roundMoney, summarizeTenders, type PosTender } from "@/dashboard/lib/posCart";
import { InvoiceStatusBadge } from "./InvoicesPage";

export default function InvoiceDetailPage({ id }: { id: string }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  useDashboardRecordLabel(invoice?.number);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<PrintFormat>("a4");
  const [docLang, setDocLang] = useState<"en" | "ar">(lang);
  const [dialog, setDialog] = useState<null | "return" | "pay" | "void">(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextInvoice, nextSettings] = await Promise.all([getInvoice(id), getBillingSettings()]);
      if (!nextInvoice) throw new Error(ar ? "الفاتورة غير موجودة." : "Invoice not found.");
      setInvoice(nextInvoice);
      setSettings(nextSettings);
    } catch (cause) {
      setError(billingErrorMessage(cause, lang));
    } finally {
      setLoading(false);
    }
  }, [id, lang, ar]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !invoice) {
    return (
      <div role="status" className="si-state">
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />{" "}
          {L("Loading…", "جارٍ التحميل…")}
        </span>
      </div>
    );
  }
  if (!invoice || !settings) {
    return (
      <div role="alert" className="si-state si-side">
        <div>
          <h2>{L("This invoice could not be opened", "تعذّر فتح هذه الفاتورة")}</h2>
          <p>{error}</p>
          <div className="si-state-actions">
            <button type="button" onClick={() => void load()} className="si-toolbar-button">
              {L("Retry", "إعادة المحاولة")}
            </button>
            <Link href="/dashboard/invoices" className="si-toolbar-button">
              {L("All invoices", "كل الفواتير")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isInvoice = invoice.kind === "invoice";
  const canReturn =
    isInvoice &&
    ["paid", "partial"].includes(invoice.status) &&
    invoice.lines.some((l) => l.returnedQuantity < l.quantity);
  const canPay = isInvoice && ["unpaid", "partial"].includes(invoice.status);
  const canVoid =
    isInvoice &&
    settings.canEdit &&
    invoice.channel === "web" &&
    invoice.paidTotal === 0 &&
    invoice.status !== "void";
  const due = roundMoney(invoice.total - invoice.paidTotal);

  return (
    <div>
      <PageHeader
        eyebrow={L("Sales / Invoices", "المبيعات / الفواتير")}
        title={invoice.number}
        description={`${isInvoice ? L("Invoice", "فاتورة") : L("Credit note", "إشعار دائن")} · ${formatDateTime(invoice.issuedAt, lang)}`}
        badge={<InvoiceStatusBadge status={invoice.status} lang={lang} />}
      >
        <Link href="/dashboard/invoices" className="dashboard-button">
          <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />{" "}
          {L("Invoices", "الفواتير")}
        </Link>
        {canPay ? (
          <button
            type="button"
            className="dashboard-button dashboard-button-primary"
            onClick={() => setDialog("pay")}
          >
            <CreditCard className="size-3.5" aria-hidden="true" />{" "}
            {L("Record payment", "تسجيل دفعة")}
          </button>
        ) : null}
        {canReturn ? (
          <button type="button" className="dashboard-button" onClick={() => setDialog("return")}>
            <RotateCcw className="size-3.5" aria-hidden="true" /> {L("Return items", "إرجاع أصناف")}
          </button>
        ) : null}
        {canVoid ? (
          <button type="button" className="dashboard-button" onClick={() => setDialog("void")}>
            <Ban className="size-3.5" aria-hidden="true" /> {L("Void", "إلغاء")}
          </button>
        ) : null}
        <InvoicePdfActions
          invoice={invoice}
          settings={settings}
          lang={lang}
          docLang={docLang}
          disabled={loading || Boolean(error) || invoice.id !== id}
        />
        <button
          type="button"
          className="dashboard-button"
          onClick={() => printBillingDocument(format)}
        >
          <Printer className="size-3.5" aria-hidden="true" /> {L("Print", "طباعة")}
        </button>
      </PageHeader>

      <div className="si-detail">
        <section className="si-preview" aria-label={L("Document preview", "معاينة المستند")}>
          <div className="si-preview-bar">
            <h2>{L("Preview", "المعاينة")}</h2>
            <div className="si-preview-controls">
              <div role="radiogroup" aria-label={L("Format", "الشكل")} className="si-seg">
                {(["a4", "receipt"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={format === value}
                    onClick={() => setFormat(value)}
                  >
                    {value === "a4" ? "A4" : L("Receipt 80mm", "إيصال 80mm")}
                  </button>
                ))}
              </div>
              <div
                role="radiogroup"
                aria-label={L("Document language", "لغة المستند")}
                className="si-seg"
              >
                {(["ar", "en"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={docLang === value}
                    onClick={() => setDocLang(value)}
                  >
                    {value === "ar" ? "عربي" : "English"}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <DocumentPreview format={format}>
            <InvoiceDocument invoice={invoice} settings={settings} format={format} lang={docLang} />
          </DocumentPreview>
        </section>

        <aside className="si-side">
          <section>
            <h2>{L("Summary", "الملخص")}</h2>
            <dl className="si-dl">
              <div>
                <dt>{L("Customer", "الزبون")}</dt>
                <dd>
                  {invoice.customerName === "Walk-in customer" && ar
                    ? "زبون مباشر"
                    : invoice.customerName}
                </dd>
              </div>
              <div>
                <dt>{L("Channel", "القناة")}</dt>
                <dd>
                  {invoice.channel === "pos" ? L("Register", "الصندوق") : L("Website", "الموقع")}
                </dd>
              </div>
              <div className="is-total">
                <dt>{L("Total", "الإجمالي")}</dt>
                <dd className="si-num">{formatMoney(invoice.total)}</dd>
              </div>
              <div>
                <dt>{isInvoice ? L("Paid", "المدفوع") : L("Refunded", "المسترد")}</dt>
                <dd className="si-num">{formatMoney(invoice.paidTotal)}</dd>
              </div>
              {isInvoice && invoice.creditedTotal > 0 ? (
                <div>
                  <dt>{L("Credited", "المرتجع")}</dt>
                  <dd className="si-num">−{formatMoney(invoice.creditedTotal)}</dd>
                </div>
              ) : null}
              {canPay ? (
                <div className="is-total is-due">
                  <dt>{L("Balance due", "المتبقي")}</dt>
                  <dd className="si-num">{formatMoney(due)}</dd>
                </div>
              ) : null}
            </dl>
          </section>

          {invoice.orderId || invoice.originalInvoiceId ? (
            <section>
              <h2>{L("Linked", "مرتبط")}</h2>
              <div className="si-side-links">
                {invoice.orderId ? (
                  <Link href={`/dashboard/orders/${invoice.orderId}`} className="si-side-link">
                    {L("Open order", "فتح الطلب")}{" "}
                    {invoice.orderNumber ? (
                      <span className="si-num" dir="ltr">
                        #{invoice.orderNumber}
                      </span>
                    ) : null}
                  </Link>
                ) : null}
                {invoice.originalInvoiceId ? (
                  <Link
                    href={`/dashboard/invoices/${invoice.originalInvoiceId}`}
                    className="si-side-link"
                  >
                    {L("Original invoice", "الفاتورة الأصلية")}{" "}
                    <span className="si-num" dir="ltr">
                      {invoice.originalNumber}
                    </span>
                  </Link>
                ) : null}
              </div>
            </section>
          ) : null}

          {invoice.creditNotes.length ? (
            <section>
              <h2>{L("Credit notes", "الإشعارات الدائنة")}</h2>
              <ul className="si-ledger">
                {invoice.creditNotes.map((note) => (
                  <li key={note.id}>
                    <Link
                      href={`/dashboard/invoices/${note.id}`}
                      className="si-link si-num"
                      dir="ltr"
                    >
                      {note.number}
                    </Link>
                    <span className="si-num">−{formatMoney(note.total)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {invoice.payments.length ? (
            <section>
              <h2>{L("Payments", "الدفعات")}</h2>
              <ul className="si-ledger">
                {invoice.payments.map((payment) => (
                  <li key={payment.id}>
                    <span className="min-w-0">
                      {payment.kind === "change"
                        ? L("Change", "باقي")
                        : payment.kind === "refund"
                          ? L("Refund", "استرداد")
                          : ""}{" "}
                      {METHOD_LABELS[payment.method]?.[lang]}
                      <span className="si-sub si-num">
                        {formatDateTime(payment.createdAt, lang)}
                      </span>
                    </span>
                    <span className="si-num">{formatMoney(payment.amount, payment.currency)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>

      <BillingPrintRoot>
        <InvoiceDocument invoice={invoice} settings={settings} format={format} lang={docLang} />
      </BillingPrintRoot>

      {dialog === "return" ? (
        <ReturnDialog
          invoice={invoice}
          settings={settings}
          shiftId={null}
          lang={lang}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            void load();
          }}
        />
      ) : null}
      {dialog === "pay" ? (
        <PaymentDialog
          invoice={invoice}
          settings={settings}
          lang={lang}
          due={due}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            setInvoice(next);
            setDialog(null);
          }}
        />
      ) : null}
      {dialog === "void" ? (
        <VoidDialog
          invoice={invoice}
          lang={lang}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            setInvoice(next);
            setDialog(null);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * On-screen frame for the invoice. On phones the A4 page keeps its paper
 * layout width (see sales-invoices.css) and is zoomed down to fit the frame,
 * like a PDF viewer, instead of scrolling sideways. Printing is not affected:
 * it renders a separate copy through BillingPrintRoot.
 */
function DocumentPreview({ format, children }: { format: PrintFormat; children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let lastWidth = -1;
    const fit = () => {
      const width = frame.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      frame.style.setProperty("--si-page-zoom", "1");
      const page = frame.querySelector<HTMLElement>(".billing-doc--a4");
      if (!page) return;
      const style = getComputedStyle(frame);
      const available = width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const natural = page.getBoundingClientRect().width;
      if (available > 0 && natural > available + 1) {
        frame.style.setProperty(
          "--si-page-zoom",
          (Math.floor((available / natural) * 1000) / 1000).toString(),
        );
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [format]);
  return (
    <div ref={frameRef} className="billing-preview" style={{ maxHeight: "none" }}>
      {children}
    </div>
  );
}

function PaymentDialog({
  invoice,
  settings,
  lang,
  due,
  onClose,
  onSaved,
}: {
  invoice: Invoice;
  settings: BillingSettings;
  lang: "en" | "ar";
  due: number;
  onClose: () => void;
  onSaved: (invoice: Invoice) => void;
}) {
  const ar = lang === "ar";
  const [tenders, setTenders] = useState<PosTender[]>([]);
  const [busy, setBusy] = useState(false);
  const summary = summarizeTenders(tenders, due, settings);
  const tooMuch = summary.paid > due + summary.tolerance;

  const save = async () => {
    setBusy(true);
    try {
      const next = await recordInvoicePayment(
        invoice.id,
        tenders.map((tender) => ({
          method: tender.method,
          currency: tender.currency,
          amount: roundMoney(tender.amount),
          reference: tender.reference || null,
        })),
        null,
      );
      toast.success(ar ? "سُجّلت الدفعة." : "Payment recorded.");
      onSaved(next);
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardModal
      title={ar ? "تسجيل دفعة" : "Record payment"}
      subtitle={invoice.number}
      onClose={onClose}
      size="lg"
    >
      <div className="grid gap-4">
        <TenderEditor
          amountDue={due}
          settings={settings}
          tenders={tenders}
          onChange={setTenders}
          mode="exact"
          lang={lang}
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="dashboard-button h-11">
            {ar ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={busy || !tenders.length || tooMuch}
            onClick={() => void save()}
            className="dashboard-button dashboard-button-primary h-11"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {ar ? "حفظ الدفعة" : "Save payment"}
          </button>
        </div>
      </div>
    </DashboardModal>
  );
}

function VoidDialog({
  invoice,
  lang,
  onClose,
  onSaved,
}: {
  invoice: Invoice;
  lang: "en" | "ar";
  onClose: () => void;
  onSaved: (invoice: Invoice) => void;
}) {
  const ar = lang === "ar";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <DashboardModal
      title={ar ? "إلغاء الفاتورة" : "Void invoice"}
      subtitle={ar ? "يبقى الرقم محفوظًا ومعلّمًا كملغى." : "The number is kept and marked void."}
      onClose={onClose}
    >
      <form
        className="grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          try {
            onSaved(await voidInvoice(invoice.id, reason));
            toast.success(ar ? "أُلغيت الفاتورة." : "Invoice voided.");
          } catch (error) {
            toast.error(billingErrorMessage(error, lang));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="si-field">
          {ar ? "السبب" : "Reason"}
          <input
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            className="si-input"
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="dashboard-button h-11">
            {ar ? "رجوع" : "Back"}
          </button>
          <button
            type="submit"
            disabled={busy || reason.trim().length < 2}
            className="dashboard-button h-11 border-rose-300 text-rose-700"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {ar ? "إلغاء الفاتورة" : "Void invoice"}
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}
