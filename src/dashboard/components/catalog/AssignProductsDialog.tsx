import Dialog from "@/dashboard/components/page/Dialog";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { useLanguage } from "@/dashboard/i18n";
import { productCategoryName } from "@/dashboard/lib/catalogRecords";
import { Loader2, Search } from "lucide-react";
import { useMemo, useState } from "react";

/** Move several products into one category or one brand. */
export default function AssignProductsDialog({
  kind,
  name,
  products,
  belongs,
  busy,
  onClose,
  onAssign,
}: {
  kind: "category" | "brand";
  /** The category or brand they move to. */
  name: string;
  products: DashboardProduct[];
  /** Already there. */
  belongs: (product: DashboardProduct) => boolean;
  busy: boolean;
  onClose: () => void;
  onAssign: (productIds: string[]) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [query, setQuery] = useState("");
  const [facet, setFacet] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const none = kind === "category" ? t("No brand") : t("Uncategorized");

  // A category is filled by brand, a brand by category.
  const facets = useMemo(() => {
    const names = new Map<string, string>();
    for (const product of products) {
      if (kind === "category") names.set(product.brand, product.brand || none);
      else names.set(product.category, productCategoryName(product, ar) || none);
    }
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [products, kind, ar, none]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchesSearch =
        !needle || `${product.name} ${product.sku} ${product.brand}`.toLowerCase().includes(needle);
      const value = kind === "category" ? product.brand : product.category;
      return matchesSearch && (facet === "all" || value === facet);
    });
  }, [products, query, facet, kind]);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Dialog
      wide
      busy={busy}
      typed={selected.size > 0}
      title={
        kind === "brand"
          ? `${t("Assign Products to")} ${name}`
          : ar
            ? `ربط منتجات بتصنيف ${name}`
            : `Assign Products to ${name}`
      }
      subtitle={
        kind === "brand"
          ? t("Products move to this brand. Product records are never duplicated.")
          : ar
            ? "المنتجات المحددة بتنتقل لهالتصنيف، وبتترك تصنيفها الحالي."
            : "The chosen products move to this category and leave their current one."
      }
      onClose={onClose}
      footer={
        <>
          <span className="sc-muted grow" role="status">
            {selected.size} {t("selected")}
          </span>
          <button type="button" className="sc-btn is-tall" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={busy || !selected.size}
            onClick={() => onAssign([...selected])}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {t("Assign Selected")}
          </button>
        </>
      }
    >
      <div className="sc-tools cb-dialog-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search products")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            disabled={busy}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search product name or SKU")}
          />
        </label>
        <FilterSelect
          label={kind === "category" ? t("Filter by brand") : t("Filter by category")}
          value={facet}
          disabled={busy}
          options={[
            { value: "all", label: kind === "category" ? t("All Brands") : t("All Categories") },
            ...facets.map(([value, label]) => ({ value, label })),
          ]}
          onChange={setFacet}
        />
      </div>
      {filtered.length ? (
        <ul className="cb-choices">
          {filtered.map((product) => {
            const current = belongs(product);
            const owner =
              kind === "category" ? productCategoryName(product, ar) : product.brand || "";
            return (
              <li key={product.id}>
                <label data-selected={selected.has(product.id) || undefined}>
                  <input
                    type="checkbox"
                    className="sc-check"
                    checked={selected.has(product.id)}
                    disabled={busy}
                    onChange={() => toggle(product.id)}
                  />
                  <Thumb src={product.image} size={40} />
                  <span className="grow">
                    <span dir="auto" className="sc-one-line sc-strong">
                      {product.name}
                    </span>
                    <span className="sc-sub-line cb-cut">
                      <bdi>
                        {(kind === "category" ? product.brand : productCategoryName(product, ar)) ||
                          none}
                      </bdi>
                      {product.sku ? (
                        <>
                          {" · "}
                          <bdi dir="ltr">{product.sku}</bdi>
                        </>
                      ) : null}
                    </span>
                  </span>
                  {current ? (
                    <Pill tone="good">{t("Current")}</Pill>
                  ) : (
                    <bdi className="sc-muted cb-choice-owner">{owner}</bdi>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="sc-empty cb-empty-small">
          <p className="sc-strong">
            {products.length ? t("No products match these filters") : t("No products available")}
          </p>
          <p>
            {!products.length
              ? t("Create a product first, then return here to assign it.")
              : kind === "category"
                ? t("Try another product name, SKU, or brand.")
                : t("Try another product name, SKU, or category.")}
          </p>
        </div>
      )}
    </Dialog>
  );
}
