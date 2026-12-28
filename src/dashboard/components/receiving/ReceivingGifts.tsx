import { useRef, useState, type FormEvent } from "react";
import { Gift, Plus, Trash2 } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import DashboardModal from "@/dashboard/components/DashboardModal";
import {
  addReceivingGift,
  removeReceivingGift,
  type ReceivingGift,
} from "@/dashboard/data/receivingTerms";
import { useLanguage } from "@/dashboard/i18n";
import { normalizeScanCode, scanErrorMessage } from "@/dashboard/lib/receivingScan";

const field =
  "mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

/** Free products the supplier added outside the order. They enter stock at zero cost on approval. */
export function ReceivingGifts({
  receivingId,
  gifts,
  editable,
  onChanged,
}: {
  receivingId: string;
  gifts: ReceivingGift[];
  editable: boolean;
  onChanged: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove(gift: ReceivingGift) {
    if (!window.confirm(L(`Remove ${gift.title}?`, `حذف ${gift.title}؟`))) return;
    setBusy(true);
    try {
      await removeReceivingGift(gift.id);
      onChanged();
    } catch (error) {
      toast.error(scanErrorMessage(error, ar));
    } finally {
      setBusy(false);
    }
  }

  if (!editable && !gifts.length) return null;
  return (
    <section
      aria-label={L("Gifts from the supplier", "هدايا المورّد")}
      className="mt-5 rounded-2xl border border-border bg-card text-card-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Gift className="size-4" aria-hidden="true" />
            {L("Gifts outside the order", "هدايا خارج الطلب")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {L(
              "They enter stock at zero cost when the receipt is approved.",
              "تدخل المخزون بتكلفة صفر عند اعتماد الاستلام.",
            )}
          </p>
        </div>
        {editable ? (
          <button type="button" className="dashboard-button" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden="true" />
            {L("Add a gift", "إضافة هدية")}
          </button>
        ) : null}
      </div>
      {gifts.length ? (
        <ul className="divide-y divide-border">
          {gifts.map((gift) => (
            <li
              key={gift.id}
              data-testid="receiving-gift"
              className="flex items-center gap-3 px-4 py-3 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{gift.title}</p>
                <p className="break-words text-xs text-muted-foreground">{gift.reason}</p>
              </div>
              <span dir="ltr" className="font-bold tabular-nums">
                × {gift.quantity}
              </span>
              {editable ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void remove(gift)}
                  aria-label={L(`Remove ${gift.title}`, `حذف ${gift.title}`)}
                  className="dashboard-button !w-11 !p-0 text-destructive"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-4 text-sm text-muted-foreground">
          {L("No gifts on this receipt.", "لا هدايا على هذا الاستلام.")}
        </p>
      )}
      {adding ? (
        <GiftDialog
          receivingId={receivingId}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      ) : null}
    </section>
  );
}

function GiftDialog({
  receivingId,
  onClose,
  onSaved,
}: {
  receivingId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [code, setCode] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const quantityRef = useRef<HTMLInputElement>(null);
  // Repeating a call whose answer was lost must not add the gift twice.
  const sent = useRef({ body: "", id: "" });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const gift = {
      code: normalizeScanCode(code).code,
      quantity: Number(quantity),
      reason: reason.trim(),
    };
    const body = JSON.stringify(gift);
    if (sent.current.body !== body) sent.current = { body, id: crypto.randomUUID() };
    setSaving(true);
    setError("");
    try {
      const saved = await addReceivingGift({
        receivingId,
        requestId: sent.current.id,
        ...gift,
      });
      toast.success(L(`${saved.title} added as a gift.`, `أُضيف ${saved.title} كهدية.`));
      onSaved();
    } catch (failure) {
      setError(scanErrorMessage(failure, ar));
      setSaving(false);
    }
  }

  return (
    <DashboardModal
      title={L("Add a gift", "إضافة هدية")}
      subtitle={L(
        "For a product that is not on the order. Your name is saved with it.",
        "لمنتج غير موجود بالطلب. يُحفظ اسمك معها.",
      )}
      onClose={onClose}
    >
      <form onSubmit={submit} className="grid gap-4 text-sm">
        <label className="font-medium">
          {L("Scan the barcode, or type the SKU", "امسح الباركود أو اكتب SKU")}
          <input
            required
            autoFocus
            dir="ltr"
            autoComplete="off"
            value={code}
            maxLength={120}
            onChange={(event) => setCode(event.target.value)}
            onKeyDown={(event) => {
              // A USB scanner ends with Enter: go on to the quantity.
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (code.trim()) quantityRef.current?.select();
            }}
            className={field}
          />
        </label>
        <label className="font-medium">
          {L("Quantity", "الكمية")}
          <input
            ref={quantityRef}
            required
            type="number"
            min={1}
            max={10000}
            step={1}
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            className={field}
          />
        </label>
        <label className="font-medium">
          {L("Reason", "السبب")}
          <textarea
            required
            maxLength={500}
            rows={2}
            value={reason}
            placeholder={L("Promotion from the supplier", "عرض من المورّد")}
            onChange={(event) => setReason(event.target.value)}
            className={`${field} h-auto py-2.5`}
          />
        </label>
        {error ? (
          <p role="alert" className="font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={saving}
          className="dashboard-button dashboard-button-primary"
        >
          {L("Add gift", "إضافة الهدية")}
        </button>
      </form>
    </DashboardModal>
  );
}
