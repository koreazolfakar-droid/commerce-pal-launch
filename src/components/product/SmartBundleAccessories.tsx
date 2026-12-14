import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n";
import { formatPrice } from "@/lib/productPricing";
import { rankCompatibleAccessories } from "@/lib/smartBundles";
import type { AccessoryMatch } from "@/lib/smartBundles";
import type { StoreProduct } from "@/lib/storeTypes";
import { useSmartBundleCatalog } from "@/hooks/useSmartBundleCatalog";
import { useCartStore } from "@/stores/cartStore";

export default function SmartBundleAccessories({ product }: { product: StoreProduct }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const catalog = useSmartBundleCatalog();
  const matches = useMemo(() => {
    const current = catalog.data?.find((entry) => entry.node.id === product.node.id);
    const all = current ? rankCompatibleAccessories(current, catalog.data ?? []) : [];
    return (["charger", "cable"] as const).flatMap((kind) =>
      all.filter((match) => match.kind === kind).slice(0, 2),
    );
  }, [product, catalog.data]);
  const [pending, setPending] = useState(false);
  const loading = useCartStore((state) => state.isLoading);

  async function add(match: AccessoryMatch) {
    if (pending || useCartStore.getState().isLoading) return;
    setPending(true);
    try {
      const refreshed = await catalog.refetch({ cancelRefetch: true });
      const freshDevice = refreshed.data?.find((entry) => entry.node.id === product.node.id);
      const fresh = !refreshed.isError && freshDevice &&
        rankCompatibleAccessories(freshDevice, refreshed.data ?? []).find(
          (entry) => entry.variant.id === match.variant.id,
        );
      if (!fresh || fresh.variant.price.amount !== match.variant.price.amount) {
        toast.error(ar ? "تغيّر السعر أو التوفر؛ يرجى إعادة الاختيار." : "Price or availability changed. Please choose again.");
        return;
      }
      const store = useCartStore.getState();
      const before = store.items.find((item) => item.variantId === fresh.variant.id)?.quantity ?? 0;
      const ok = await store.addItem({
        product: fresh.product,
        variantId: fresh.variant.id,
        variantTitle: fresh.variant.title,
        price: fresh.variant.price,
        quantity: 1,
        selectedOptions: fresh.variant.selectedOptions,
      });
      const after = useCartStore.getState().items.find((item) => item.variantId === fresh.variant.id)?.quantity ?? 0;
      if (!ok || after <= before) {
        toast.error(ar ? "تعذّرت الإضافة أو بلغ المخزون حده." : "Could not add item or stock limit reached.");
        return;
      }
      toast.success(ar ? "تمت إضافة الإكسسوار" : "Accessory added");
    } catch {
      toast.error(ar ? "تعذّرت الإضافة" : "Could not add accessory");
    } finally {
      setPending(false);
    }
  }

  if (catalog.isError || !matches.length) return null;
  return (
    <section className="my-6 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="smart-bundle-title">
      <h2 id="smart-bundle-title" className="text-lg font-semibold">
        {ar ? "كمّل جهازك" : "Complete your device"}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {ar ? "إكسسوارات مطابقة للمواصفات المتاحة. سرعة الشحن الفعلية تعتمد على الجهاز والكابل والبروتوكول." : "Matched to listed specifications. Actual charging speed depends on the device, cable and protocol."}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {matches.map((match) => (
          <div key={match.variant.id} className="flex flex-col gap-2 rounded-lg border p-3">
            <Link to="/product/$handle" params={{ handle: match.product.node.handle }} className="flex gap-3">
              {match.product.node.images.edges[0]?.node.url && (
                <img src={match.product.node.images.edges[0].node.url} alt="" loading="lazy" className="size-16 rounded-md object-contain" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium">{ar ? match.product.node.titleAr || match.product.node.title : match.product.node.title}</p>
                <p className="text-sm">{formatPrice(match.variant.price.amount, match.variant.price.currencyCode)}</p>
              </div>
            </Link>
            <button type="button" disabled={pending || loading} onClick={() => void add(match)} className="min-h-10 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50">
              {ar ? "إضافة إلى السلة" : "Add to cart"}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
