import Dialog from "@/dashboard/components/page/Dialog";
import Thumb from "@/dashboard/components/page/Thumb";
import { loadBulkVariants, saveBulkPrices, type BulkVariant } from "@/dashboard/data/bulkProducts";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { setInventoryStock } from "@/dashboard/data/inventory";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import { broadcastStorefrontRefresh, invalidateNativeStoreCache } from "@/lib/nativeStore";
import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

type Props = {
  products: DashboardProduct[];
  onClose: () => void;
  /** Something was saved: the list should reload. */
  onSaved: () => void;
};
type Mode = "set" | "up" | "down";

const cents = (value: number) => Math.round(value * 100) / 100;

function useBulkVariants(products: DashboardProduct[]) {
  const [variants, setVariants] = useState<BulkVariant[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  // The chosen products are fixed while the dialog is open.
  const ids = products.map((product) => product.id).join(",");
  useEffect(() => {
    let current = true;
    setVariants(null);
    setError("");
    loadBulkVariants(ids.split(","))
      .then((rows) => current && setVariants(rows))
      .catch(
        (cause: unknown) =>
          current &&
          setError(cause instanceof Error ? cause.message : "Unable to load the versions."),
      );
    return () => {
      current = false;
    };
  }, [ids, attempt]);
  /** After a refusal: the numbers as they are now, keeping what was typed. */
  const refresh = async () => {
    try {
      setVariants(await loadBulkVariants(ids.split(",")));
    } catch {
      // The list already on screen stays; the reason of the refusal is shown.
    }
  };
  return { variants, error, refresh, reload: () => setAttempt((value) => value + 1) };
}

function LoadState({ error, onRetry }: { error: string; onRetry: () => void }) {
  const { t } = useLanguage();
  return error ? (
    <div className="sc-notice" data-tone="bad" role="alert">
      <span className="grow">{localizeMessage(error)}</span>
      <button type="button" className="sc-link" onClick={onRetry}>
        {t("Retry")}
      </button>
    </div>
  ) : (
    <p role="status" className="sc-inline sc-muted py-6">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t("Loading products...")}
    </p>
  );
}

function VersionName({ product, variant }: { product?: DashboardProduct; variant: BulkVariant }) {
  const version = shownVariantTitle(variant.title);
  return (
    <div className="grow">
      <span className="sc-one-line sc-strong" dir="auto">
        {product?.name ?? variant.title}
      </span>
      {version ? (
        <span className="sc-sub-line">
          <bdi>{version}</bdi>
        </span>
      ) : null}
    </div>
  );
}

function NoVersions() {
  const { lang } = useLanguage();
  return (
    <p className="sc-muted py-6">
      {lang === "ar"
        ? "هالمنتجات ما إلها نسخ بعد. افتح المنتج واحفظو مرة لينعمل إلو نسخة."
        : "These products have no versions yet. Open the product and save it once to create one."}
    </p>
  );
}

