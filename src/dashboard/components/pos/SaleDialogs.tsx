import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Loader2, Printer, Receipt } from "lucide-react";
import { Link } from "wouter";
import { toast } from "@/dashboard/lib/toast";
import Dialog from "@/dashboard/components/page/Dialog";
import { BillingPrintRoot, InvoiceDocument } from "@/dashboard/components/billing/InvoiceDocument";
import {
  printBillingDocument,
  type PrintFormat,
} from "@/dashboard/components/billing/billingPrint";
import { TenderEditor } from "@/dashboard/components/billing/TenderEditor";
import {
  billingErrorMessage,
  createPosSale,
  newIdempotencyKey,
  type BillingSettings,
  type Invoice,
} from "@/dashboard/data/billing";
import { formatMoney, formatNumber, parseAmount } from "@/dashboard/lib/billingFormat";
import { discountAmount, fromUsd, summarizeTenders, type PosTender } from "@/dashboard/lib/posCart";
import { PosField, PosSegments, type PosLang } from "./parts";
import type { PosPayMethod } from "./Ticket";

export function DiscountDialog({
  lang,
  title,
  base,
  current,
  limit,
  onClose,
  onApply,
}: {
  lang: PosLang;
  /** The line's name; nothing for the whole cart. */
  title?: string;
  base: number;
  current: number;
  /** The cashier's limit in percent; null for an admin. */
  limit: number | null;
  onClose: () => void;
  onApply: (amount: number) => void;
}) {
  const ar = lang === "ar";
  const [mode, setMode] = useState<"percent" | "amount">(current > 0 ? "amount" : "percent");
  const [value, setValue] = useState(current > 0 ? String(current) : "");
  const amount = discountAmount(base, parseAmount(value || "0"), mode);
  const percent = base > 0 ? (amount / base) * 100 : 0;
  const over = limit !== null && percent > limit + 0.001;

  return (
    <Dialog
      title={ar ? "خصم" : "Discount"}
      subtitle={
        <>
          {title ? <bdi>{title}</bdi> : ar ? "كل السلة" : "Whole cart"} · {formatMoney(base)}
          {limit === null ? null : ar ? ` · الحد للكاشير ${limit}%` : ` · cashier limit ${limit}%`}
        </>
      }
      typed={value !== (current > 0 ? String(current) : "")}
      onClose={onClose}
      footer={
        <>
          {current > 0 ? (
            <button type="button" onClick={() => onApply(0)} className="sc-btn is-tall me-auto">
              {ar ? "إزالة الخصم" : "Remove discount"}
            </button>
          ) : null}
          <button type="submit" form="pos-discount" className="sc-btn is-tall is-primary">
            {ar ? "تطبيق" : "Apply"}
          </button>
        </>
      }
    >
      <form
        id="pos-discount"
        className="grid gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          onApply(amount);
        }}
      >
        <PosSegments
          label={ar ? "نوع الخصم" : "Discount type"}
          value={mode}
          onChange={setMode}
          options={[
            { value: "percent", label: "%" },
            { value: "amount", label: "USD" },
          ]}
        />
        <PosField
          label={ar ? "قيمة الخصم" : "Discount value"}
          suffix={mode === "percent" ? "%" : "USD"}
          hint={
            <p className={over ? "sc-bad text-xs" : "sc-muted"}>
              {ar ? "الخصم" : "Discount"} {formatMoney(amount)}{" "}
              <bdi dir="ltr">({formatNumber(percent, 1)}%)</bdi>
              {over ? (ar ? " · بدّه موافقة المدير" : " · needs an admin") : null}
            </p>
          }
        >
          <input
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={value}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setValue(event.target.value)}
            className="sc-field-input"
            dir="ltr"
          />
        </PosField>
        <div className="sc-pos-presets">
          {[5, 10, 15, 20].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setMode("percent");
                setValue(String(preset));
              }}
              className="sc-btn is-tall"
            >
              {preset}%
            </button>
          ))}
        </div>
      </form>
    </Dialog>
  );
}

