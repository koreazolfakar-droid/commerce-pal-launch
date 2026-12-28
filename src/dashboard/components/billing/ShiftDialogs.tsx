import { useState, type FormEvent } from "react";
import { Loader2, Printer, Wallet } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import DashboardModal from "@/dashboard/components/DashboardModal";
import {
  billingErrorMessage,
  closeShift,
  openShift,
  recordCashMovement,
  type BillingSettings,
  type PosShift,
} from "@/dashboard/data/billing";
import { currencyLabel, formatMoney, parseAmount } from "@/dashboard/lib/billingFormat";
import { printBillingDocument } from "./billingPrint";
import { BillingPrintRoot, ShiftReportDocument } from "./InvoiceDocument";

type Lang = "en" | "ar";

const fieldClass =
  "h-11 w-full rounded-xl border border-border bg-card px-3 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";

function AmountField({
  label,
  value,
  onChange,
  suffix,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="grid gap-1.5 text-sm font-medium text-foreground">
      {label}
      {/* The amount is typed left to right in both languages, so the currency
          keeps the other end; in Arabic it used to sit on top of the digits. */}
      <span className="relative" dir="ltr">
        <input
          inputMode="decimal"
          autoComplete="off"
          value={value}
          autoFocus={autoFocus}
          onChange={(event) => onChange(event.target.value)}
          className={`${fieldClass} pe-12`}
          dir="ltr"
        />
        <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
          {suffix}
        </span>
      </span>
    </label>
  );
}

