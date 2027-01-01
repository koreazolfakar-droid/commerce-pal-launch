import { useState, type FormEvent } from "react";
import { Loader2, Printer } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import Dialog from "@/dashboard/components/page/Dialog";
import { PosField, PosSegments } from "@/dashboard/components/pos/parts";
import {
  billingErrorMessage,
  closeShift,
  openShift,
  recordCashMovement,
  type BillingSettings,
  type PosShift,
} from "@/dashboard/data/billing";
import {
  currencyLabel,
  formatDateTime,
  formatMoney,
  formatNumber,
  METHOD_LABELS,
  parseAmount,
} from "@/dashboard/lib/billingFormat";
import { printBillingDocument } from "./billingPrint";
import { BillingPrintRoot, ShiftReportDocument } from "./InvoiceDocument";

type Lang = "en" | "ar";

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
    <PosField label={label} suffix={suffix}>
      <input
        inputMode="decimal"
        autoComplete="off"
        value={value}
        autoFocus={autoFocus}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onChange(event.target.value)}
        className="sc-field-input"
        dir="ltr"
      />
    </PosField>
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
    <form onSubmit={submit} className="sc-box sc-pos-opening">
      <div>
        <h2>{ar ? "افتح الصندوق" : "Open the register"}</h2>
        <p className="sc-muted">
          {ar
            ? "عدّ النقد الموجود في الدرج قبل أول عملية بيع."
            : "Count the cash in the drawer before the first sale."}
        </p>
      </div>
      <PosField label={ar ? "اسم الصندوق" : "Register name"}>
        <input
          value={registerLabel}
          onChange={(event) => onRegisterLabelChange(event.target.value)}
          maxLength={40}
          className="sc-field-input"
          dir="auto"
        />
      </PosField>
      <div className="grid gap-3.5 sm:grid-cols-2">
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
      <p className="sc-muted">
        {ar ? "سعر الصرف" : "Rate"}{" "}
        <bdi dir="ltr">
          1 USD = {formatNumber(settings.exchangeRate)} {settings.secondaryCurrency}
        </bdi>
      </p>
      <button type="submit" disabled={busy} className="sc-btn is-primary sc-pos-complete">
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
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
    <Dialog
      title={ar ? "إدخال أو إخراج نقد" : "Cash in / out"}
      subtitle={
        ar
          ? "مثل دفع مصروف من الدرج أو إضافة فكّة."
          : "For example paying an expense from the drawer or adding float."
      }
      busy={busy}
      typed={Boolean(amount || reason)}
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className="sc-btn is-tall">
            {ar ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="submit"
            form="pos-cash"
            disabled={busy || !(parseAmount(amount) > 0) || reason.trim().length < 2}
            className="sc-btn is-tall is-primary"
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? "حفظ" : "Save"}
          </button>
        </>
      }
    >
      <form id="pos-cash" onSubmit={submit} className="grid gap-3.5">
        <PosSegments
          label={ar ? "الحركة" : "Movement"}
          value={kind}
          onChange={setKind}
          options={[
            { value: "pay_out", label: ar ? "إخراج" : "Pay out" },
            { value: "pay_in", label: ar ? "إدخال" : "Pay in" },
          ]}
        />
        <div className="sc-pos-amount-row">
          <AmountField
            label={ar ? "المبلغ" : "Amount"}
            value={amount}
            onChange={setAmount}
            suffix={currencyLabel(currency)}
            autoFocus
          />
          <PosSegments
            label={ar ? "العملة" : "Currency"}
            value={currency}
            onChange={setCurrency}
            options={["USD", settings.secondaryCurrency].map((value) => ({ value, label: value }))}
          />
        </div>
        <PosField label={ar ? "السبب" : "Reason"}>
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            required
            autoComplete="off"
            className="sc-field-input"
            dir="auto"
          />
        </PosField>
      </form>
    </Dialog>
  );
}

