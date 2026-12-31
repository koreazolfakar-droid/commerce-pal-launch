import { useId, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import Dialog from "@/dashboard/components/page/Dialog";
import { toast } from "@/dashboard/lib/toast";
import type { InventoryRow } from "@/dashboard/data/inventory";
import { setStockLevel, type StockLevel } from "@/dashboard/data/receivingTerms";
import { useLanguage } from "@/dashboard/i18n";
import { shownVariantName } from "@/dashboard/lib/inventoryRows";
import { scanErrorMessage } from "@/dashboard/lib/receivingScan";

export default function StockLevelDialog({
  row,
  level,
  onClose,
  onSaved,
}: {
  row: InventoryRow;
  level: StockLevel | undefined;
  onClose: () => void;
  onSaved: (level: StockLevel) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const formId = useId();
  const [min, setMin] = useState(level?.min?.toString() ?? "");
  const [max, setMax] = useState(level?.max?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const typed = min !== (level?.min?.toString() ?? "") || max !== (level?.max?.toString() ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const next: StockLevel = {
      variantId: row.variantId,
      min: min.trim() ? Number(min) : null,
      max: max.trim() ? Number(max) : null,
    };
    setSaving(true);
    setError("");
    try {
      await setStockLevel(next);
      toast.success(L("Stock levels saved.", "حُفظت حدود المخزون."));
      onSaved(next);
    } catch (failure) {
      setError(scanErrorMessage(failure, ar));
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={L("Minimum and maximum stock", "الحد الأدنى والأعلى للمخزون")}
      subtitle={<bdi>{[row.productName, shownVariantName(row)].filter(Boolean).join(" · ")}</bdi>}
      busy={saving}
      typed={typed}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" disabled={saving} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving}
            className="sc-btn is-tall is-primary"
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {L("Save levels", "حفظ الحدود")}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="sc-inv-form">
        <div className="sc-inv-form-pair">
          {(
            [
              [L("Minimum", "الحد الأدنى"), min, setMin],
              [L("Maximum", "الحد الأعلى"), max, setMax],
            ] as const
          ).map(([label, value, set]) => (
            <label key={label} className="sc-field-line">
              <span>{label}</span>
              <span className="sc-field">
                <input
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={value}
                  placeholder={L("Not set", "غير محدد")}
                  onChange={(event) => set(event.target.value)}
                  className="sc-field-input"
                />
              </span>
            </label>
          ))}
        </div>
        <p className="sc-muted">
          {L(
            "Below the minimum, the reorder list suggests filling up to the maximum. Receiving warns when stock goes above it. Leave a field empty to remove it.",
            "تحت الحد الأدنى تقترح قائمة إعادة الطلب التعبئة حتى الحد الأعلى، وعند الاستلام يظهر تنبيه إذا تجاوزه المخزون. اترك الحقل فارغاً لإزالته.",
          )}
        </p>
        {error ? (
          <p role="alert" className="sc-notice" data-tone="bad">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