export function OpenShiftPanel({
  registerLabel,
  onRegisterLabelChange,
  settings,
  lang,
  onOpened,
}: {
  registerLabel: string;
  onRegisterLabelChange: (value: string) => void;
  settings: BillingSettings;
  lang: Lang;
  onOpened: (shift: PosShift) => void;
}) {
  const ar = lang === "ar";
  const [usd, setUsd] = useState("0");
  const [secondary, setSecondary] = useState("0");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const openingUsd = parseAmount(usd || "0");
    const openingSecondary = parseAmount(secondary || "0");
    if (!(openingUsd >= 0) || !(openingSecondary >= 0)) {
      toast.error(ar ? "أدخل مبالغ صحيحة." : "Enter valid amounts.");
      return;
    }
    setBusy(true);
    try {
      const shift = await openShift(registerLabel.trim() || "Main", openingUsd, openingSecondary);
      toast.success(ar ? "فُتحت الوردية." : "Shift opened.");
      onOpened(shift);
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="mx-auto grid w-full max-w-md gap-4 rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-xl bg-muted text-foreground">
          <Wallet className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {ar ? "افتح الصندوق" : "Open the register"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {ar
              ? "عدّ النقد الموجود في الدرج قبل أول عملية بيع."
              : "Count the cash in the drawer before the first sale."}
          </p>
        </div>
      </div>
      <label className="grid gap-1.5 text-sm font-medium text-foreground">
        {ar ? "اسم الصندوق" : "Register name"}
        <input
          value={registerLabel}
          onChange={(event) => onRegisterLabelChange(event.target.value)}
          maxLength={40}
          className={fieldClass}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <AmountField
          label={ar ? "نقد بالدولار" : "Cash in USD"}
          value={usd}
          onChange={setUsd}
          suffix="USD"
          autoFocus
        />
        <AmountField
          label={ar ? "نقد بالليرة" : `Cash in ${settings.secondaryCurrency}`}
          value={secondary}
          onChange={setSecondary}
          suffix={currencyLabel(settings.secondaryCurrency)}
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="dashboard-button dashboard-button-primary h-11 justify-center"
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        {ar ? "فتح الوردية" : "Open shift"}
      </button>
    </form>
  );
}

export function CashMovementDialog({
  shift,
  settings,
  lang,
  onClose,
  onSaved,
}: {
  shift: PosShift;
  settings: BillingSettings;
  lang: Lang;
  onClose: () => void;
  onSaved: (shift: PosShift) => void;
}) {
  const ar = lang === "ar";
  const [kind, setKind] = useState<"pay_in" | "pay_out">("pay_out");
  const [currency, setCurrency] = useState("USD");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const next = await recordCashMovement({
        shiftId: shift.id,
        kind,
        currency,
        amount: parseAmount(amount),
        reason,
      });
      toast.success(ar ? "سُجّلت الحركة." : "Cash movement recorded.");
      onSaved(next);
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardModal
      title={ar ? "إدخال أو إخراج نقد" : "Cash in / out"}
      subtitle={
        ar
          ? "مثل دفع مصروف من الدرج أو إضافة فكّة."
          : "For example paying an expense from the drawer or adding float."
      }
      onClose={onClose}
    >
      <form onSubmit={submit} className="grid gap-4">
        <div role="radiogroup" className="grid grid-cols-2 gap-2">
          {(["pay_out", "pay_in"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              onClick={() => setKind(value)}
              className={`h-11 rounded-xl border text-sm font-semibold ${kind === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`}
            >
              {value === "pay_out" ? (ar ? "إخراج" : "Pay out") : ar ? "إدخال" : "Pay in"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <AmountField
            label={ar ? "المبلغ" : "Amount"}
            value={amount}
            onChange={setAmount}
            suffix={currencyLabel(currency)}
            autoFocus
          />
          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            {ar ? "العملة" : "Currency"}
            <select
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              className={`${fieldClass} w-28`}
            >
              <option value="USD">USD</option>
              <option value={settings.secondaryCurrency}>{settings.secondaryCurrency}</option>
            </select>
          </label>
        </div>
        <label className="grid gap-1.5 text-sm font-medium text-foreground">
          {ar ? "السبب" : "Reason"}
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            required
            className={fieldClass}
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="dashboard-button h-11">
            {ar ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={busy || !(parseAmount(amount) > 0) || reason.trim().length < 2}
            className="dashboard-button dashboard-button-primary h-11"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {ar ? "حفظ" : "Save"}
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}

export function CloseShiftDialog({
  shift,
  settings,
  lang,
  onClose,
  onClosed,
}: {
  shift: PosShift;
  settings: BillingSettings;
  lang: Lang;
  onClose: () => void;
  onClosed: (shift: PosShift) => void;
}) {
  const ar = lang === "ar";
  const secondary = shift.secondaryCurrency;
  const [usd, setUsd] = useState("");
  const [lbp, setLbp] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState<PosShift | null>(null);
  const countedUsd = parseAmount(usd);
  const countedSecondary = parseAmount(lbp);
  const diffUsd = Number.isFinite(countedUsd) && usd !== "" ? countedUsd - shift.expectedUsd : null;
  const diffSecondary =
    Number.isFinite(countedSecondary) && lbp !== ""
      ? countedSecondary - shift.expectedSecondary
      : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await closeShift({ shiftId: shift.id, countedUsd, countedSecondary, notes });
      setClosed(result);
      toast.success(ar ? "أُغلقت الوردية." : "Shift closed.");
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  const diffText = (diff: number | null, currency: string) =>
    diff === null ? "—" : `${diff > 0 ? "+" : ""}${formatMoney(diff, currency)}`;
  const diffTone = (diff: number | null) =>
    diff === null || Math.abs(diff) < 0.01
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-rose-600 dark:text-rose-400";

  if (closed) {
    return (
      <DashboardModal
        title={ar ? "تقرير الوردية" : "Shift report"}
        subtitle=""
        onClose={() => onClosed(closed)}
        size="lg"
      >
        <div className="billing-preview">
          <ShiftReportDocument shift={closed} settings={settings} lang={lang} />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="dashboard-button h-11"
            onClick={() => printBillingDocument("receipt")}
          >
            <Printer className="size-4" aria-hidden="true" /> {ar ? "طباعة" : "Print"}
          </button>
          <button
            type="button"
            className="dashboard-button dashboard-button-primary h-11"
            onClick={() => onClosed(closed)}
          >
            {ar ? "تم" : "Done"}
          </button>
        </div>
        <BillingPrintRoot>
          <ShiftReportDocument shift={closed} settings={settings} lang={lang} />
        </BillingPrintRoot>
      </DashboardModal>
    );
  }

  return (
    <DashboardModal
      title={ar ? "إغلاق الوردية" : "Close shift"}
      subtitle={
        ar ? "عدّ النقد في الدرج بكل عملة." : "Count the cash in the drawer in each currency."
      }
      onClose={onClose}
      size="lg"
    >
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/40 p-3 text-sm sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-muted-foreground">{ar ? "المبيعات" : "Sales"}</div>
            <div className="font-semibold tabular-nums">{shift.salesCount}</div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">
              {ar ? "قيمة المبيعات" : "Sales total"}
            </div>
            <div className="font-semibold tabular-nums">{formatMoney(shift.salesTotal)}</div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">
              {ar ? "متوقع USD" : "Expected USD"}
            </div>
            <div className="font-semibold tabular-nums">{formatMoney(shift.expectedUsd)}</div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">
              {ar ? "متوقع" : "Expected"} {currencyLabel(secondary)}
            </div>
            <div className="font-semibold tabular-nums">
              {formatMoney(shift.expectedSecondary, secondary)}
            </div>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <AmountField
              label={ar ? "المعدود بالدولار" : "Counted USD"}
              value={usd}
              onChange={setUsd}
              suffix="USD"
              autoFocus
            />
            <p className={`mt-1 text-xs font-semibold tabular-nums ${diffTone(diffUsd)}`}>
              {ar ? "الفرق" : "Difference"}: {diffText(diffUsd, "USD")}
            </p>
          </div>
          <div>
            <AmountField
              label={ar ? "المعدود بالليرة" : `Counted ${secondary}`}
              value={lbp}
              onChange={setLbp}
              suffix={currencyLabel(secondary)}
            />
            <p className={`mt-1 text-xs font-semibold tabular-nums ${diffTone(diffSecondary)}`}>
              {ar ? "الفرق" : "Difference"}: {diffText(diffSecondary, secondary)}
            </p>
          </div>
        </div>
        <label className="grid gap-1.5 text-sm font-medium text-foreground">
          {ar ? "ملاحظات" : "Notes"}
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={1000}
            rows={2}
            className="rounded-xl border border-border bg-card p-3 text-sm text-foreground outline-none focus:border-primary"
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="dashboard-button h-11">
            {ar ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={
              busy || usd === "" || lbp === "" || !(countedUsd >= 0) || !(countedSecondary >= 0)
            }
            className="dashboard-button dashboard-button-primary h-11"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {ar ? "إغلاق الوردية" : "Close shift"}
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}