/** What this shift did so far: takings, cash that should be in the drawer, cash moved. */
export function ShiftDetailsDialog({
  shift,
  settings,
  lang,
  onClose,
}: {
  shift: PosShift;
  settings: BillingSettings;
  lang: Lang;
  onClose: () => void;
}) {
  const ar = lang === "ar";
  const secondary = shift.secondaryCurrency || settings.secondaryCurrency;
  const kindWord = (kind: string) =>
    kind === "change"
      ? ar
        ? " · باقي للزبون"
        : " · change given"
      : kind === "refund"
        ? ar
          ? " · استرداد"
          : " · refunded"
        : "";
  return (
    <Dialog
      title={ar ? `الوردية #${shift.number}` : `Shift #${shift.number}`}
      subtitle={
        <>
          <bdi>{shift.registerLabel}</bdi> · {ar ? "فُتحت" : "opened"}{" "}
          {formatDateTime(shift.openedAt, lang)}
        </>
      }
      onClose={onClose}
    >
      <div className="grid gap-4">
        <ShiftFigures shift={shift} secondary={secondary} lang={lang} />
        <dl className="sc-pos-facts">
          <div>
            <dt>{ar ? "نقد الافتتاح" : "Opening cash"}</dt>
            <dd>
              {formatMoney(shift.openingUsd)} + {formatMoney(shift.openingSecondary, secondary)}
            </dd>
          </div>
          <div>
            <dt>{ar ? "المرتجعات" : "Returns"}</dt>
            <dd>
              {formatNumber(shift.returnsCount)} · {formatMoney(shift.returnsTotal)}
            </dd>
          </div>
          {shift.byMethod.map((row) => (
            <div key={`${row.method}-${row.currency}-${row.kind}`}>
              <dt>
                {METHOD_LABELS[row.method]?.[lang] ?? row.method} {currencyLabel(row.currency)}
                {kindWord(row.kind)}
              </dt>
              <dd>
                {formatMoney(row.kind === "payment" ? row.amount : -row.amount, row.currency)}
              </dd>
            </div>
          ))}
        </dl>
        <section>
          <h3 className="sc-pos-label">{ar ? "حركة النقد" : "Cash in and out"}</h3>
          {shift.cashMovements.length ? (
            <dl className="sc-pos-facts">
              {shift.cashMovements.map((movement) => (
                <div key={movement.id}>
                  <dt>
                    <bdi>{movement.reason}</bdi>{" "}
                    <span className="sc-muted">{formatDateTime(movement.createdAt, lang)}</span>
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
          ) : (
            <p className="sc-muted">
              {ar ? "ما دخل ولا طلع نقد بهالوردية." : "No cash moved in this shift."}
            </p>
          )}
        </section>
      </div>
    </Dialog>
  );
}

/** Sales and the cash that should be in the drawer. */
function ShiftFigures({
  shift,
  secondary,
  lang,
}: {
  shift: PosShift;
  secondary: string;
  lang: Lang;
}) {
  const ar = lang === "ar";
  const figures: [string, string][] = [
    [ar ? "المبيعات" : "Sales", formatNumber(shift.salesCount)],
    [ar ? "المقبوض" : "Sales total", formatMoney(shift.salesTotal)],
    [ar ? "متوقع بالدرج USD" : "Expected USD", formatMoney(shift.expectedUsd)],
    [
      ar ? `متوقع بالدرج ${currencyLabel(secondary)}` : `Expected ${currencyLabel(secondary)}`,
      formatMoney(shift.expectedSecondary, secondary),
    ],
  ];
  return (
    <div className="te-sums sc-pos-figures">
      {figures.map(([label, value]) => (
        <div key={label}>
          <div className="sc-muted">{label}</div>
          <div className="sc-strong">{value}</div>
        </div>
      ))}
    </div>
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
  const difference = (diff: number | null, currency: string) => (
    <p
      className={`text-xs ${diff === null ? "sc-muted" : Math.abs(diff) < 0.01 ? "sc-good" : "sc-bad"}`}
    >
      {ar ? "الفرق" : "Difference"}: {diffText(diff, currency)}
    </p>
  );

  if (closed) {
    return (
      // Its own window, so the keyboard starts on Done.
      <Dialog
        key="report"
        title={ar ? "تقرير الوردية" : "Shift report"}
        onClose={() => onClosed(closed)}
        footer={
          <>
            <button
              type="button"
              className="sc-btn is-tall"
              onClick={() => printBillingDocument("receipt")}
            >
              <Printer aria-hidden="true" /> {ar ? "طباعة" : "Print"}
            </button>
            <button
              type="button"
              autoFocus
              className="sc-btn is-tall is-primary"
              onClick={() => onClosed(closed)}
            >
              {ar ? "تم" : "Done"}
            </button>
          </>
        }
      >
        <div className="billing-preview">
          <ShiftReportDocument shift={closed} settings={settings} lang={lang} />
        </div>
        <BillingPrintRoot>
          <ShiftReportDocument shift={closed} settings={settings} lang={lang} />
        </BillingPrintRoot>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={ar ? "إغلاق الوردية" : "Close shift"}
      subtitle={
        ar ? "عدّ النقد في الدرج بكل عملة." : "Count the cash in the drawer in each currency."
      }
      busy={busy}
      typed={Boolean(usd || lbp || notes)}
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className="sc-btn is-tall">
            {ar ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="submit"
            form="pos-close-shift"
            disabled={
              busy || usd === "" || lbp === "" || !(countedUsd >= 0) || !(countedSecondary >= 0)
            }
            className="sc-btn is-tall is-primary"
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? "إغلاق الوردية" : "Close shift"}
          </button>
        </>
      }
    >
      <form id="pos-close-shift" onSubmit={submit} className="grid gap-3.5">
        <ShiftFigures shift={shift} secondary={secondary} lang={lang} />
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <AmountField
              label={ar ? "المعدود بالدولار" : "Counted USD"}
              value={usd}
              onChange={setUsd}
              suffix="USD"
              autoFocus
            />
            {difference(diffUsd, "USD")}
          </div>
          <div className="grid content-start gap-1.5">
            <AmountField
              label={ar ? "المعدود بالليرة" : `Counted ${secondary}`}
              value={lbp}
              onChange={setLbp}
              suffix={currencyLabel(secondary)}
            />
            {difference(diffSecondary, secondary)}
          </div>
        </div>
        <label className="grid gap-1.5">
          <span className="sc-pos-label">{ar ? "ملاحظات" : "Notes"}</span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={1000}
            rows={2}
            className="sc-pos-textarea"
          />
        </label>
      </form>
    </Dialog>
  );
}
