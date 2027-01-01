import { useMemo, useRef, useState } from "react";
import { Loader2, Minus, Plus } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import Dialog from "@/dashboard/components/page/Dialog";
import {
  billingErrorMessage,
  createPosReturn,
  newIdempotencyKey,
  type BillingSettings,
  type Invoice,
} from "@/dashboard/data/billing";
import { formatMoney } from "@/dashboard/lib/billingFormat";
import { lineRefund, roundMoney, summarizeTenders, type PosTender } from "@/dashboard/lib/posCart";
import { TenderEditor } from "./TenderEditor";

type Lang = "en" | "ar";

export function ReturnDialog({
  invoice,
  settings,
  shiftId,
  lang,
  onClose,
  onDone,
}: {
  invoice: Invoice;
  settings: BillingSettings;
  shiftId: string | null;
  lang: Lang;
  onClose: () => void;
  onDone: (creditNote: Invoice) => void;
}) {
  const ar = lang === "ar";
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [serials, setSerials] = useState<Record<string, string[]>>({});
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);
  const [step, setStep] = useState<"items" | "refund">("items");
  const [tenders, setTenders] = useState<PosTender[]>([]);
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(newIdempotencyKey("return"));

  const lines = invoice.lines.map((line) => {
    const available = line.quantity - line.returnedQuantity;
    const returnedSerials = new Set(line.returnedSerials.map((value) => value.toLowerCase()));
    const openSerials = line.serials.filter((value) => !returnedSerials.has(value.toLowerCase()));
    const serialized = line.serials.length > 0;
    const quantity = serialized ? (serials[line.id]?.length ?? 0) : (quantities[line.id] ?? 0);
    return {
      line,
      available,
      openSerials,
      serialized,
      quantity,
      refund: lineRefund(line, quantity),
    };
  });
  const selected = lines.filter((entry) => entry.quantity > 0);
  const refundTotal = roundMoney(selected.reduce((sum, entry) => sum + entry.refund, 0));
  const tenderSummary = useMemo(
    () => summarizeTenders(tenders, refundTotal, settings),
    [tenders, refundTotal, settings],
  );
  const refundExact = Math.abs(tenderSummary.paid - refundTotal) <= tenderSummary.tolerance;

  const setQuantity = (lineId: string, value: number, max: number) =>
    setQuantities((current) => ({ ...current, [lineId]: Math.max(0, Math.min(max, value)) }));
  const toggleSerial = (lineId: string, serial: string) =>
    setSerials((current) => {
      const list = current[lineId] ?? [];
      return {
        ...current,
        [lineId]: list.includes(serial)
          ? list.filter((value) => value !== serial)
          : [...list, serial],
      };
    });

  const submit = async () => {
    setBusy(true);
    try {
      const note = await createPosReturn({
        idempotency_key: keyRef.current,
        invoice_id: invoice.id,
        shift_id: shiftId,
        reason: reason.trim(),
        restock,
        lines: selected.map((entry) => ({
          line_id: entry.line.id,
          quantity: entry.quantity,
          serials: entry.serialized ? (serials[entry.line.id] ?? []) : [],
        })),
        refunds: tenders.map((tender) => ({
          method: tender.method,
          currency: tender.currency,
          amount: roundMoney(tender.amount),
          reference: tender.reference || null,
        })),
      });
      toast.success(ar ? `صدر إشعار دائن ${note.number}.` : `Credit note ${note.number} issued.`);
      onDone(note);
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      wide
      title={ar ? `إرجاع من ${invoice.number}` : `Return from ${invoice.number}`}
      subtitle={
        step === "items"
          ? ar
            ? "اختر الأصناف والكمية المرتجعة."
            : "Choose the items and quantities coming back."
          : ar
            ? "كيف تُرجع المبلغ للزبون؟"
            : "How is the customer refunded?"
      }
      busy={busy}
      typed={selected.length > 0 || Boolean(reason)}
      onClose={onClose}
      footer={
        step === "items" ? (
          <>
            <span className="me-auto self-center">
              <span className="sc-muted">{ar ? "إجمالي المسترد" : "Refund total"} </span>
              <strong className="font-semibold">
                {formatMoney(refundTotal, invoice.currency)}
              </strong>
            </span>
            <button
              type="button"
              disabled={selected.length === 0 || reason.trim().length < 2}
              onClick={() => {
                setTenders([]);
                setStep("refund");
              }}
              className="sc-btn is-tall is-primary"
            >
              {ar ? "متابعة" : "Continue"}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep("items")}
              className="sc-btn is-tall"
            >
              {ar ? "رجوع" : "Back"}
            </button>
            <button
              type="button"
              disabled={busy || (refundTotal > 0 && !refundExact)}
              onClick={() => void submit()}
              className="sc-btn is-tall is-primary"
            >
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {ar ? "تأكيد الإرجاع" : "Confirm return"}
            </button>
          </>
        )
      }
    >
      {step === "items" ? (
        <div className="grid gap-3">
          <ul className="sc-lines !mt-0">
            {lines.map(({ line, available, openSerials, serialized, quantity, refund }) => (
              <li key={line.id} className="grid gap-2">
                <div className="sc-side-row">
                  <div className="grow">
                    <span className="sc-strong block w-fit max-w-full" dir="auto">
                      {line.title}
                    </span>
                    <span className="sc-sub-line">
                      {ar ? "مباع" : "Sold"} {line.quantity} · {ar ? "متاح للإرجاع" : "Returnable"}{" "}
                      {available} ·{" "}
                      {formatMoney(line.allocatedTotal / line.quantity, invoice.currency)}{" "}
                      {ar ? "للوحدة" : "each"}
                    </span>
                    {quantity > 0 ? (
                      <span className="sc-sub-line">
                        {ar ? "المسترد" : "Refund"}: {formatMoney(refund, invoice.currency)}
                      </span>
                    ) : null}
                  </div>
                  {!serialized ? (
                    <>
                      <button
                        type="button"
                        aria-label={ar ? "إنقاص" : "Decrease"}
                        disabled={quantity <= 0}
                        onClick={() => setQuantity(line.id, quantity - 1, available)}
                        className="sc-btn is-icon"
                      >
                        <Minus aria-hidden="true" />
                      </button>
                      <span className="sc-strong w-6 text-center tabular-nums" aria-live="polite">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={ar ? "زيادة" : "Increase"}
                        disabled={quantity >= available}
                        onClick={() => setQuantity(line.id, quantity + 1, available)}
                        className="sc-btn is-icon"
                      >
                        <Plus aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </div>
                {serialized ? (
                  openSerials.length === 0 ? (
                    <span className="sc-muted">
                      {ar ? "كل الأجهزة أُرجعت." : "All devices returned."}
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {openSerials.map((serial) => (
                        <label key={serial} className="sc-btn cursor-pointer" dir="ltr">
                          <input
                            type="checkbox"
                            className="sc-check"
                            checked={serials[line.id]?.includes(serial) ?? false}
                            onChange={() => toggleSerial(line.id, serial)}
                          />
                          {serial}
                        </label>
                      ))}
                    </div>
                  )
                ) : null}
              </li>
            ))}
          </ul>
          <label className="grid gap-1.5">
            <span className="sc-ink2 text-[12.5px] font-medium">
              {ar ? "سبب الإرجاع" : "Reason"}
            </span>
            <span className="sc-field">
              <input
                className="sc-field-input"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={500}
              />
            </span>
          </label>
          <label className="flex min-h-9 cursor-pointer items-center gap-2.5 max-lg:min-h-11">
            <input
              type="checkbox"
              className="sc-check"
              checked={restock}
              onChange={(event) => setRestock(event.target.checked)}
            />
            {ar ? "أعد الأصناف إلى المخزون" : "Put the items back in stock"}
          </label>
        </div>
      ) : (
        <TenderEditor
          amountDue={refundTotal}
          settings={settings}
          tenders={tenders}
          onChange={setTenders}
          mode="exact"
          lang={lang}
        />
      )}
    </Dialog>
  );
}
