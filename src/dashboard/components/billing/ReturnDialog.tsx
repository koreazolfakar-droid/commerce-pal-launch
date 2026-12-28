import { useMemo, useRef, useState } from "react";
import { Loader2, Minus, Plus } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import DashboardModal from "@/dashboard/components/DashboardModal";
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
    <DashboardModal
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
      onClose={onClose}
      size="lg"
    >
      {step === "items" ? (
        <div className="grid gap-4">
          <ul className="divide-y divide-border rounded-xl border border-border">
            {lines.map(({ line, available, openSerials, serialized, quantity, refund }) => (
              <li key={line.id} className="grid gap-2 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      {line.title}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {ar ? "مباع" : "Sold"} {line.quantity} · {ar ? "متاح للإرجاع" : "Returnable"}{" "}
                      {available} ·{" "}
                      {formatMoney(line.allocatedTotal / line.quantity, invoice.currency)}{" "}
                      {ar ? "للوحدة" : "each"}
                    </div>
                  </div>
                  {!serialized ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={ar ? "إنقاص" : "Decrease"}
                        disabled={quantity <= 0}
                        onClick={() => setQuantity(line.id, quantity - 1, available)}
                        className="grid size-10 place-items-center rounded-lg border border-border disabled:opacity-40"
                      >
                        <Minus className="size-4" />
                      </button>
                      <span
                        className="w-8 text-center text-sm font-semibold tabular-nums"
                        aria-live="polite"
                      >
                        {quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={ar ? "زيادة" : "Increase"}
                        disabled={quantity >= available}
                        onClick={() => setQuantity(line.id, quantity + 1, available)}
                        className="grid size-10 place-items-center rounded-lg border border-border disabled:opacity-40"
                      >
                        <Plus className="size-4" />
                      </button>
                    </div>
                  ) : null}
                </div>
                {serialized ? (
                  <div className="flex flex-wrap gap-2">
                    {openSerials.length === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        {ar ? "كل الأجهزة أُرجعت." : "All devices returned."}
                      </span>
                    ) : (
                      openSerials.map((serial) => {
                        const checked = serials[line.id]?.includes(serial) ?? false;
                        return (
                          <label
                            key={serial}
                            className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold ${checked ? "border-primary bg-primary/10" : "border-border"}`}
                            dir="ltr"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSerial(line.id, serial)}
                            />
                            {serial}
                          </label>
                        );
                      })
                    )}
                  </div>
                ) : null}
                {quantity > 0 ? (
                  <div className="text-end text-xs font-semibold tabular-nums text-foreground">
                    {ar ? "المسترد" : "Refund"}: {formatMoney(refund, invoice.currency)}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            {ar ? "سبب الإرجاع" : "Reason"}
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              className="h-11 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={restock}
              onChange={(event) => setRestock(event.target.checked)}
            />
            {ar ? "أعد الأصناف إلى المخزون" : "Put the items back in stock"}
          </label>
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <div className="text-sm">
              <span className="text-muted-foreground">
                {ar ? "إجمالي المسترد" : "Refund total"}{" "}
              </span>
              <span className="text-lg font-bold tabular-nums text-foreground">
                {formatMoney(refundTotal, invoice.currency)}
              </span>
            </div>
            <button
              type="button"
              disabled={selected.length === 0 || reason.trim().length < 2}
              onClick={() => {
                setTenders([]);
                setStep("refund");
              }}
              className="dashboard-button dashboard-button-primary h-11"
            >
              {ar ? "متابعة" : "Continue"}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          <TenderEditor
            amountDue={refundTotal}
            settings={settings}
            tenders={tenders}
            onChange={setTenders}
            mode="exact"
            lang={lang}
          />
          <div className="flex justify-between gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={() => setStep("items")}
              className="dashboard-button h-11"
            >
              {ar ? "رجوع" : "Back"}
            </button>
            <button
              type="button"
              disabled={busy || (refundTotal > 0 && !refundExact)}
              onClick={() => void submit()}
              className="dashboard-button dashboard-button-primary h-11"
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {ar ? "تأكيد الإرجاع" : "Confirm return"}
            </button>
          </div>
        </div>
      )}
    </DashboardModal>
  );
}
