import { useState, type FormEvent } from "react";
import { toast } from "@/dashboard/lib/toast";
import DashboardModal from "@/dashboard/components/DashboardModal";
import type { InventoryRow } from "@/dashboard/data/inventory";
import { setStockLevel, type StockLevel } from "@/dashboard/data/receivingTerms";
import { useLanguage } from "@/dashboard/i18n";
import { scanErrorMessage } from "@/dashboard/lib/receivingScan";

const field =
  "mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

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
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [min, setMin] = useState(level?.min?.toString() ?? "");
  const [max, setMax] = useState(level?.max?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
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
    <DashboardModal
      title={L("Minimum and maximum stock", "الحد الأدنى والأعلى للمخزون")}
      subtitle={[row.productName, row.variantTitle].filter(Boolean).join(" · ")}
      onClose={onClose}
    >
      <form onSubmit={submit} className="grid gap-4 text-sm">
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              [L("Minimum", "الحد الأدنى"), min, setMin],
              [L("Maximum", "الحد الأعلى"), max, setMax],
            ] as const
          ).map(([label, value, set]) => (
            <label key={label} className="font-medium">
              {label}
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={value}
                placeholder={L("Not set", "غير محدد")}
                onChange={(event) => set(event.target.value)}
                className={field}
              />
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {L(
            "Below the minimum, the reorder list suggests filling up to the maximum. Receiving warns when stock goes above it. Leave a field empty to remove it.",
            "تحت الحد الأدنى تقترح قائمة إعادة الطلب التعبئة حتى الحد الأعلى، وعند الاستلام يظهر تنبيه إذا تجاوزه المخزون. اترك الحقل فارغاً لإزالته.",
          )}
        </p>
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
          {L("Save levels", "حفظ الحدود")}
        </button>
      </form>
    </DashboardModal>
  );
}
