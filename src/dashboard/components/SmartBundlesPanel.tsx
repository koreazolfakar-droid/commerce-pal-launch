import { useMemo, useState } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { useSmartBundleCatalog } from "@/hooks/useSmartBundleCatalog";
import { formatPrice } from "@/lib/productPricing";
import { isSmartBundleDevice, rankCompatibleAccessories } from "@/lib/smartBundles";

function Preview() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const catalog = useSmartBundleCatalog();
  const [id, setId] = useState("");
  const devices = useMemo(() => (catalog.data ?? []).filter(isSmartBundleDevice), [catalog.data]);
  const device = devices.find((entry) => entry.node.id === id);
  const matches = useMemo(() => device ? rankCompatibleAccessories(device, catalog.data ?? []) : [], [device, catalog.data]);
  return (
    <div className="mt-4 space-y-3">
      <button type="button" className="dashboard-button" disabled={catalog.isFetching} onClick={() => void catalog.refetch()}>
        {ar ? "تحديث من الكتالوج" : "Refresh catalog"}
      </button>
      {catalog.isError ? (
        <p role="alert">{ar ? "تعذّر تحميل الكتالوج." : "Catalog could not be loaded."}</p>
      ) : catalog.isPending ? (
        <p role="status">{ar ? "جاري التحميل..." : "Loading..."}</p>
      ) : (
        <>
          <label className="block text-sm">
            {ar ? "معاينة هاتف أو تابلت" : "Preview a phone or tablet"}
            <select className="mt-1 block w-full rounded-lg border bg-background p-2" value={id} onChange={(event) => setId(event.target.value)}>
              <option value="">{ar ? "اختر جهازاً" : "Select device"}</option>
              {devices.map((entry) => <option key={entry.node.id} value={entry.node.id}>{entry.node.title}</option>)}
            </select>
          </label>
          {device && (
            <div className="space-y-2">
              <p className="text-sm">{ar ? "المطابقات المؤكدة:" : "Verified specification matches:"} {matches.length}</p>
              {matches.length === 0 && <p className="text-sm text-muted-foreground">{ar ? "لا توجد مطابقة موثوقة؛ راجع المنفذ والطاقة والبروتوكول والمخزون." : "No verified match. Review port, power, protocol and availability."}</p>}
              {matches.map(({ product, variant, kind }) => (
                <div key={variant.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>{product.node.title} · {kind === "charger" ? (ar ? "شاحن" : "Charger") : (ar ? "كابل" : "Cable")}</span>
                  <span>{formatPrice(variant.price.amount, variant.price.currencyCode)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function SmartBundlesPanel() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  return (
    <section className="mb-5 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Smart Bundles</h2>
          <p className="text-sm text-muted-foreground">{ar ? "اقتراح الشواحن والكابلات تلقائياً من مواصفات المنتجات. لا خصومات تلقائية." : "Automatic charger and cable matching from catalog specifications. No automatic discounts."}</p>
        </div>
        <button type="button" className="dashboard-button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? (ar ? "إغلاق" : "Close") : (ar ? "معاينة التوافق" : "Preview compatibility")}
        </button>
      </div>
      {open && <Preview />}
    </section>
  );
}
