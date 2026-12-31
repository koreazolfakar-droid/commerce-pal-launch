import { useEffect, useMemo, useRef, useState } from "react";
import { Banknote, CreditCard, Landmark, Smartphone, Trash2 } from "lucide-react";
import type { BillingSettings } from "@/dashboard/data/billing";
import {
  currencyLabel,
  formatMoney,
  METHOD_LABELS,
  parseAmount,
} from "@/dashboard/lib/billingFormat";
import {
  fromUsd,
  quickCashAmounts,
  roundMoney,
  summarizeTenders,
  type PosTender,
  type PosTenderMethod,
} from "@/dashboard/lib/posCart";

type Option = { id: string; method: PosTenderMethod; currency: string; icon: typeof Banknote };

let tenderSeq = 0;
const tenderId = () => `t${Date.now().toString(36)}${(tenderSeq += 1)}`;

/**
 * Builds a list of tenders (split payments). In "sale" mode cash may exceed
 * the total and the difference is change; in "exact" mode (refunds) the
 * tenders must add up to the amount.
 */
export function TenderEditor({
  amountDue,
  settings,
  tenders,
  onChange,
  mode,
  lang,
  autoFocus = true,
  initialOption,
}: {
  amountDue: number;
  settings: BillingSettings;
  tenders: PosTender[];
  onChange: (tenders: PosTender[]) => void;
  mode: "sale" | "exact";
  lang: "en" | "ar";
  autoFocus?: boolean;
  /** The way to pay chosen first: "cash-usd" (default), "card", "whish"… */
  initialOption?: string;
}) {
  const ar = lang === "ar";
  const secondary = settings.secondaryCurrency;
  const options: Option[] = useMemo(
    () => [
      { id: "cash-usd", method: "cash", currency: "USD", icon: Banknote },
      { id: "cash-secondary", method: "cash", currency: secondary, icon: Banknote },
      { id: "card", method: "card", currency: "USD", icon: CreditCard },
      { id: "whish", method: "whish", currency: "USD", icon: Smartphone },
      { id: "transfer", method: "transfer", currency: "USD", icon: Landmark },
    ],
    [secondary],
  );
  const [selected, setSelected] = useState<Option>(
    () => options.find((option) => option.id === initialOption) ?? options[0],
  );
  const summary = summarizeTenders(tenders, amountDue, settings);
  const remainingUsd = summary.remaining;
  const suggestion = (option: Option) =>
    option.currency === "USD"
      ? roundMoney(remainingUsd)
      : fromUsd(remainingUsd, settings.exchangeRate, settings.secondaryRounding);
  const [input, setInput] = useState(() => (remainingUsd > 0 ? String(suggestion(selected)) : ""));
  const [reference, setReference] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const choose = (option: Option) => {
    setSelected(option);
    setInput(remainingUsd > 0 ? String(suggestion(option)) : "");
    setReference("");
    window.requestAnimationFrame(() => inputRef.current?.select());
  };

  const add = (amountOverride?: number) => {
    const amount = amountOverride ?? parseAmount(input);
    if (!(amount > 0)) return;
    const next = [
      ...tenders,
      {
        id: tenderId(),
        method: selected.method,
        currency: selected.currency,
        amount,
        reference: reference.trim(),
      },
    ];
    onChange(next);
    const after = summarizeTenders(next, amountDue, settings);
    setReference("");
    if (after.remaining > 0) {
      setSelected(options[0]);
      setInput(String(roundMoney(after.remaining)));
    } else {
      setInput("");
    }
  };

  const quick =
    selected.method === "cash" && remainingUsd > 0
      ? quickCashAmounts(
          remainingUsd,
          selected.currency,
          settings.exchangeRate,
          settings.secondaryRounding,
        ).filter(
          // A payment or refund of an exact amount takes no larger notes: there is no change.
          (value) =>
            mode === "sale" ||
            (selected.currency === "USD" ? value : value / settings.exchangeRate) <=
              remainingUsd + summary.tolerance,
        )
      : [];
  const typed = parseAmount(input);
  const typedUsd =
    typed > 0
      ? selected.currency === "USD"
        ? typed
        : roundMoney(typed / settings.exchangeRate)
      : 0;
  const nonCashTooMuch =
    mode === "sale" && selected.method !== "cash" && typedUsd > remainingUsd + 0.005;
  const exactTooMuch = mode === "exact" && typedUsd > remainingUsd + summary.tolerance;

  return (
    <div className="grid gap-4">
      <div className="te-sums">
        <div>
          <div className="sc-muted">
            {mode === "exact" ? (ar ? "المبلغ" : "Amount") : ar ? "المطلوب" : "Due"}
          </div>
          <div className="te-amount" data-testid="tender-due">
            {formatMoney(amountDue)}
          </div>
          <div className="sc-sub-line">
            {formatMoney(
              fromUsd(amountDue, settings.exchangeRate, settings.secondaryRounding),
              secondary,
            )}
          </div>
        </div>
        <div>
          <div className="sc-muted">{ar ? "المتبقي" : "Remaining"}</div>
          <div
            className={`te-amount ${remainingUsd > 0 ? "is-owed" : "sc-good"}`}
            data-testid="tender-remaining"
          >
            {formatMoney(remainingUsd)}
          </div>
          <div className="sc-sub-line">
            {formatMoney(
              fromUsd(remainingUsd, settings.exchangeRate, settings.secondaryRounding),
              secondary,
            )}
          </div>
        </div>
        {mode === "sale" ? (
          <div className="is-change">
            <div className="sc-muted">{ar ? "الباقي للزبون" : "Change"}</div>
            <div className="te-amount" data-testid="tender-change">
              {formatMoney(summary.change)}
            </div>
            <div className="sc-sub-line">
              {formatMoney(
                fromUsd(summary.change, settings.exchangeRate, settings.secondaryRounding),
                secondary,
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div
        role="radiogroup"
        aria-label={ar ? "طريقة الدفع" : "Payment method"}
        className="te-methods"
      >
        {options.map((option) => {
          const Icon = option.icon;
          const active = option.id === selected.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(option)}
              className="te-method"
            >
              <Icon aria-hidden="true" />
              <span>
                {METHOD_LABELS[option.method][lang]}
                {option.method === "cash" ? ` ${currencyLabel(option.currency)}` : ""}
              </span>
            </button>
          );
        })}
      </div>

      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!nonCashTooMuch && !exactTooMuch) add();
        }}
      >
        <div className="flex gap-2">
          <label className="sc-field te-field grow" dir="ltr">
            <span className="sr-only">{ar ? "المبلغ" : "Amount"}</span>
            <input
              ref={inputRef}
              inputMode="decimal"
              autoComplete="off"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              className="sc-field-input"
              dir="ltr"
              data-testid="tender-amount"
            />
            <span className="sc-muted">{currencyLabel(selected.currency)}</span>
          </label>
          <button
            type="submit"
            disabled={!(typed > 0) || nonCashTooMuch || exactTooMuch}
            className="sc-btn te-add"
          >
            {ar ? "إضافة" : "Add"}
          </button>
        </div>
        {selected.method !== "cash" ? (
          <label className="sc-field">
            <input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={120}
              aria-label={ar ? "مرجع العملية (اختياري)" : "Reference (optional)"}
              placeholder={ar ? "مرجع العملية (اختياري)" : "Reference (optional)"}
              className="sc-field-input"
              dir={reference ? "ltr" : undefined}
            />
          </label>
        ) : null}
        {nonCashTooMuch ? (
          <p className="sc-bad text-xs">
            {ar
              ? "هذه الطريقة لا يمكن أن تتجاوز المبلغ المتبقي."
              : "This method cannot exceed the remaining amount."}
          </p>
        ) : null}
        {exactTooMuch ? (
          <p className="sc-bad text-xs">
            {ar ? "المبلغ أكبر من المطلوب." : "The amount is more than required."}
          </p>
        ) : null}
        {quick.length ? (
          <div className="flex flex-wrap gap-2">
            {quick.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => add(value)}
                className="sc-btn tabular-nums"
              >
                {formatMoney(value, selected.currency)}
              </button>
            ))}
          </div>
        ) : null}
      </form>

      {tenders.length ? (
        <ul className="te-list" aria-label={ar ? "الدفعات" : "Payments"}>
          {tenders.map((tender) => (
            <li key={tender.id} className="sc-side-row">
              <span className="grow truncate">
                {METHOD_LABELS[tender.method][lang]}
                {tender.method === "cash" ? ` ${currencyLabel(tender.currency)}` : ""}
                {tender.reference ? (
                  <span className="sc-muted" dir="ltr">
                    {" "}
                    · {tender.reference}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-2">
                <span className="sc-strong tabular-nums">
                  {formatMoney(tender.amount, tender.currency)}
                </span>
                <button
                  type="button"
                  onClick={() => onChange(tenders.filter((entry) => entry.id !== tender.id))}
                  aria-label={ar ? "حذف الدفعة" : "Remove payment"}
                  className="sc-btn is-icon is-ghost"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
