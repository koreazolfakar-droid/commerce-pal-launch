import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation } from "wouter";
import { Ban, ChevronRight, Info, Loader2, Printer, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { customerNameLabel } from "@/dashboard/lib/orderLabels";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import Dialog from "@/dashboard/components/page/Dialog";
import RecordPage, { RecordCard, RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import InvoiceStatusPill from "@/dashboard/components/billing/InvoiceStatusPill";
import { BillingPrintRoot, InvoiceDocument } from "@/dashboard/components/billing/InvoiceDocument";
import {
  printBillingDocument,
  type PrintFormat,
} from "@/dashboard/components/billing/billingPrint";
import { ReturnDialog } from "@/dashboard/components/billing/ReturnDialog";
import { TenderEditor } from "@/dashboard/components/billing/TenderEditor";
import "@/dashboard/components/billing/billing.css";
import "@/dashboard/styles/order-detail.css";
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
import { formatMoney, METHOD_LABELS } from "@/dashboard/lib/billingFormat";
import { formatDateTime } from "@/dashboard/lib/format";
import { roundMoney, summarizeTenders, type PosTender } from "@/dashboard/lib/posCart";

export default function InvoiceDetailPage({ id }: { id: string }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [, navigate] = useLocation();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  useDashboardRecordLabel(invoice?.number);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<PrintFormat>("a4");
  const [docLang, setDocLang] = useState<"en" | "ar">(lang);
  const [dialog, setDialog] = useState<null | "return" | "pay" | "void">(null);

  const version = useRef(0);

  const load = useCallback(async () => {
    // A link leads from one invoice to another: a late answer must not bring back the first.
    const request = ++version.current;
    setLoading(true);
    setError("");
    setInvoice((current) => (current?.id === id ? current : null));
    try {
      const [nextInvoice, nextSettings] = await Promise.all([getInvoice(id), getBillingSettings()]);
      if (request !== version.current) return;
      if (!nextInvoice) throw new Error(ar ? "الفاتورة غير موجودة." : "Invoice not found.");
      setInvoice(nextInvoice);
      setSettings(nextSettings);
    } catch (cause) {
      if (request === version.current) setError(billingErrorMessage(cause, lang));
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, [id, lang, ar]);

  useEffect(() => {
    void load();
    return () => {
      version.current += 1;
    };
  }, [load]);
  useEffect(() => setDialog(null), [id]);

  const frame = {
    title: invoice ? <bdi dir="ltr">{invoice.number}</bdi> : L("Invoice", "فاتورة"),
    onBack: () => navigate(dashboardListHref("/dashboard/invoices")),
    backLabel: L("All invoices", "كل الفواتير"),
  };
  if (loading && !invoice) {
    return (
      <RecordPage {...frame} busy>
        <RecordSkeleton label={L("Loading…", "جارٍ التحميل…")} />
      </RecordPage>
    );
  }
  if (!invoice || !settings) {
    return (
      <RecordPage {...frame}>
        <div role="alert" className="sc-box sc-empty">
          <div>
            <h2 className="sc-side-title">
              {L("This invoice could not be opened", "تعذّر فتح هذه الفاتورة")}
            </h2>
            <p>{error}</p>
          </div>
          <div className="sc-side-row">
            <button type="button" onClick={frame.onBack} className="sc-btn">
              {frame.backLabel}
            </button>
            <button type="button" onClick={() => void load()} className="sc-btn is-primary">
              <RefreshCw aria-hidden="true" /> {L("Retry", "إعادة المحاولة")}
            </button>
          </div>
        </div>
      </RecordPage>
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
  const money = (value: number) => formatMoney(value, invoice.currency);
  const units = invoice.lines.reduce((sum, line) => sum + line.quantity, 0);
  const kindName = isInvoice ? L("Invoice", "فاتورة") : L("Credit note", "إشعار دائن");

  return (
    <RecordPage
      {...frame}
      busy={loading}
      pills={<InvoiceStatusPill status={invoice.status} lang={lang} />}
      meta={`${kindName} · ${formatDateTime(invoice.issuedAt, lang)}`}
      menuLabel={L("More invoice actions", "إجراءات أكثر للفاتورة")}
      menu={[
        canPay &&
          canReturn && {
            key: "return",
            label: L("Return items", "إرجاع أصناف"),
            icon: RotateCcw,
            onSelect: () => setDialog("return"),
          },
        canVoid && {
          key: "void",
          label: L("Void", "إلغاء"),
          icon: Ban,
          danger: true,
          onSelect: () => setDialog("void"),
        },
      ]}
      actions={
        <>
          {canReturn && !canPay ? (
            <button type="button" className="sc-btn" onClick={() => setDialog("return")}>
              <RotateCcw aria-hidden="true" /> {L("Return items", "إرجاع أصناف")}
            </button>
          ) : null}
          <button
            type="button"
            className={`sc-btn${canPay ? "" : " is-primary"}`}
            onClick={() => printBillingDocument(format)}
          >
            <Printer aria-hidden="true" /> {L("Print", "طباعة")}
          </button>
          {canPay ? (
            <button type="button" className="sc-btn is-primary" onClick={() => setDialog("pay")}>
              {L("Record payment", "تسجيل دفعة")}
            </button>
          ) : null}
        </>
      }
    >
      {error ? (
        <div className="sc-notice" role="alert">
          <span className="grow">{error}</span>
          <button type="button" className="sc-link" onClick={() => void load()}>
            {L("Retry", "إعادة المحاولة")}
          </button>
        </div>
      ) : null}
      {invoice.reason ? (
        <div className="sc-notice" data-tone="neutral">
          <Info aria-hidden="true" />
          <span className="grow">
            {L("Reason", "السبب")}: <bdi>{invoice.reason}</bdi>
          </span>
        </div>
      ) : null}

      <div className="sc-od-grid">
        <RecordCard
          title={L("Items", "الأصناف")}
          aside={
            <span className="sc-muted">
              {ar
                ? `${units} ${units === 1 ? "قطعة" : "قطع"}`
                : `${units} ${units === 1 ? "unit" : "units"}`}
            </span>
          }
          flush
        >
          <ul className="sc-od-lines">
            {invoice.lines.map((line) => (
              <li key={line.id}>
                <div className="sc-od-line is-plain">
                  <div className="grow">
                    <span className="sc-od-line-title" dir="auto">
                      {line.title}
                    </span>
                    <span className="sc-sub-line">
                      {[
                        shownVariantTitle(line.variantTitle) ? line.variantTitle : "",
                        line.sku ? `SKU ${line.sku}` : "",
                        ...line.serials,
                      ]
                        .filter(Boolean)
                        .map((fact, index) => (
                          <Fragment key={index}>
                            {index ? " · " : null}
                            <bdi>{fact}</bdi>
                          </Fragment>
                        ))}
                    </span>
                    {line.returnedQuantity > 0 ? (
                      <span className="sc-sub-line sc-bad">
                        {L("Returned", "رجع")} {line.returnedQuantity} {L("of", "من")}{" "}
                        {line.quantity}
                      </span>
                    ) : null}
                  </div>
                  <bdi dir="ltr" className="sc-od-line-unit">
                    {line.quantity} × {money(line.unitPrice)}
                  </bdi>
                  <bdi dir="ltr" className="sc-od-line-total">
                    {money(line.lineTotal)}
                  </bdi>
                </div>
              </li>
            ))}
          </ul>
          <div className="sc-od-totals">
            <dl className="sc-sums">
              <div>
                <dt>{L("Subtotal", "المجموع الفرعي")}</dt>
                <dd>{money(invoice.subtotal)}</dd>
              </div>
              {invoice.discountTotal > 0 ? (
                <div>
                  <dt>{L("Discount", "الخصم")}</dt>
                  <dd>
                    <bdi dir="ltr">−{money(invoice.discountTotal)}</bdi>
                  </dd>
                </div>
              ) : null}
              {invoice.shippingTotal > 0 ? (
                <div>
                  <dt>{L("Delivery", "التوصيل")}</dt>
                  <dd>{money(invoice.shippingTotal)}</dd>
                </div>
              ) : null}
              {invoice.taxTotal > 0 ? (
                <div>
                  <dt>
                    {invoice.taxLabel || L("Tax", "الضريبة")} <bdi>{invoice.taxRate}%</bdi>
                    {invoice.taxInclusive ? L(" (included)", " (ضمن السعر)") : ""}
                  </dt>
                  <dd>{money(invoice.taxTotal)}</dd>
                </div>
              ) : null}
              <div className="is-total">
                <dt>{L("Total", "الإجمالي")}</dt>
                <dd>{money(invoice.total)}</dd>
              </div>
            </dl>
          </div>
        </RecordCard>

        <div className="sc-od-col">
          <RecordCard title={L("Summary", "الملخص")}>
            <dl className="sc-sums is-plain">
              <div>
                <dt>{L("Customer", "الزبون")}</dt>
                <dd>
                  <bdi>{customerNameLabel(invoice.customerName, lang)}</bdi>
                </dd>
              </div>
              <div>
                <dt>{L("Channel", "القناة")}</dt>
                <dd>
                  {invoice.channel === "pos" ? L("Register", "الصندوق") : L("Website", "الموقع")}
                </dd>
              </div>
              <div>
                <dt>{isInvoice ? L("Paid", "المدفوع") : L("Refunded", "المسترد")}</dt>
                <dd>{money(invoice.paidTotal)}</dd>
              </div>
              {isInvoice && invoice.creditedTotal > 0 ? (
                <div>
                  <dt>{L("Credited", "المرتجع")}</dt>
                  <dd>
                    <bdi dir="ltr">−{money(invoice.creditedTotal)}</bdi>
                  </dd>
                </div>
              ) : null}
              {canPay ? (
                <div className="is-total si-due">
                  <dt>{L("Balance due", "المتبقي")}</dt>
                  <dd>{money(due)}</dd>
                </div>
              ) : null}
            </dl>
          </RecordCard>

          {invoice.payments.length ? (
            <RecordCard title={L("Payments", "الدفعات")}>
              <ul className="si-ledger">
                {invoice.payments.map((payment) => (
                  <li key={payment.id}>
                    <span className="grow">
                      <span className="sc-strong">
                        {payment.kind === "change"
                          ? `${L("Change", "باقي")} · `
                          : payment.kind === "refund"
                            ? `${L("Refund", "استرداد")} · `
                            : ""}
                        {METHOD_LABELS[payment.method]?.[lang] ?? payment.method}
                      </span>
                      <span className="sc-sub-line">
                        {formatDateTime(payment.createdAt, lang)}
                        {payment.reference ? (
                          <>
                            {" · "}
                            <bdi>{payment.reference}</bdi>
                          </>
                        ) : null}
                      </span>
                    </span>
                    <span className="sc-strong">
                      {formatMoney(payment.amount, payment.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </RecordCard>
          ) : null}

          {invoice.orderId || invoice.originalInvoiceId ? (
            <RecordCard title={L("Linked", "مرتبط")}>
              <div className="si-links">
                {invoice.orderId ? (
                  <Link href={`/dashboard/orders/${invoice.orderId}`}>
                    {L("Open order", "فتح الطلب")}{" "}
                    {invoice.orderNumber ? <bdi dir="ltr">#{invoice.orderNumber}</bdi> : null}
                    <ChevronRight className="dashboard-directional" aria-hidden="true" />
                  </Link>
                ) : null}
                {invoice.originalInvoiceId ? (
                  <Link href={`/dashboard/invoices/${invoice.originalInvoiceId}`}>
                    {L("Original invoice", "الفاتورة الأصلية")}{" "}
                    <bdi dir="ltr">{invoice.originalNumber}</bdi>
                    <ChevronRight className="dashboard-directional" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            </RecordCard>
          ) : null}

          {invoice.creditNotes.length ? (
            <RecordCard title={L("Credit notes", "الإشعارات الدائنة")}>
              <div className="si-links">
                {invoice.creditNotes.map((note) => (
                  <Link key={note.id} href={`/dashboard/invoices/${note.id}`}>
                    <bdi dir="ltr">{note.number}</bdi>
                    <strong className="sc-strong" dir="ltr">
                      −{money(note.total)}
                    </strong>
                    <ChevronRight className="dashboard-directional" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </RecordCard>
          ) : null}
        </div>

        <section className="sc-box sc-od-card" aria-label={L("Document preview", "معاينة المستند")}>
          <div className="sc-od-card-head si-preview-head">
            <h2>{L("Preview", "المعاينة")}</h2>
            <div className="sc-chips">
              <div role="radiogroup" aria-label={L("Format", "الشكل")} className="sc-seg">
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
                className="sc-seg"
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
    </RecordPage>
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
    <Dialog
      title={ar ? "تسجيل دفعة" : "Record payment"}
      subtitle={<bdi dir="ltr">{invoice.number}</bdi>}
      busy={busy}
      typed={tenders.length > 0}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="sc-btn is-tall">
            {ar ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={busy || !tenders.length || tooMuch}
            onClick={() => void save()}
            className="sc-btn is-tall is-primary"
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? "حفظ الدفعة" : "Save payment"}
          </button>
        </>
      }
    >
      <TenderEditor
        amountDue={due}
        settings={settings}
        tenders={tenders}
        onChange={setTenders}
        mode="exact"
        lang={lang}
      />
    </Dialog>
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
  const formId = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title={ar ? "إلغاء الفاتورة" : "Void invoice"}
      subtitle={ar ? "يبقى الرقم محفوظًا ومعلّمًا كملغى." : "The number is kept and marked void."}
      busy={busy}
      typed={Boolean(reason)}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="sc-btn is-tall">
            {ar ? "رجوع" : "Back"}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={busy || reason.trim().length < 2}
            className="sc-btn is-tall is-danger"
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? "إلغاء الفاتورة" : "Void invoice"}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || reason.trim().length < 2) return;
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
        <label className="sc-od-field">
          <span>{ar ? "السبب" : "Reason"}</span>
          <input
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
          />
        </label>
      </form>
    </Dialog>
  );
}
