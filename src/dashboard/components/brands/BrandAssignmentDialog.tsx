import { useLanguage } from "@/dashboard/i18n";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { productBelongsToBrand, type CatalogBrand } from "@/dashboard/data/brands";
import type { DashboardProduct } from "@/dashboard/data/catalog";

export default function BrandAssignmentDialog({
  brand,
  products,
  onClose,
  onAssign,
  busy = false,
}: {
  brand: CatalogBrand;
  products: DashboardProduct[];
  onClose: () => void;
  onAssign: (productIds: string[]) => void;
  busy?: boolean;
}) {
  const { t } = useLanguage();
  const dialogRef = useDashboardModal(() => { if (!busy) onClose(); });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const categories = useMemo(
    () => Array.from(new Set(products.map((product) => product.category))).sort(),
    [products],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchesSearch =
        !needle ||
        (product.name + " " + product.sku + " " + product.brand).toLowerCase().includes(needle);
      const matchesCategory = category === "all" || product.category === category;
      return matchesSearch && matchesCategory;
    });
  }, [products, query, category]);

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = () => {
    if (busy) return;
    if (!selected.size) {
      toast.error("Select at least one product.");
      return;
    }
    onAssign(Array.from(selected));
  };

  return (
    <div
      className="fixed inset-0 z-[96] grid place-items-end bg-slate-950/45 p-0 backdrop-blur-[2px] sm:place-items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t("Assign Products to") + " " + brand.name} tabIndex={-1} aria-busy={busy} className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card text-card-foreground shadow-2xl sm:max-w-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div>
            <div className="text-xs font-bold uppercase tracking-[.15em] text-primary">
              {t("Product assignment")}
            </div>
            <h2 className="mt-1 text-[19px] font-black tracking-[-.03em] text-foreground">
              {t("Assign Products to")} {brand.name}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                "This updates store_products.brand_id in Supabase. Product records are never duplicated.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t("Close brand assignment dialog")}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-[1fr_180px] sm:px-6 sm:py-4">
          <label className="relative">
            <span className="sr-only">{t("Search products")}</span>
            <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              disabled={busy}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Search product name or SKU")}
              className="min-h-11 w-full rounded-xl border border-border ps-9 pe-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </label>
          <label className="relative">
            <span className="sr-only">{t("Filter by category")}</span>
            <select
              value={category}
              disabled={busy}
              onChange={(event) => setCategory(event.target.value)}
              className="min-h-11 w-full appearance-none rounded-xl border border-border bg-card ps-3 pe-8 text-xs font-semibold text-foreground outline-none"
            >
              <option value="all">{t("All Categories")}</option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute end-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:px-6">
          {filtered.length ? (
            <div className="space-y-2">
              {filtered.map((product) => {
                const current = productBelongsToBrand(product, brand);
                const checked = selected.has(product.id);
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => toggle(product.id)}
                    disabled={busy}
                    aria-pressed={checked}
                    className={
                      "flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition " +
                      (checked
                        ? "border-primary bg-primary/10"
                        : "border-border bg-card hover:border-primary/50 hover:bg-muted/50")
                    }
                  >
                    <span
                      className={
                        "grid size-5 shrink-0 place-items-center rounded-md border " +
                        (checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-muted-foreground/50 bg-card text-transparent")
                      }
                    >
                      <Check className="size-3" />
                    </span>
                    <img
                      src={product.image || undefined}
                      loading="lazy"
                      decoding="async"
                      alt=""
                      className="size-11 shrink-0 rounded-xl bg-muted object-cover"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-foreground">
                        {product.name}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {product.category} · {product.sku}
                      </span>
                    </span>
                    <span className="max-w-[30%] shrink-0 break-words text-end">
                      {current && (
                        <span className="block rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                          {t("Current")}
                        </span>
                      )}
                      <span className="mt-1 block text-xs text-muted-foreground">{product.brand}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid min-h-48 place-items-center rounded-2xl border border-dashed border-border p-8 text-center">
              <div>
                <div className="text-sm font-bold text-foreground">
                  {products.length
                    ? t("No products match these filters")
                    : t("No products available")}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {t("Try another product name, SKU, or category.")}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-5 py-4 sm:px-6">
          <div className="text-xs text-muted-foreground">
            <b className="text-foreground">{selected.size}</b> {t("selected")}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-border px-4 text-sm font-bold text-foreground"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy || !selected.size}
              className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50"
            >
              {t("Assign Selected")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
