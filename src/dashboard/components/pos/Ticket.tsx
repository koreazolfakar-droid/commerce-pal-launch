import { useEffect, useRef, type ReactNode } from "react";
import { ShoppingCart, Users } from "lucide-react";
import type { BillingSettings } from "@/dashboard/data/billing";
import { formatMoney, formatNumber } from "@/dashboard/lib/billingFormat";
import {
  fromUsd,
  setLineQuantity,
  type PosCartIssue,
  type PosCartLine,
  type PosTotals,
} from "@/dashboard/lib/posCart";
import { blockingText } from "@/dashboard/lib/posText";
import { CartLine } from "./CartLine";
import type { PosLang } from "./parts";

/** The payment a pay button starts with; the payment window offers all of them. */
export type PosPayMethod = "cash-usd" | "card" | "whish";

/** The cart's content: customer, lines, totals and the pay buttons. */
export function Ticket({
  lines,
  issues,
  blocking,
  totals,
  settings,
  lang,
  customer,
  hasInvoiceDetails,
  added,
  canCharge,
  autoPrint,
  clear,
  onAutoPrint,
  onLines,
  onCustomer,
  onDiscount,
  onPay,
}: {
  lines: PosCartLine[];
  issues: PosCartIssue[];
  blocking: PosCartIssue[];
  totals: PosTotals;
  settings: BillingSettings;
  lang: PosLang;
  customer: string;
  hasInvoiceDetails: boolean;
  /** The line the last scan or press went to; a new object each time. */
  added: { variantId: string } | null;
  canCharge: boolean;
  autoPrint: boolean;
  /** The clear button, where the cart has no heading of its own (phones). */
  clear?: ReactNode;
  onAutoPrint: (value: boolean) => void;
  onLines: (change: (lines: PosCartLine[]) => PosCartLine[]) => void;
  onCustomer: () => void;
  onDiscount: (variantId: string | null) => void;
  onPay: (method: PosPayMethod) => void;
}) {
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  // In a long cart the line just added comes into view (only the list scrolls).
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const box = list.current;
    const line = box?.querySelector<HTMLElement>(`[data-line="${added?.variantId}"]`);
    if (!box || !line) return;
    const outer = box.getBoundingClientRect();
    const inner = line.getBoundingClientRect();
    if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom;
    else if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top;
  }, [added]);
  const describedBy = blocking.length ? "pos-blocking" : undefined;
  const pay = (method: PosPayMethod, label: ReactNode, primary = false) => (
    <button
      type="button"
      disabled={!canCharge}
      onClick={() => onPay(method)}
      className={`sc-btn sc-pos-pay${primary ? " is-primary" : ""}`}
      aria-describedby={describedBy}
      data-testid={primary ? "pos-charge" : undefined}
    >
      {label}
    </button>
  );
  return (
    <>
      <div className="sc-pos-customer">
        <Users aria-hidden="true" />
        <span className="grow">
          {customer ? (
            <bdi className="sc-pos-customer-name">{customer}</bdi>
          ) : (
            <span className="sc-ink2">{L("Walk-in customer", "زبون مباشر")}</span>
          )}
          {hasInvoiceDetails ? (
            <span className="sc-muted">
              {" · "}
              {L("with invoice details", "مع تفاصيل الفاتورة")}
            </span>
          ) : null}
        </span>
        <button type="button" className="sc-link" onClick={onCustomer}>
          {customer ? L("Change", "تغيير") : L("Choose customer", "اختيار زبون")}
        </button>
      </div>

      {lines.length ? (
        <ul ref={list} className="sc-pos-lines" data-testid="pos-cart">
          {lines.map((line) => (
            <CartLine
              key={line.variantId}
              line={line}
              issues={issues.filter(
                (issue) => "variantId" in issue && issue.variantId === line.variantId,
              )}
              lang={lang}
              onQuantity={(quantity) =>
                onLines((current) => setLineQuantity(current, line.variantId, quantity))
              }
              onSerials={(serials) =>
                onLines((current) =>
                  current.map((entry) =>
                    entry.variantId === line.variantId ? { ...entry, serials } : entry,
                  ),
                )
              }
              onDiscount={() => onDiscount(line.variantId)}
              onRemove={() =>
                onLines((current) => current.filter((entry) => entry.variantId !== line.variantId))
              }
            />
          ))}
        </ul>
      ) : (
        <div className="sc-pos-empty">
          <ShoppingCart aria-hidden="true" />
          <p>{L("The cart is empty", "السلة فارغة")}</p>
          <p className="sc-muted">
            {L("Scan an item or press a product.", "امسح صنف أو اكبس على منتج.")}
          </p>
        </div>
      )}

      <div className="sc-pos-totals">
        <div>
          <span>{L("Subtotal", "المجموع الفرعي")}</span>
          <bdi dir="ltr">{formatMoney(totals.subtotal)}</bdi>
        </div>
        <button
          type="button"
          disabled={!lines.length}
          title={lines.length ? L("Discount on the whole cart", "خصم على كل السلة") : undefined}
          onClick={() => onDiscount(null)}
        >
          <span>{L("Discount", "خصم")}</span>
          <bdi dir="ltr">— {formatMoney(totals.discountTotal)}</bdi>
        </button>
        {settings.taxEnabled && settings.taxRate > 0 ? (
          <div>
            <span>
              <bdi>
                {settings.taxLabel} {formatNumber(settings.taxRate, settings.taxRate % 1 ? 2 : 0)}%
              </bdi>
              {settings.taxInclusive ? ` (${L("included", "ضمن السعر")})` : ""}
            </span>
            <bdi dir="ltr">{formatMoney(totals.tax)}</bdi>
          </div>
        ) : null}
        <div>
          <span>{L("Rate", "سعر الصرف")}</span>
          <bdi dir="ltr">
            1 USD = {formatNumber(settings.exchangeRate)} {settings.secondaryCurrency}
          </bdi>
        </div>
        <div className="sc-pos-grand">
          <strong>{L("Total", "الإجمالي")}</strong>
          <span>
            <span className="sc-pos-grand-value" data-testid="pos-total">
              {formatMoney(totals.total)}
            </span>
            <bdi className="sc-muted" dir="ltr">
              {formatMoney(
                fromUsd(totals.total, settings.exchangeRate, settings.secondaryRounding),
                settings.secondaryCurrency,
              )}
            </bdi>
          </span>
        </div>
      </div>

      <div className="sc-pos-payments">
        {blocking.length ? (
          <ul className="sc-notice sc-pos-blocking" id="pos-blocking">
            {blocking.map((issue, index) => (
              <li key={index}>{blockingText(issue, lang)}</li>
            ))}
          </ul>
        ) : null}
        {pay("cash-usd", L("Cash", "نقداً"), true)}
        {pay("card", L("Card", "بطاقة"))}
        {pay("whish", "Whish")}
        <label className="sc-pos-print">
          <input
            type="checkbox"
            className="sc-check"
            checked={autoPrint}
            onChange={(event) => onAutoPrint(event.target.checked)}
          />
          {L("Print receipt", "اطبع الإيصال")}
        </label>
        {clear ?? (
          <span className="sc-pos-keys">
            <kbd>F4</kbd> {L("Discount", "خصم")} · <kbd>F9</kbd> {L("Charge", "قبض")}
          </span>
        )}
      </div>
    </>
  );
}
