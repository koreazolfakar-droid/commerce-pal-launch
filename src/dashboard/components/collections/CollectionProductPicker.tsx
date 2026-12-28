import { useEffect, useId, useState } from "react";
import { Loader2, Search } from "lucide-react";
import CollectionPager from "./CollectionPager";
import CollectionProductSummary from "./CollectionProductRow";
import { useCollectionProductPage } from "./useCollectionProductPage";
import { useCollectionText } from "./useCollectionText";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import DashboardModal from "@/dashboard/components/DashboardModal";
import {
  listDashboardBrands,
  listDashboardCategories,
  type DashboardBrand,
  type DashboardCategory,
} from "@/dashboard/data/catalog";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDebouncedValue } from "@/dashboard/hooks/useDebouncedValue";
import { toast } from "@/dashboard/lib/toast";

const PAGE = 25;
const NO_FILTERS = { brandId: "", categoryId: "", status: "" };

/**
 * Finds products in the database, page by page, and adds the ticked ones in one
 * request. Ticks stay while staff search for the next product.
 */
export default function CollectionProductPicker({
  collectionId,
  collectionName,
  onAdd,
  onClose,
}: {
  collectionId: string;
  collectionName: string;
  /** Resolves to true when the products are stored. */
  onAdd: (productIds: string[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t, tr, ar, message, products: productCount } = useCollectionText();
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [hideMembers, setHideMembers] = useState(false);
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [brands, setBrands] = useState<DashboardBrand[]>([]);
  const [categories, setCategories] = useState<DashboardCategory[]>([]);
  const rowId = useId();
  const term = useDebouncedValue(search.trim());
  const { page, loading, error, reload } = useCollectionProductPage(collectionId, {
    membership: hideMembers ? "out" : "all",
    search: term,
    ...filters,
    offset,
    limit: PAGE,
  });
  const { close, markSaved } = useDashboardFormGuard(true, picked, adding, onClose);

  useEffect(() => {
    let open = true;
    void Promise.all([listDashboardBrands(), listDashboardCategories()])
      .then(([brandRows, categoryRows]) => {
        if (!open) return;
        setBrands(brandRows);
        setCategories(categoryRows);
      })
      .catch((cause) => {
        if (open) toast.error(cause instanceof Error ? cause.message : "Loading filters failed.");
      });
    return () => {
      open = false;
    };
  }, []);

  const narrow = (change: () => void) => {
    change();
    setOffset(0);
  };
  const filtered = Boolean(search.trim()) || hideMembers || Object.values(filters).some(Boolean);
  const reset = () =>
    narrow(() => {
      setSearch("");
      setFilters(NO_FILTERS);
      setHideMembers(false);
    });

  const items = page?.items ?? [];
  const free = items.filter((item) => !item.isMember);
  const allPicked = free.length > 0 && free.every((item) => picked.includes(item.id));
  const toggle = (ids: string[], on: boolean) =>
    setPicked((current) =>
      on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)),
    );

  const add = async () => {
    if (!picked.length || adding) return;
    setAdding(true);
    if (await onAdd(picked)) {
      markSaved();
      onClose();
      return;
    }
    // Refused or not confirmed: keep the ticks, show who is in the collection now.
    setAdding(false);
    void reload();
  };

  const select = (
    label: string,
    key: keyof typeof NO_FILTERS,
    all: string,
    options: { value: string; label: string }[],
  ) => (
    <label className="sc-list-select is-plain">
      <span className="sr-only">{label}</span>
      <select
        className="sc-list-control"
        value={filters[key]}
        aria-label={label}
        onChange={(event) =>
          narrow(() => setFilters((current) => ({ ...current, [key]: event.target.value })))
        }
      >
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <DashboardModal
      title="Add products"
      subtitle={collectionName}
      size="xl"
      onClose={() => void close()}
    >
      <div className="sc-catalog sc-col sc-col-picker" aria-busy={loading || adding}>
        <div className="sc-col-picker-tools">
          <label className="sc-list-search">
            <span className="sr-only">{t("Search catalog products")}</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              autoFocus
              value={search}
              onChange={(event) => narrow(() => setSearch(event.target.value))}
              placeholder={tr("Title, SKU or barcode", "الاسم أو SKU أو الباركود")}
              aria-label={t("Search catalog products")}
              className="sc-list-control"
            />
          </label>
          <div className="sc-list-filters">
            {select(
              t("Brand"),
              "brandId",
              t("All brands"),
              brands.map((brand) => ({ value: brand.id, label: brand.name })),
            )}
            {select(
              t("Category"),
              "categoryId",
              t("All categories"),
              categories.map((category) => ({
                value: category.id,
                label: (ar && category.nameAr) || category.name,
              })),
            )}
            {select(t("Status"), "status", t("All statuses"), [
              { value: "active", label: t("Active") },
              { value: "draft", label: t("Draft") },
              { value: "archived", label: t("Archived") },
            ])}
          </div>
        </div>
        <div className="sc-col-picker-head">
          <label className="sc-col-check">
            <input
              type="checkbox"
              checked={allPicked}
              disabled={!free.length || adding}
              onChange={() =>
                toggle(
                  free.map((item) => item.id),
                  !allPicked,
                )
              }
            />
            {tr("Select this page", "تحديد هذه الصفحة")}
          </label>
          <label className="sc-col-check">
            <input
              type="checkbox"
              checked={hideMembers}
              onChange={(event) => narrow(() => setHideMembers(event.target.checked))}
            />
            {tr("Hide products already added", "إخفاء المنتجات المضافة")}
          </label>
          <span role="status" className="sc-col-picker-total">
            {loading ? (
              <Loader2
                className="size-3.5 animate-spin"
                aria-label={tr("Loading", "جارٍ التحميل")}
              />
            ) : page ? (
              productCount(page.total)
            ) : null}
          </span>
        </div>

        {error ? (
          <DashboardLoadError
            message={message(error instanceof Error ? error.message : String(error))}
            busy={loading}
            onRetry={() => void reload()}
          />
        ) : !page ? (
          <div className="sc-catalog-skeleton" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="sc-catalog-skeleton-row">
                <span className="sc-catalog-skeleton-thumb" />
                <span className="sc-catalog-skeleton-line" />
              </div>
            ))}
          </div>
        ) : items.length ? (
          <ul className="sc-col-picker-list">
            {items.map((product) => (
              <li key={product.id}>
                <label className="sc-col-pick" data-member={product.isMember}>
                  <input
                    type="checkbox"
                    aria-labelledby={`${rowId}-${product.id}`}
                    checked={product.isMember || picked.includes(product.id)}
                    disabled={product.isMember || adding}
                    onChange={(event) => toggle([product.id], event.target.checked)}
                  />
                  <CollectionProductSummary product={product} labelId={`${rowId}-${product.id}`} />
                  {product.isMember ? (
                    <span className="sc-col-pick-state">
                      {tr("In this collection", "ضمن المجموعة")}
                    </span>
                  ) : null}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <div className="sc-catalog-empty">
            <p className="sc-catalog-empty-title">{t("No available products match.")}</p>
            {filtered ? (
              <button type="button" onClick={reset} className="sc-list-text-button">
                {tr("Clear filters", "مسح الفلاتر")}
              </button>
            ) : null}
          </div>
        )}
        {page && !error ? (
          <CollectionPager
            offset={offset}
            shown={items.length}
            total={page.total}
            limit={PAGE}
            busy={loading || adding}
            onOffset={setOffset}
          />
        ) : null}

        <div className="sc-col-picker-foot">
          <span role="status">
            {picked.length
              ? tr(`${picked.length} selected`, `المحدد: ${picked.length}`)
              : tr("Tick the products to add.", "حدّد المنتجات التي تريد إضافتها.")}
          </span>
          {picked.length ? (
            <button
              type="button"
              className="sc-list-text-button"
              disabled={adding}
              onClick={() => setPicked([])}
            >
              {tr("Clear selection", "مسح التحديد")}
            </button>
          ) : null}
          <span className="sc-col-picker-actions">
            <button
              type="button"
              className="dashboard-button"
              disabled={adding}
              onClick={() => void close()}
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="dashboard-button dashboard-button-primary"
              disabled={!picked.length || adding}
              aria-busy={adding}
              onClick={() => void add()}
            >
              {adding ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {adding
                ? tr("Adding…", "جارٍ الإضافة…")
                : picked.length
                  ? tr(
                      `Add ${productCount(picked.length)}`,
                      `إضافة ${productCount(picked.length, true)}`,
                    )
                  : t("Add products")}
            </button>
          </span>
        </div>
      </div>
    </DashboardModal>
  );
}
