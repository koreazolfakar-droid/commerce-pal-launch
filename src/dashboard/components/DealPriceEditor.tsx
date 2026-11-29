import { useRef, useState } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { calculateDealPrice } from "@/lib/dealsSelection";
import { loadDealVariants, saveDealVariantPrice, type DealVariant } from "@/dashboard/data/dealPricing";

export function DealPriceEditor({ productId, onSaved }: { productId: string; onSaved: () => void }) {
  const { lang } = useLanguage();
  const label = (en: string, ar: string) => lang === "ar" ? ar : en;
  const [open, setOpen] = useState(false);
  const [variants, setVariants] = useState<DealVariant[]>([]);
  const [variantId, setVariantId] = useState("");
  const [percent, setPercent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const variant = variants.find((item) => item.id === variantId);
  const preview = variant ? calculateDealPrice(variant.price, variant.compareAt, Number(percent)) : null;
  const money = (amount: number) => "$" + amount.toFixed(2);
  const input = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-sm text-foreground";
  const button = "inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-3 text-sm font-semibold text-foreground disabled:opacity-50";
  async function load() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setOpen(true); setError(""); setSaved(false);
    try {
      const rows = await loadDealVariants(productId);
      setVariants(rows);
      setVariantId(rows.length === 1 ? rows[0]!.id : "");
      setPercent("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function apply() {
    if (lock.current || !variant || !preview) return;
    lock.current = true;
    setBusy(true); setError(""); setSaved(false);
    try {
      await saveDealVariantPrice(productId, variant, Number(percent));
      setSaved(true);
      setVariants([]); setVariantId(""); setPercent("");
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { lock.current = false; setBusy(false); }
  }
  return (
    <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-3">
      {!open && <button type="button" className={button + " w-full"} onClick={() => void load()}>{label("Set discount (%)", "تحديد نسبة الخصم (%)")}</button>}
      {open && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{label("Discount price", "سعر العرض")}</h3>
          <button type="button" className={button} disabled={busy} onClick={() => setOpen(false)}>{label("Close", "إغلاق")}</button>
        </div>
        {busy && <p role="status" className="text-xs text-muted-foreground">{label("Working…", "جارٍ التنفيذ…")}</p>}
        {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
        {saved && <p role="status" className="text-sm text-success">{label("Price saved to the catalog.", "تم حفظ السعر في الكتالوج.")}</p>}
        {!busy && !variants.length && <button type="button" className={button} onClick={() => void load()}>{label("Reload prices", "إعادة تحميل الأسعار")}</button>}
        {variants.length > 1 && <label className="grid gap-1 text-sm">{label("Choose variant", "اختر إصدار المنتج")}<select className={input} value={variantId} disabled={busy} onChange={(e) => { setVariantId(e.target.value); setPercent(""); }}><option value="">{label("Select variant", "اختر إصداراً")}</option>{variants.map((item) => <option key={item.id} value={item.id}>{item.title} · {money(item.price)}</option>)}</select></label>}
        {variant && <>
          <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground"><span>{label("Current price", "السعر الحالي")}</span><strong className="text-foreground">{money(variant.price)}</strong></div>
          <label className="grid gap-1 text-sm font-medium">{label("Discount percentage (%)", "نسبة الخصم (%)")}<input type="number" min="0.01" max="99.99" step="0.01" inputMode="decimal" className={input} value={percent} disabled={busy} placeholder="10" onChange={(e) => setPercent(e.target.value)} /></label>
          <div className="flex flex-wrap gap-2">{[5, 10, 15, 20, 25].map((value) => <button type="button" key={value} className={button} disabled={busy} aria-pressed={Number(percent) === value} onClick={() => setPercent(String(value))}>{value}%</button>)}</div>
          {preview && <div aria-live="polite" className="space-y-1 rounded-lg border border-border bg-card p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><span>{label("Original price", "السعر الأصلي")}</span><del>{money(preview.original)}</del></div><div className="flex flex-wrap justify-between gap-2 font-semibold"><span>{label("New price", "السعر الجديد")}</span><strong className="text-success">{money(preview.price)}</strong></div><div className="flex flex-wrap justify-between gap-2 text-muted-foreground"><span>{label("Customer saves", "توفير الزبون")}</span><span>{money(preview.savings)}</span></div></div>}
          <p className="text-xs text-muted-foreground">{label("Apply changes the actual catalog price immediately. Ending the homepage schedule does not restore it.", "التطبيق يغيّر سعر الكتالوج الفعلي فوراً. انتهاء جدولة الصفحة الرئيسية لا يعيد السعر تلقائياً.")}</p>
          <button type="button" disabled={busy || !preview} onClick={() => void apply()} className="min-h-11 w-full rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">{label("Apply discount", "تطبيق الخصم")}</button>
        </>}
      </>}
    </div>
  );
}
