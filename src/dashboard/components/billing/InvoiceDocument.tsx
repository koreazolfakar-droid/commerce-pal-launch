import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import { createPortal } from "react-dom";
import type { BillingSettings, Invoice, PosShift } from "@/dashboard/data/billing";
import {
  currencyLabel,
  formatDateTime,
  formatMoney,
  formatNumber,
  METHOD_LABELS,
  STATUS_LABELS,
} from "@/dashboard/lib/billingFormat";
import { fromUsd } from "@/dashboard/lib/posCart";
import type { PrintFormat } from "./billingPrint";
import "./billing.css";

type Lang = "en" | "ar";

const copy = {
  invoice: { en: "Invoice", ar: "فاتورة" },
  taxInvoice: { en: "Tax invoice", ar: "فاتورة ضريبية" },
  creditNote: { en: "Credit note", ar: "إشعار دائن" },
  number: { en: "No.", ar: "رقم" },
  date: { en: "Date", ar: "التاريخ" },
  order: { en: "Order", ar: "الطلب" },
  customer: { en: "Customer", ar: "الزبون" },
  taxNo: { en: "Tax no.", ar: "الرقم الضريبي" },
  item: { en: "Item", ar: "الصنف" },
  qty: { en: "Qty", ar: "الكمية" },
  price: { en: "Price", ar: "السعر" },
  amount: { en: "Amount", ar: "المبلغ" },
  subtotal: { en: "Subtotal", ar: "المجموع الفرعي" },
  discount: { en: "Discount", ar: "الخصم" },
  shipping: { en: "Delivery", ar: "التوصيل" },
  total: { en: "Total", ar: "الإجمالي" },
  included: { en: "included", ar: "ضمن السعر" },
  paid: { en: "Paid", ar: "المدفوع" },
  change: { en: "Change", ar: "الباقي" },
  refund: { en: "Refunded", ar: "المسترد" },
  balance: { en: "Balance due", ar: "المتبقي" },
  rate: { en: "Rate", ar: "سعر الصرف" },
  against: { en: "Against invoice", ar: "عن الفاتورة" },
  reason: { en: "Reason", ar: "السبب" },
  serial: { en: "S/N", ar: "تسلسلي" },
  thanks: { en: "Thank you for your visit", ar: "شكرًا لزيارتكم" },
  returned: { en: "returned", ar: "مرتجع" },
} satisfies Record<string, Record<Lang, string>>;

