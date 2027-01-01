import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { RecordCard } from "@/dashboard/components/orders/RecordPage";
import FormDialog from "@/dashboard/components/purchasing/FormDialog";
import { PurchaseInput, PurchaseTextarea } from "@/dashboard/components/purchasing/PurchaseField";
import {
  addReceivingGift,
  removeReceivingGift,
  type ReceivingGift,
} from "@/dashboard/data/receivingTerms";
import { useLanguage } from "@/dashboard/i18n";
import { normalizeScanCode, scanErrorMessage } from "@/dashboard/lib/receivingScan";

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
    <>
      <RecordCard
        title={L("Gifts outside the order", "هدايا خارج الطلب")}
        className="sc-pu-print-off"
        aside={
          editable ? (
            <button type="button" className="sc-link" onClick={() => setAdding(true)}>
              <Plus className="size-3.5" aria-hidden="true" />
              {L("Add a gift", "إضافة هدية")}
            </button>
          ) : null
        }
      >
        {gifts.length ? (
          <ul className="sc-pu-files">
            {gifts.map((gift) => (
              <li key={gift.id} data-testid="receiving-gift">
                <span className="grow">
                  <bdi className="sc-strong">{gift.title}</bdi>
                  <span className="sc-sub-line">
                    <bdi>{gift.reason}</bdi>
                  </span>
                </span>
                <bdi dir="ltr" className="sc-strong">
                  × {gift.quantity}
                </bdi>
                {editable ? (
                  <button
                    type="button"
                    className="sc-btn is-icon is-ghost"
                    disabled={busy}
                    onClick={() => void remove(gift)}
                    aria-label={L(`Remove ${gift.title}`, `حذف ${gift.title}`)}
                    title={L("Remove", "حذف")}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="sc-muted">
            {L(
              "Free products that are not on the order. They enter stock at zero cost when the receipt is approved.",
              "منتجات مجانية مش موجودة بالطلب. بتدخل المخزون بتكلفة صفر لما يُعتمد الاستلام.",
            )}
          </p>
        )}
      </RecordCard>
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
    </>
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

  async function submit() {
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
    <FormDialog
      title={L("Add a gift", "إضافة هدية")}
      subtitle={L(
        "For a product that is not on the order. Your name is saved with it.",
        "لمنتج مش موجود بالطلب. اسمك بينحفظ معها.",
      )}
      submitLabel={L("Add gift", "إضافة الهدية")}
      busy={saving}
      typed={Boolean(code || reason)}
      error={error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <PurchaseInput
        label={L("Scan the barcode, or type the SKU", "امسح الباركود أو اكتب SKU")}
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
      />
      <PurchaseInput
        label={L("Quantity", "الكمية")}
        ref={quantityRef}
        required
        type="number"
        min={1}
        max={10000}
        step={1}
        inputMode="numeric"
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
      />
      <PurchaseTextarea
        label={L("Reason", "السبب")}
        required
        value={reason}
        placeholder={L("Promotion from the supplier", "عرض من المورّد")}
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  );
}
