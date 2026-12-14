import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, Ban, CreditCard, Loader2, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import DashboardModal from "@/dashboard/components/DashboardModal";
import { BillingPrintRoot, InvoiceDocument } from "@/dashboard/components/billing/InvoiceDocument";
import {
  printBillingDocument,
  type PrintFormat,
} from "@/dashboard/components/billing/billingPrint";
import { ReturnDialog } from "@/dashboard/components/billing/ReturnDialog";
import { TenderEditor } from "@/dashboard/components/billing/TenderEditor";
import "@/dashboard/components/billing/billing.css";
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
      <div
        role="status"
        className="grid min-h-[320px] place-items-center text-sm text-muted-foreground"
      >
        <span className="flex items-center gap-2">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />{" "}
          {L("Loading…", "جارٍ التحميل…")}
        </span>
      </div>
    );
  }
  if (!invoice || !settings) {
    return (
      <div
        role="alert"
        className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      >
        {error}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-current px-3 py-1.5 text-xs font-semibold"
          >
            {L("Retry", "إعادة المحاولة")}
          </button>
          <Link
            href="/dashboard/invoices"
            className="rounded-lg border border-current px-3 py-1.5 text-xs font-semibold"
          >
            {L("All invoices", "كل الفواتير")}
          </Link>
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
        <button
          type="button"
          className="dashboard-button"
          onClick={() => printBillingDocument(format)}
        >
          <Printer className="size-3.5" aria-hidden="true" /> {L("Print", "طباعة")}
        </button>
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div
              role="radiogroup"
              aria-label={L("Format", "الشكل")}
              className="flex gap-1 rounded-lg border border-border bg-card p-1"
            >
              {(["a4", "receipt"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={format === value}
                  onClick={() => setFormat(value)}
                  className={`h-9 rounded-md px-3 text-xs font-semibold ${format === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {value === "a4" ? "A4" : L("Receipt 80mm", "إيصال 80mm")}
                </button>
              ))}
            </div>
            <div
              role="radiogroup"
              aria-label={L("Document language", "لغة المستند")}
              className="flex gap-1 rounded-lg border border-border bg-card p-1"
            >
              {(["ar", "en"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={docLang === value}
                  onClick={() => setDocLang(value)}
                  className={`h-9 rounded-md px-3 text-xs font-semibold ${docLang === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {value === "ar" ? "عربي" : "English"}
                </button>
              ))}
            </div>
          </div>
          <div className="billing-preview" style={{ maxHeight: "none" }}>
            <InvoiceDocument invoice={invoice} settings={settings} format={format} lang={docLang} />
          </div>
        </div>

        <aside className="grid content-start gap-3">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-foreground">{L("Summary", "الملخص")}</h2>
            <dl className="mt-3 grid gap-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{L("Total", "الإجمالي")}</dt>
                <dd className="font-semibold tabular-nums">{formatMoney(invoice.total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  {isInvoice ? L("Paid", "المدفوع") : L("Refunded", "المسترد")}
                </dt>
                <dd className="tabular-nums">{formatMoney(invoice.paidTotal)}</dd>
              </div>
              {isInvoice && invoice.creditedTotal > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{L("Credited", "المرتجع")}</dt>
                  <dd className="tabular-nums">−{formatMoney(invoice.creditedTotal)}</dd>
                </div>
              ) : null}
              {canPay ? (
                <div className="flex justify-between border-t border-border pt-2">
                  <dt className="font-semibold">{L("Balance due", "المتبقي")}</dt>
                  <dd className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                    {formatMoney(due)}
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>

          {invoice.orderId ? (
            <Link
              href={`/dashboard/orders/${invoice.orderId}`}
              className="dashboard-button justify-center"
            >
              {L("Open order", "فتح الطلب")}{" "}
              {invoice.orderNumber ? <span dir="ltr">#{invoice.orderNumber}</span> : null}
            </Link>
          ) : null}
          {invoice.originalInvoiceId ? (
            <Link
              href={`/dashboard/invoices/${invoice.originalInvoiceId}`}
              className="dashboard-button justify-center"
            >
              {L("Original invoice", "الفاتورة الأصلية")}{" "}
              <span dir="ltr">{invoice.originalNumber}</span>
            </Link>
          ) : null}

          {invoice.creditNotes.length ? (
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground">
                {L("Credit notes", "الإشعارات الدائنة")}
              </h2>
              <ul className="mt-2 grid gap-1 text-sm">
                {invoice.creditNotes.map((note) => (
                  <li key={note.id} className="flex justify-between gap-2">
                    <Link
                      href={`/dashboard/invoices/${note.id}`}
                      className="underline-offset-4 hover:underline"
                      dir="ltr"
                    >
                      {note.number}
                    </Link>
                    <span className="tabular-nums">−{formatMoney(note.total)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {invoice.payments.length ? (
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground">{L("Payments", "الدفعات")}</h2>
              <ul className="mt-2 grid gap-2 text-sm">
                {invoice.payments.map((payment) => (
                  <li key={payment.id} className="flex justify-between gap-2">
                    <span className="text-muted-foreground">
                      {payment.kind === "change"
                        ? L("Change", "باقي")
                        : payment.kind === "refund"
                          ? L("Refund", "استرداد")
                          : ""}{" "}
                      {METHOD_LABELS[payment.method]?.[lang]}
                      <span className="block text-[11px]">
                        {formatDateTime(payment.createdAt, lang)}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {formatMoney(payment.amount, payment.currency)}
                    </span>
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
        <label className="grid gap-1.5 text-sm font-medium text-foreground">
          {ar ? "السبب" : "Reason"}
          <input
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            className="h-11 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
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