export function CheckoutDialog({
  lang,
  settings,
  total,
  method,
  onClose,
  buildPayload,
  onDone,
  onPricingChanged,
}: {
  lang: PosLang;
  settings: BillingSettings;
  total: number;
  /** The way to pay that is chosen first. */
  method: PosPayMethod;
  onClose: () => void;
  buildPayload: (
    tenders: PosTender[],
    changeCurrency: string,
    key: string,
  ) => Record<string, unknown>;
  onDone: (invoice: Invoice) => void;
  onPricingChanged: () => void;
}) {
  const ar = lang === "ar";
  const [tenders, setTenders] = useState<PosTender[]>([]);
  const [changeCurrency, setChangeCurrency] = useState("USD");
  const [busy, setBusy] = useState(false);
  // One key per checkout: retrying after a lost response never charges twice.
  const keyRef = useRef(newIdempotencyKey("pos"));
  const summary = summarizeTenders(tenders, total, settings);
  const ready = summary.complete && (total === 0 || tenders.length > 0);

  const complete = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const invoice = await createPosSale(buildPayload(tenders, changeCurrency, keyRef.current));
      onDone(invoice);
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
      if (/pricing_changed/.test(String((error as Error)?.message))) {
        onPricingChanged();
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  // F9 or Ctrl+Enter completes the sale from anywhere in the window.
  const completeRef = useRef(complete);
  completeRef.current = complete;
  const onKey = useCallback((event: KeyboardEvent) => {
    if (event.key !== "F9" && !(event.key === "Enter" && (event.ctrlKey || event.metaKey))) return;
    event.preventDefault();
    if (!event.repeat) void completeRef.current();
  }, []);
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  return (
    <Dialog
      wide
      title={ar ? "الدفع" : "Payment"}
      busy={busy}
      typed={tenders.length > 0}
      onClose={onClose}
      footer={
        <button
          type="button"
          disabled={!ready || busy}
          onClick={() => void complete()}
          className="sc-btn is-primary sc-pos-complete"
          data-testid="pos-complete"
        >
          {busy ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <Receipt aria-hidden="true" />
          )}
          {ar ? "إتمام البيع" : "Complete sale"}
          <kbd>F9</kbd>
        </button>
      }
    >
      <div className="grid gap-3.5">
        <TenderEditor
          amountDue={total}
          settings={settings}
          tenders={tenders}
          onChange={setTenders}
          mode="sale"
          lang={lang}
          initialOption={method}
        />
        {summary.change > 0 ? (
          <div className="sc-pos-change">
            <span>{ar ? "أعطِ الباقي بـ" : "Give change in"}</span>
            <PosSegments
              label={ar ? "عملة الباقي" : "Change currency"}
              value={changeCurrency}
              onChange={setChangeCurrency}
              options={["USD", settings.secondaryCurrency].map((currency) => ({
                value: currency,
                label:
                  currency === "USD"
                    ? formatMoney(summary.change)
                    : formatMoney(
                        fromUsd(summary.change, settings.exchangeRate, settings.secondaryRounding),
                        currency,
                      ),
              }))}
            />
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

export function ReceiptDialog({
  invoice,
  settings,
  lang,
  onClose,
}: {
  invoice: Invoice;
  settings: BillingSettings;
  lang: PosLang;
  onClose: () => void;
}) {
  const ar = lang === "ar";
  const [docLang, setDocLang] = useState<PosLang>(lang);
  const [format, setFormat] = useState<PrintFormat>("receipt");
  const change = invoice.payments.find((payment) => payment.kind === "change");
  const doneRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    doneRef.current?.focus();
  }, []);

  return (
    <Dialog
      wide
      title={
        invoice.kind === "credit_note"
          ? ar
            ? "صدر إشعار دائن"
            : "Credit note issued"
          : ar
            ? "تمت عملية البيع"
            : "Sale complete"
      }
      subtitle={<bdi dir="ltr">{invoice.number}</bdi>}
      onClose={onClose}
      footer={
        <>
          <Link
            href={`/dashboard/invoices/${invoice.id}`}
            className="sc-btn is-tall is-ghost me-auto"
          >
            <FileText aria-hidden="true" /> {ar ? "فتح الفاتورة" : "Open invoice"}
          </Link>
          <button
            type="button"
            className="sc-btn is-tall"
            onClick={() => printBillingDocument(format)}
          >
            <Printer aria-hidden="true" /> {ar ? "طباعة" : "Print"}
          </button>
          <button
            ref={doneRef}
            type="button"
            className="sc-btn is-tall is-primary"
            onClick={onClose}
          >
            {ar ? "بيع جديد" : "New sale"}
          </button>
        </>
      }
    >
      <div className="grid gap-3.5">
        {change ? (
          <div className="sc-pos-change-due" role="status">
            <span>{ar ? "الباقي للزبون" : "Change due"}</span>
            <strong data-testid="receipt-change">
              {formatMoney(change.amount, change.currency)}
            </strong>
          </div>
        ) : null}
        <div className="sc-pos-receipt-tools">
          <PosSegments
            label={ar ? "الشكل" : "Format"}
            value={format}
            onChange={setFormat}
            options={[
              { value: "receipt", label: ar ? "إيصال 80mm" : "Receipt 80mm" },
              { value: "a4", label: "A4" },
            ]}
          />
          <PosSegments
            label={ar ? "لغة المستند" : "Document language"}
            value={docLang}
            onChange={setDocLang}
            options={[
              { value: "ar", label: "عربي" },
              { value: "en", label: "English" },
            ]}
          />
        </div>
        <div className="billing-preview">
          <InvoiceDocument invoice={invoice} settings={settings} format={format} lang={docLang} />
        </div>
      </div>
      <BillingPrintRoot>
        <InvoiceDocument invoice={invoice} settings={settings} format={format} lang={docLang} />
      </BillingPrintRoot>
    </Dialog>
  );
}