export function InvoiceDocument({
  invoice,
  settings,
  format,
  lang,
}: {
  invoice: Invoice;
  settings: BillingSettings | null;
  format: PrintFormat;
  lang: Lang;
}) {
  const t = (key: keyof typeof copy) => copy[key][lang];
  // "الإجمالي LL" read as half English; Arabic names the currency in words.
  const totalSecondary = (currency: string) =>
    lang === "ar" && currency === "LBP"
      ? "الإجمالي بالليرة اللبنانية"
      : `${t("total")} ${currencyLabel(currency)}`;
  const isCredit = invoice.kind === "credit_note";
  const title = isCredit
    ? t("creditNote")
    : invoice.taxTotal > 0 || settings?.taxNumber
      ? t("taxInvoice")
      : t("invoice");
  const secondary = invoice.secondaryCurrency ?? settings?.secondaryCurrency ?? "LBP";
  const rate = invoice.exchangeRate ?? settings?.exchangeRate ?? 0;
  const step = settings?.secondaryRounding ?? 1000;
  const footer =
    lang === "ar"
      ? settings?.footerAr || settings?.footerEn
      : settings?.footerEn || settings?.footerAr;
  const payments = invoice.payments.filter((payment) => payment.kind !== "change");
  const change = invoice.payments.find((payment) => payment.kind === "change");
  const balance = Math.max(0, invoice.total - invoice.paidTotal);

  return (
    <article
      className={`billing-doc billing-doc--${format}`}
      dir={lang === "ar" ? "rtl" : "ltr"}
      lang={lang}
      aria-label={`${title} ${invoice.number}`}
    >
      <header className="billing-doc__head">
        <div>
          <div className="billing-doc__business">{settings?.businessName || "Space Call"}</div>
          {settings?.businessAddress ? <div>{settings.businessAddress}</div> : null}
          {settings?.businessPhone ? <div dir="ltr">{settings.businessPhone}</div> : null}
          {settings?.taxNumber ? (
            <div>
              {t("taxNo")}: <span dir="ltr">{settings.taxNumber}</span>
            </div>
          ) : null}
        </div>
        <div className="billing-doc__title-block">
          <div className="billing-doc__title">{title}</div>
          <div className="billing-doc__number" dir="ltr">
            {invoice.number}
          </div>
          {invoice.status === "void" ? (
            <div className="billing-doc__void">{STATUS_LABELS.void[lang]}</div>
          ) : null}
        </div>
      </header>

      <dl className="billing-doc__meta">
        <div>
          <dt>{t("date")}</dt>
          <dd>{formatDateTime(invoice.issuedAt, lang)}</dd>
        </div>
        {invoice.orderNumber ? (
          <div>
            <dt>{t("order")}</dt>
            <dd dir="ltr">#{invoice.orderNumber}</dd>
          </div>
        ) : null}
        <div>
          <dt>{t("customer")}</dt>
          <dd>
            {invoice.customerName === "Walk-in customer" && lang === "ar"
              ? "زبون مباشر"
              : invoice.customerName}
          </dd>
        </div>
        {invoice.customerTaxNumber ? (
          <div>
            <dt>{t("taxNo")}</dt>
            <dd dir="ltr">{invoice.customerTaxNumber}</dd>
          </div>
        ) : null}
        {isCredit && invoice.originalNumber ? (
          <div>
            <dt>{t("against")}</dt>
            <dd dir="ltr">{invoice.originalNumber}</dd>
          </div>
        ) : null}
        {isCredit && invoice.reason ? (
          <div>
            <dt>{t("reason")}</dt>
            <dd>{invoice.reason}</dd>
          </div>
        ) : null}
      </dl>

      <table className="billing-doc__lines">
        <thead>
          <tr>
            <th scope="col">{t("item")}</th>
            <th scope="col" className="num">
              {t("qty")}
            </th>
            {format === "a4" ? (
              <th scope="col" className="num">
                {t("price")}
              </th>
            ) : null}
            {format === "a4" ? (
              <th scope="col" className="num">
                {t("discount")}
              </th>
            ) : null}
            <th scope="col" className="num">
              {t("amount")}
            </th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line) => (
            <tr key={line.id}>
              <td>
                <div className="billing-doc__item">{line.title}</div>
                {shownVariantTitle(line.variantTitle) ? (
                  <div className="billing-doc__muted">{line.variantTitle}</div>
                ) : null}
                {/* The row keeps the document's direction so it sits under the item name;
                    only the Latin text inside is isolated as left-to-right. */}
                {format === "receipt" ? (
                  <div className="billing-doc__muted">
                    <bdi dir="ltr">
                      {line.quantity} × {formatMoney(line.unitPrice, invoice.currency)}
                      {line.discountTotal > 0
                        ? ` − ${formatMoney(line.discountTotal, invoice.currency)}`
                        : ""}
                    </bdi>
                  </div>
                ) : line.sku ? (
                  <div className="billing-doc__muted">
                    <bdi dir="ltr">{line.sku}</bdi>
                  </div>
                ) : null}
                {line.serials.length ? (
                  <div className="billing-doc__muted">
                    {t("serial")}: <bdi dir="ltr">{line.serials.join(", ")}</bdi>
                  </div>
                ) : null}
                {line.returnedQuantity > 0 && !isCredit ? (
                  <div className="billing-doc__muted">
                    {formatNumber(line.returnedQuantity)} {t("returned")}
                  </div>
                ) : null}
              </td>
              <td className="num">{formatNumber(line.quantity)}</td>
              {format === "a4" ? (
                <td className="num">{formatMoney(line.unitPrice, invoice.currency)}</td>
              ) : null}
              {format === "a4" ? (
                <td className="num">
                  {line.discountTotal > 0 ? formatMoney(line.discountTotal, invoice.currency) : "—"}
                </td>
              ) : null}
              <td className="num">
                {formatMoney(isCredit ? line.allocatedTotal : line.lineTotal, invoice.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="billing-doc__totals">
        {!isCredit ? (
          <>
            <div>
              <dt>{t("subtotal")}</dt>
              <dd>{formatMoney(invoice.subtotal, invoice.currency)}</dd>
            </div>
            {invoice.discountTotal > 0 ? (
              <div>
                <dt>{t("discount")}</dt>
                <dd>
                  <bdi dir="ltr">−{formatMoney(invoice.discountTotal, invoice.currency)}</bdi>
                </dd>
              </div>
            ) : null}
            {invoice.shippingTotal > 0 ? (
              <div>
                <dt>{t("shipping")}</dt>
                <dd>{formatMoney(invoice.shippingTotal, invoice.currency)}</dd>
              </div>
            ) : null}
          </>
        ) : null}
        {invoice.taxTotal > 0 ? (
          <div>
            <dt>
              {invoice.taxLabel || "TVA"}{" "}
              {formatNumber(invoice.taxRate, invoice.taxRate % 1 ? 2 : 0)}%
              {invoice.taxInclusive ? ` (${t("included")})` : ""}
            </dt>
            <dd>{formatMoney(invoice.taxTotal, invoice.currency)}</dd>
          </div>
        ) : null}
        <div className="billing-doc__grand">
          <dt>{t("total")}</dt>
          <dd>{formatMoney(invoice.total, invoice.currency)}</dd>
        </div>
        {rate > 0 ? (
          <div className="billing-doc__secondary">
            <dt>{totalSecondary(secondary)}</dt>
            <dd>{formatMoney(fromUsd(invoice.total, rate, step), secondary)}</dd>
          </div>
        ) : null}
      </dl>

      {payments.length || change ? (
        <dl className="billing-doc__payments">
          {payments.map((payment) => (
            <div key={payment.id}>
              <dt>
                {payment.kind === "refund" ? t("refund") : t("paid")} ·{" "}
                {METHOD_LABELS[payment.method]?.[lang] ?? payment.method}
                {payment.reference ? <span dir="ltr"> ({payment.reference})</span> : null}
              </dt>
              <dd>{formatMoney(payment.amount, payment.currency)}</dd>
            </div>
          ))}
          {change ? (
            <div>
              <dt>{t("change")}</dt>
              <dd>{formatMoney(change.amount, change.currency)}</dd>
            </div>
          ) : null}
          {!isCredit && balance > 0.009 && invoice.status !== "void" ? (
            <div className="billing-doc__grand">
              <dt>{t("balance")}</dt>
              <dd>{formatMoney(balance, invoice.currency)}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <footer className="billing-doc__foot">
        {rate > 0 ? (
          <div>
            {t("rate")}:{" "}
            <bdi dir="ltr">
              1 USD = {formatNumber(rate)} {currencyLabel(secondary)}
            </bdi>
          </div>
        ) : null}
        <div>{footer || t("thanks")}</div>
      </footer>
    </article>
  );
}

export function ShiftReportDocument({
  shift,
  settings,
  lang,
}: {
  shift: PosShift;
  settings: BillingSettings | null;
  lang: Lang;
}) {
  const ar = lang === "ar";
  const secondary = shift.secondaryCurrency;
  const rows: [string, string][] = [
    [ar ? "الصندوق" : "Register", shift.registerLabel],
    [ar ? "الوردية" : "Shift", `#${shift.number}`],
    [ar ? "فُتحت" : "Opened", formatDateTime(shift.openedAt, lang)],
    [ar ? "أُغلقت" : "Closed", formatDateTime(shift.closedAt, lang)],
    [ar ? "عدد المبيعات" : "Sales", formatNumber(shift.salesCount)],
    [ar ? "قيمة المبيعات" : "Sales total", formatMoney(shift.salesTotal)],
    [
      ar ? "المرتجعات" : "Returns",
      `${formatNumber(shift.returnsCount)} · ${formatMoney(shift.returnsTotal)}`,
    ],
  ];
  const diffUsd = shift.countedUsd === null ? null : shift.countedUsd - shift.expectedUsd;
  const diffSecondary =
    shift.countedSecondary === null ? null : shift.countedSecondary - shift.expectedSecondary;
  return (
    <article className="billing-doc billing-doc--receipt" dir={ar ? "rtl" : "ltr"} lang={lang}>
      <header className="billing-doc__head">
        <div>
          <div className="billing-doc__business">{settings?.businessName || "Space Call"}</div>
        </div>
        <div className="billing-doc__title-block">
          <div className="billing-doc__title">{ar ? "تقرير إغلاق الوردية" : "Shift report"}</div>
        </div>
      </header>
      <dl className="billing-doc__meta">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <dl className="billing-doc__totals">
        {shift.byMethod.map((row) => (
          <div key={`${row.method}-${row.currency}-${row.kind}`}>
            <dt>
              {METHOD_LABELS[row.method]?.[lang] ?? row.method} {currencyLabel(row.currency)}
              {row.kind !== "payment"
                ? ` (${row.kind === "change" ? (ar ? "باقي" : "change") : ar ? "استرداد" : "refund"})`
                : ""}
            </dt>
            <dd>{formatMoney(row.kind === "payment" ? row.amount : -row.amount, row.currency)}</dd>
          </div>
        ))}
        {shift.cashMovements.map((movement) => (
          <div key={movement.id}>
            <dt>
              {movement.kind === "pay_in" ? (ar ? "إدخال" : "Pay in") : ar ? "إخراج" : "Pay out"} ·{" "}
              {movement.reason}
            </dt>
            <dd>
              {formatMoney(
                movement.kind === "pay_in" ? movement.amount : -movement.amount,
                movement.currency,
              )}
            </dd>
          </div>
        ))}
      </dl>
      <dl className="billing-doc__totals">
        <div>
          <dt>{ar ? "افتتاحي" : "Opening"} USD</dt>
          <dd>{formatMoney(shift.openingUsd)}</dd>
        </div>
        <div>
          <dt>{ar ? "متوقع" : "Expected"} USD</dt>
          <dd>{formatMoney(shift.expectedUsd)}</dd>
        </div>
        {shift.countedUsd !== null ? (
          <div className="billing-doc__grand">
            <dt>{ar ? "معدود" : "Counted"} USD</dt>
            <dd>
              {formatMoney(shift.countedUsd)} ({diffUsd !== null && diffUsd >= 0 ? "+" : ""}
              {formatMoney(diffUsd ?? 0)})
            </dd>
          </div>
        ) : null}
        <div>
          <dt>
            {ar ? "افتتاحي" : "Opening"} {currencyLabel(secondary)}
          </dt>
          <dd>{formatMoney(shift.openingSecondary, secondary)}</dd>
        </div>
        <div>
          <dt>
            {ar ? "متوقع" : "Expected"} {currencyLabel(secondary)}
          </dt>
          <dd>{formatMoney(shift.expectedSecondary, secondary)}</dd>
        </div>
        {shift.countedSecondary !== null ? (
          <div className="billing-doc__grand">
            <dt>
              {ar ? "معدود" : "Counted"} {currencyLabel(secondary)}
            </dt>
            <dd>
              {formatMoney(shift.countedSecondary, secondary)} (
              {diffSecondary !== null && diffSecondary >= 0 ? "+" : ""}
              {formatMoney(diffSecondary ?? 0, secondary)})
            </dd>
          </div>
        ) : null}
      </dl>
      {shift.notes ? <footer className="billing-doc__foot">{shift.notes}</footer> : null}
    </article>
  );
}

/** Off-screen copy of the document that only appears when printing. */
export function BillingPrintRoot({ children }: { children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(<div className="billing-print-root">{children}</div>, document.body);
}
