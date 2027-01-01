import { Loader2, Percent } from "lucide-react";
import { useRef, useState } from "react";
import { NumberChoice } from "@/dashboard/components/homepage/fields";
import Dialog from "@/dashboard/components/page/Dialog";
import {
  loadDealVariants,
  saveDealVariantPrice,
  type DealVariant,
} from "@/dashboard/data/dealPricing";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { calculateDealPrice } from "@/lib/dealsSelection";

/** The discount of one product: a button in its row, and a window with the sums. */
export function DealPriceEditor({
  productId,
  productName,
  onSaved,
}: {
  productId: string;
  productName: string;
  onSaved: () => void;
}) {
  const { lang } = useLanguage();
  const label = (en: string, ar: string) => (lang === "ar" ? ar : en);
  const [open, setOpen] = useState(false);
  const [variants, setVariants] = useState<DealVariant[]>([]);
  const [variantId, setVariantId] = useState("");
  const [percent, setPercent] = useState("");
  const [busy, setBusy] = useState<"" | "loading" | "saving">("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const variant = variants.find((item) => item.id === variantId);
  const preview = variant
    ? calculateDealPrice(variant.price, variant.compareAt, Number(percent))
    : null;

  async function load() {
    if (lock.current) return;
    lock.current = true;
    setBusy("loading");
    setOpen(true);
    setError("");
    try {
      const rows = await loadDealVariants(productId);
      setVariants(rows);
      setVariantId(rows.length === 1 ? rows[0]!.id : "");
      setPercent("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      lock.current = false;
      setBusy("");
    }
  }

  async function apply() {
    if (lock.current || !variant || !preview) return;
    lock.current = true;
    setBusy("saving");
    setError("");
    try {
      await saveDealVariantPrice(productId, variant, Number(percent));
      toast.success("Price saved to the catalog.");
      setVariants([]);
      setVariantId("");
      setPercent("");
      setOpen(false);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      lock.current = false;
      setBusy("");
    }
  }

  return (
    <>
      <button
        type="button"
        className="sc-btn hp-deal-discount"
        aria-label={`${label("Set discount (%)", "تحديد نسبة الخصم (%)")}: ${productName}`}
        onClick={() => void load()}
      >
        <Percent aria-hidden="true" />
        <span>{label("Discount", "الخصم")}</span>
      </button>
      {open ? (
        <Dialog
          title={label("Discount price", "سعر العرض")}
          subtitle={<bdi>{productName}</bdi>}
          busy={busy === "saving"}
          typed={Boolean(percent)}
          onClose={() => setOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="sc-btn is-tall"
                disabled={busy === "saving"}
                onClick={() => setOpen(false)}
              >
                {label("Cancel", "إلغاء")}
              </button>
              <button
                type="button"
                className="sc-btn is-tall is-primary"
                disabled={Boolean(busy) || !preview}
                aria-busy={busy === "saving"}
                onClick={() => void apply()}
              >
                {busy === "saving" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {label("Apply discount", "تطبيق الخصم")}
              </button>
            </>
          }
        >
          <div className="hp-stack">
            {busy === "loading" ? (
              <p role="status" className="sc-muted sc-inline">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {label("Loading prices…", "عم نحمّل الأسعار…")}
              </p>
            ) : null}
            {error ? (
              <div role="alert" className="sc-notice" data-tone="bad">
                <span className="grow">{localizeMessage(error)}</span>
                <button
                  type="button"
                  className="sc-link"
                  disabled={Boolean(busy)}
                  onClick={() => void load()}
                >
                  {label("Reload prices", "إعادة تحميل الأسعار")}
                </button>
              </div>
            ) : null}
            {!busy && !error && !variants.length ? (
              <p className="sc-muted">
                {label(
                  "This product has no active version to price.",
                  "ما في نسخة نشطة من هالمنتج لتسعيرها.",
                )}
              </p>
            ) : null}
            {variants.length > 1 ? (
              <label className="hp-field">
                <span>{label("Choose variant", "اختر إصدار المنتج")}</span>
                <select
                  value={variantId}
                  disabled={Boolean(busy)}
                  onChange={(event) => {
                    setVariantId(event.target.value);
                    setPercent("");
                  }}
                >
                  <option value="">{label("Select variant", "اختر إصداراً")}</option>
                  {variants.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} · {formatMoney(item.price)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {variant ? (
              <>
                <label className="hp-field">
                  <span>{label("Discount percentage (%)", "نسبة الخصم (%)")}</span>
                  <input
                    type="number"
                    min="0.01"
                    max="99.99"
                    step="0.01"
                    inputMode="decimal"
                    value={percent}
                    disabled={Boolean(busy)}
                    placeholder="10"
                    onChange={(event) => setPercent(event.target.value)}
                  />
                </label>
                <NumberChoice
                  label={label("Common discounts", "خصومات شائعة")}
                  values={[5, 10, 15, 20, 25]}
                  suffix="%"
                  value={Number(percent)}
                  disabled={Boolean(busy)}
                  onChange={(value) => setPercent(String(value))}
                />
                <dl className="hp-sums" aria-live="polite">
                  <div>
                    <dt>{label("Current price", "السعر الحالي")}</dt>
                    <dd>{formatMoney(variant.price)}</dd>
                  </div>
                  {preview ? (
                    <>
                      <div>
                        <dt>{label("Original price", "السعر الأصلي")}</dt>
                        <dd>
                          <del>{formatMoney(preview.original)}</del>
                        </dd>
                      </div>
                      <div>
                        <dt>{label("Customer saves", "توفير الزبون")}</dt>
                        <dd>{formatMoney(preview.savings)}</dd>
                      </div>
                      <div className="is-total">
                        <dt>{label("New price", "السعر الجديد")}</dt>
                        <dd>{formatMoney(preview.price)}</dd>
                      </div>
                    </>
                  ) : null}
                </dl>
                <p className="sc-notice">
                  {label(
                    "Apply changes the actual catalog price immediately. Ending the homepage schedule does not restore it.",
                    "التطبيق بيغيّر سعر الكتالوج الفعلي فوراً. لما تخلص جدولة العروض ما بيرجع السعر لحالو.",
                  )}
                </p>
              </>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