/** One price rule for every version of the chosen products, shown before it is saved. */
export function BulkPriceDialog({ products, onClose, onSaved }: Props) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { variants, error, refresh, reload } = useBulkVariants(products);
  const [mode, setMode] = useState<Mode>("up");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Set<string>>(new Set());
  const byId = useMemo(() => new Map(products.map((row) => [row.id, row])), [products]);
  const value = Number(amount);
  const valid =
    amount.trim() !== "" &&
    Number.isFinite(value) &&
    value > 0 &&
    (mode !== "set" || cents(value) >= 0.01) &&
    (mode !== "down" || value < 100) &&
    (mode !== "up" || value <= 1000) &&
    value <= 9_999_999;
  const plan = useMemo(
    () =>
      (variants ?? []).map((variant) => {
        const price = !valid
          ? variant.price
          : cents(
              mode === "set"
                ? value
                : variant.price * (1 + ((mode === "up" ? 1 : -1) * value) / 100),
            );
        return {
          variant,
          price,
          changed: valid && price !== variant.price,
          // The crossed-out price must stay above the price, and nothing is free.
          blocked:
            valid && price <= 0
              ? ("zero" as const)
              : variant.compareAt !== null && price > variant.compareAt
                ? ("compare" as const)
                : null,
        };
      }),
    [mode, valid, value, variants],
  );
  const blockedProducts = new Set(
    plan.filter((row) => row.blocked).map((row) => row.variant.productId),
  );
  const changes = plan.filter(
    (row) =>
      row.changed &&
      !blockedProducts.has(row.variant.productId) &&
      !done.has(row.variant.productId),
  );
  const money = (price: number) => formatMoney(price, "USD");

  const save = async () => {
    if (!changes.length || saving) return;
    setSaving(true);
    setProblems({});
    const failed: Record<string, string> = {};
    const saved = new Set(done);
    const ids = [...new Set(changes.map((row) => row.variant.productId))];
    for (const id of ids) {
      try {
        await saveBulkPrices(
          id,
          changes.filter((row) => row.variant.productId === id),
        );
        saved.add(id);
      } catch (cause) {
        failed[id] = cause instanceof Error ? cause.message : "Unable to save.";
      }
    }
    const count = saved.size - done.size;
    if (count) {
      invalidateNativeStoreCache();
      broadcastStorefrontRefresh();
      onSaved();
      toast.success(
        ar
          ? `تغيّر سعر ${count} منتج.`
          : `${count} product ${count === 1 ? "price" : "prices"} changed.`,
      );
    }
    if (Object.keys(failed).length) {
      setDone(saved);
      setProblems(failed);
      await refresh();
      toast.error(
        ar
          ? `${Object.keys(failed).length} منتج ما تغيّر سعرو. السبب مكتوب تحت اسمو.`
          : `${Object.keys(failed).length} products kept their price. The reason is under each name.`,
      );
      setSaving(false);
    } else onClose();
  };

  return (
    <Dialog
      title={ar ? "تعديل السعر" : "Edit price"}
      subtitle={
        ar
          ? `${products.length} منتج محدّد، مع كل نسخهن.`
          : `${products.length} selected products, with all their versions.`
      }
      busy={saving}
      typed={amount !== ""}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" disabled={saving} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={saving || !changes.length}
            onClick={() => void save()}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? `غيّر سعر ${changes.length} نسخة` : `Change ${changes.length} prices`}
          </button>
        </>
      }
    >
      <div className="sc-tools">
        <div className="sc-seg" role="group" aria-label={ar ? "طريقة التعديل" : "How to change"}>
          {(
            [
              ["up", ar ? "زيادة %" : "Raise %"],
              ["down", ar ? "تخفيض %" : "Lower %"],
              ["set", ar ? "سعر واحد" : "One price"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              disabled={saving}
              onClick={() => {
                // 1000 dollars must never turn into 1000 percent.
                if ((mode === "set") !== (key === "set")) setAmount("");
                setMode(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="sc-field grow">
          <span className="sr-only">
            {mode === "set" ? (ar ? "السعر بالدولار" : "Price in USD") : ar ? "النسبة" : "Percent"}
          </span>
          <input
            className="sc-field-input"
            type="number"
            inputMode="decimal"
            min="0"
            step={mode === "set" ? "0.01" : "0.1"}
            dir="ltr"
            autoFocus
            value={amount}
            disabled={saving}
            placeholder={mode === "set" ? "0.00" : "10"}
            onChange={(event) => setAmount(event.target.value)}
          />
          <span aria-hidden="true">{mode === "set" ? "$" : "%"}</span>
        </label>
      </div>
      {variants && !variants.length ? (
        <NoVersions />
      ) : variants ? (
        <ul className="sc-lines">
          {plan.map(({ variant, price, changed, blocked }) => (
            <li key={variant.id} className="sc-side-row">
              <Thumb src={byId.get(variant.productId)?.image} size={36} />
              <div className="grow min-w-0">
                <VersionName product={byId.get(variant.productId)} variant={variant} />
                {blocked || problems[variant.productId] ? (
                  <span className="sc-sub-line sc-bad">
                    {blocked === "zero"
                      ? ar
                        ? "بيصير السعر صفر، فالمنتج ما رح يتغيّر."
                        : "The price would become zero, so this product stays as it is."
                      : blocked
                        ? ar
                          ? `أعلى من السعر قبل الخصم (\u2066${money(variant.compareAt ?? 0)}\u2069)، فالمنتج ما رح يتغيّر.`
                          : `Above the price before discount (${money(variant.compareAt ?? 0)}), so this product stays as it is.`
                        : localizeMessage(problems[variant.productId])}
                  </span>
                ) : null}
              </div>
              <span className="sc-price-change">
                {done.has(variant.productId) ? (
                  <span className="sc-good">{ar ? "انحفظ" : "Saved"}</span>
                ) : (
                  <>
                    <bdi
                      dir="ltr"
                      className={
                        changed && !blockedProducts.has(variant.productId) ? "is-old" : "sc-strong"
                      }
                    >
                      {money(variant.price)}
                    </bdi>
                    {changed && !blockedProducts.has(variant.productId) ? (
                      <bdi dir="ltr" className="sc-strong">
                        {money(price)}
                      </bdi>
                    ) : null}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <LoadState error={error} onRetry={reload} />
      )}
    </Dialog>
  );
}

/** The counted stock of every version of the chosen products, in one sheet. */
export function BulkStockDialog({ products, onClose, onSaved }: Props) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { variants, error, refresh, reload } = useBulkVariants(products);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Record<string, number>>({});
  const byId = useMemo(() => new Map(products.map((row) => [row.id, row])), [products]);
  const isCount = (text: string) => /^\d{1,7}$/.test(text.trim());
  const stockOf = (variant: BulkVariant) => done[variant.id] ?? variant.stock;
  const changes = (variants ?? []).filter((variant) => {
    const draft = drafts[variant.id];
    return draft !== undefined && isCount(draft) && Number(draft) !== stockOf(variant);
  });
  const invalid = Object.values(drafts).some((draft) => !isCount(draft));

  const save = async () => {
    if (!changes.length || invalid || saving) return;
    setSaving(true);
    setProblems({});
    const failed: Record<string, string> = {};
    const saved: Record<string, number> = { ...done };
    let count = 0;
    for (const variant of changes) {
      try {
        saved[variant.id] = await setInventoryStock(
          { productId: variant.productId, variantId: variant.id, stock: stockOf(variant) },
          Number(drafts[variant.id]),
          "Products page stock edit",
        );
        count += 1;
      } catch (cause) {
        failed[variant.id] = cause instanceof Error ? cause.message : "Unable to save.";
      }
    }
    setDone(saved);
    if (count) {
      onSaved();
      toast.success(
        ar
          ? `تعدّل مخزون ${count} نسخة.`
          : `Stock saved for ${count} ${count === 1 ? "version" : "versions"}.`,
      );
    }
    if (Object.keys(failed).length) {
      setProblems(failed);
      // The refused counts are read again, so the next try starts from the truth.
      await refresh();
      setDone({});
      setSaving(false);
      toast.error(
        ar
          ? `${Object.keys(failed).length} نسخة ما انحفظت. السبب مكتوب تحت اسمها.`
          : `${Object.keys(failed).length} versions were not saved. The reason is under each name.`,
      );
    } else onClose();
  };

  return (
    <Dialog
      title={ar ? "تعديل المخزون" : "Edit stock"}
      subtitle={
        ar
          ? "اكتب الكمية الموجودة عندك هلّق. كل تغيير بينكتب بسجل المخزون."
          : "Type how many you have now. Every change goes into the stock history."
      }
      busy={saving}
      typed={Object.keys(drafts).length > 0}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" disabled={saving} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={saving || invalid || !changes.length}
            onClick={() => void save()}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? `احفظ ${changes.length} تعديل` : `Save ${changes.length} changes`}
          </button>
        </>
      }
    >
      {variants && !variants.length ? (
        <NoVersions />
      ) : variants ? (
        <ul className="sc-lines">
          {variants.map((variant) => {
            const product = byId.get(variant.productId);
            const name = [product?.name, shownVariantTitle(variant.title)]
              .filter(Boolean)
              .join(" · ");
            const draft = drafts[variant.id];
            return (
              <li key={variant.id} className="sc-side-row">
                <Thumb src={product?.image} size={36} />
                <div className="grow min-w-0">
                  <VersionName product={product} variant={variant} />
                  {variant.serialTracked || problems[variant.id] ? (
                    <span className={`sc-sub-line${problems[variant.id] ? " sc-bad" : ""}`}>
                      {problems[variant.id]
                        ? `${localizeMessage(problems[variant.id])} ${ar ? `المخزون هلّق ${variant.stock}.` : `Stock now: ${variant.stock}.`}`
                        : ar
                          ? "مخزونو بيتبع أرقام IMEI، فبيتغيّر من الاستلام والبيع بس."
                          : "Its stock follows IMEI numbers, so only receiving and sales change it."}
                    </span>
                  ) : null}
                </div>
                <label className="sc-field is-count">
                  <span className="sr-only">{ar ? `كمية ${name}` : `Stock of ${name}`}</span>
                  <input
                    className="sc-field-input"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    dir="ltr"
                    value={draft ?? String(stockOf(variant))}
                    aria-invalid={(draft !== undefined && !isCount(draft)) || undefined}
                    disabled={saving || variant.serialTracked}
                    onChange={(event) =>
                      setDrafts((current) => ({ ...current, [variant.id]: event.target.value }))
                    }
                  />
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <LoadState error={error} onRetry={reload} />
      )}
    </Dialog>
  );
}
