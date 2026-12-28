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
}: {
  amountDue: number;
  settings: BillingSettings;
  tenders: PosTender[];
  onChange: (tenders: PosTender[]) => void;
  mode: "sale" | "exact";
  lang: "en" | "ar";
  autoFocus?: boolean;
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
  const [selected, setSelected] = useState<Option>(options[0]);
  const summary = summarizeTenders(tenders, amountDue, settings);
  const remainingUsd = summary.remaining;
  const suggestion = (option: Option) =>
    option.currency === "USD"
      ? roundMoney(remainingUsd)
      : fromUsd(remainingUsd, settings.exchangeRate, settings.secondaryRounding);
  const [input, setInput] = useState(() =>
    remainingUsd > 0 ? String(suggestion(options[0])) : "",
  );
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
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/40 p-3 sm:grid-cols-3">
        <div>
          <div className="text-[11px] text-muted-foreground">
            {mode === "exact" ? (ar ? "المبلغ" : "Amount") : ar ? "المطلوب" : "Due"}
          </div>
          <div className="text-xl font-bold tabular-nums text-foreground" data-testid="tender-due">
            {formatMoney(amountDue)}
          </div>
          <div className="text-[11px] tabular-nums text-muted-foreground">
            {formatMoney(
              fromUsd(amountDue, settings.exchangeRate, settings.secondaryRounding),
              secondary,
            )}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-muted-foreground">{ar ? "المتبقي" : "Remaining"}</div>
          <div
            className={`text-xl font-bold tabular-nums ${remainingUsd > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}
            data-testid="tender-remaining"
          >
            {formatMoney(remainingUsd)}
          </div>
          <div className="text-[11px] tabular-nums text-muted-foreground">
            {formatMoney(
              fromUsd(remainingUsd, settings.exchangeRate, settings.secondaryRounding),
              secondary,
            )}
          </div>
        </div>
        {mode === "sale" ? (
          <div className="col-span-2 sm:col-span-1">
            <div className="text-[11px] text-muted-foreground">
              {ar ? "الباقي للزبون" : "Change"}
            </div>
            <div
              className="text-xl font-bold tabular-nums text-foreground"
              data-testid="tender-change"
            >
              {formatMoney(summary.change)}
            </div>
            <div className="text-[11px] tabular-nums text-muted-foreground">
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
        className="grid grid-cols-5 gap-2"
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
              className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border px-1 text-center text-[11px] font-semibold transition ${
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              <Icon className="size-[18px]" aria-hidden="true" />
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
          <label className="relative min-w-0 flex-1" dir="ltr">
            <span className="sr-only">{ar ? "المبلغ" : "Amount"}</span>
            <input
              ref={inputRef}
              inputMode="decimal"
              autoComplete="off"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              className="h-12 w-full rounded-xl border border-border bg-card pe-14 ps-3 text-lg font-semibold tabular-nums text-foreground outline-none focus:border-primary focus:ring-4 focus:ring-primary/15"
              dir="ltr"
              data-testid="tender-amount"
            />
            <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
              {currencyLabel(selected.currency)}
            </span>
          </label>
          <button
            type="submit"
            disabled={!(typed > 0) || nonCashTooMuch || exactTooMuch}
            className="dashboard-button h-12 shrink-0 px-4"
          >
            {ar ? "إضافة" : "Add"}
          </button>
        </div>
        {selected.method !== "cash" ? (
          <input
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            maxLength={120}
            placeholder={ar ? "مرجع العملية (اختياري)" : "Reference (optional)"}
            className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
            dir="ltr"
          />
        ) : null}
        {nonCashTooMuch ? (
          <p className="text-xs text-rose-600 dark:text-rose-400">
            {ar
              ? "هذه الطريقة لا يمكن أن تتجاوز المبلغ المتبقي."
              : "This method cannot exceed the remaining amount."}
          </p>
        ) : null}
        {exactTooMuch ? (
          <p className="text-xs text-rose-600 dark:text-rose-400">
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
                className="h-10 rounded-lg border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground hover:bg-muted"
              >
                {formatMoney(value, selected.currency)}
              </button>
            ))}
          </div>
        ) : null}
      </form>

      {tenders.length ? (
        <ul
          className="divide-y divide-border rounded-xl border border-border"
          aria-label={ar ? "الدفعات" : "Payments"}
        >
          {tenders.map((tender) => (
            <li
              key={tender.id}
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate text-foreground">
                {METHOD_LABELS[tender.method][lang]}
                {tender.method === "cash" ? ` ${currencyLabel(tender.currency)}` : ""}
                {tender.reference ? (
                  <span className="text-muted-foreground" dir="ltr">
                    {" "}
                    · {tender.reference}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-2">
                <span className="font-semibold tabular-nums text-foreground">
                  {formatMoney(tender.amount, tender.currency)}
                </span>
                <button
                  type="button"
                  onClick={() => onChange(tenders.filter((entry) => entry.id !== tender.id))}
                  aria-label={ar ? "حذف الدفعة" : "Remove payment"}
                  className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Trash2 className="size-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
