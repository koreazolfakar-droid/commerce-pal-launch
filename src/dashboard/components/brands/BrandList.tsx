import CatalogPager from "@/dashboard/components/catalog/CatalogPager";
import CatalogRow, { useRecordActions } from "@/dashboard/components/catalog/CatalogRow";
import { CatalogSortSelect, CatalogViewToggle } from "@/dashboard/components/catalog/CatalogTools";
import BrandMark from "@/dashboard/components/brands/BrandMark";
import type { BrandBulkPatch, CatalogBrand } from "@/dashboard/data/brands";
import { useLanguage } from "@/dashboard/i18n";
import type { CatalogSort, CatalogView } from "@/dashboard/lib/catalogRecords";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type BrandActions = {
  canDelete: boolean;
  onEdit: (brand: CatalogBrand) => void;
  onViewProducts: (brand: CatalogBrand) => void;
  onAddProduct: (brand: CatalogBrand) => void;
  onToggleFeatured: (brand: CatalogBrand) => void;
  onToggleActive: (brand: CatalogBrand) => void;
  onDuplicate: (brand: CatalogBrand) => void;
  onDelete: (brand: CatalogBrand) => void;
};

/** The brands with their pages, and what can be done with several of them at once. */
export default function BrandList({
  brands,
  selectedId,
  summary,
  filterKey,
  view,
  sort,
  getProductCount,
  actions,
  onView,
  onSort,
  onSelect,
  onBulkUpdate,
}: {
  brands: CatalogBrand[];
  selectedId: string;
  summary: string;
  /** Changes with the filters: another list starts at its first page with nothing ticked. */
  filterKey: string;
  view: CatalogView;
  sort: CatalogSort;
  getProductCount: (brand: CatalogBrand) => number;
  actions: BrandActions;
  onView: (view: CatalogView) => void;
  onSort: (sort: CatalogSort) => void;
  onSelect: (brand: CatalogBrand) => void;
  onBulkUpdate: (ids: string[], patch: BrandBulkPatch) => Promise<boolean>;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const recordActions = useRecordActions();
  const [pagination, setPagination] = useState({ key: filterKey, page: 0 });
  const [pageSize, setPageSize] = useState(24);
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({
    key: filterKey,
    ids: [],
  });
  const [picking, setPicking] = useState(false);
  const pageCount = Math.max(1, Math.ceil(brands.length / pageSize));
  const page = pagination.key === filterKey ? Math.min(pagination.page, pageCount - 1) : 0;
  const visible = brands.slice(page * pageSize, (page + 1) * pageSize);
  const checkedIds =
    selection.key === filterKey
      ? selection.ids.filter((id) => visible.some((brand) => brand.id === id))
      : [];
  const setChecked = (ids: string[]) => setSelection({ key: filterKey, ids });
  const allChecked = visible.length > 0 && checkedIds.length === visible.length;
  const allRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = checkedIds.length > 0 && !allChecked;
  }, [checkedIds.length, allChecked]);

  const changePage = (next: number) => {
    setPagination({ key: filterKey, page: next });
    setChecked([]);
  };
  const stopPicking = () => {
    setChecked([]);
    setPicking(false);
  };
  // A refused change keeps the ticks, so it can be tried again.
  const bulk = async (patch: BrandBulkPatch) => {
    if (checkedIds.length && (await onBulkUpdate(checkedIds, patch))) stopPicking();
  };
  const bulkActions: { label: string; patch: BrandBulkPatch }[] = [
    { label: ar ? "إظهار" : "Show", patch: { active: true } },
    { label: ar ? "إخفاء" : "Hide", patch: { active: false } },
    { label: ar ? "تمييز" : "Feature", patch: { featured: true } },
    { label: ar ? "إلغاء التمييز" : "Unfeature", patch: { featured: false } },
  ];
  const choosing = picking || checkedIds.length > 0;

  return (
    <div data-picking={choosing || undefined} className="cb-list">
      <div className="cb-list-head">
        <label className="cb-check-all">
          <input
            ref={allRef}
            type="checkbox"
            className="sc-check"
            checked={allChecked}
            onChange={(event) =>
              setChecked(event.target.checked ? visible.map((brand) => brand.id) : [])
            }
          />
          <span className="sr-only">{ar ? "تحديد الصفحة" : "Select page"}</span>
        </label>
        <span className="sc-muted" role="status">
          {brands.length} {ar ? "علامة" : brands.length === 1 ? "brand" : "brands"}
        </span>
        <button
          type="button"
          className="sc-link cb-phone-only"
          aria-pressed={choosing}
          onClick={() => (choosing ? stopPicking() : setPicking(true))}
        >
          {choosing ? t("Cancel") : ar ? "تحديد" : "Select"}
        </button>
        <span className="cb-list-head-end">
          <span className="cb-phone-only">
            <CatalogSortSelect value={sort} onChange={onSort} />
          </span>
          <CatalogViewToggle value={view} gridLabel={ar ? "شبكة" : "Grid"} onChange={onView} />
        </span>
      </div>
      {checkedIds.length ? (
        <div className="sc-bulk cb-bulk">
          <b role="status">
            {checkedIds.length} {ar ? "محدّدين" : "selected"}
          </b>
          <button type="button" className="sc-link sc-bulk-end" onClick={stopPicking}>
            {t("Clear selection")}
          </button>
          <div className="cb-bulk-actions">
            {bulkActions.map(({ label, patch }) => (
              <button type="button" key={label} className="sc-btn" onClick={() => void bulk(patch)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <ul className={view === "grid" ? "cb-cards" : "cb-rows"}>
        {visible.map((brand) => (
          <CatalogRow
            key={brand.id}
            id={brand.id}
            name={brand.name}
            mark={<BrandMark brand={brand} size={view === "grid" ? 56 : 40} />}
            slug={brand.slug}
            productCount={getProductCount(brand)}
            active={brand.active}
            featured={brand.featured}
            selected={view === "list" && brand.id === selectedId}
            onOpen={() =>
              picking
                ? setChecked(
                    checkedIds.includes(brand.id)
                      ? checkedIds.filter((id) => id !== brand.id)
                      : [...checkedIds, brand.id],
                  )
                : onSelect(brand)
            }
            check={
              <input
                type="checkbox"
                className="sc-check cb-row-check"
                aria-label={(ar ? "تحديد " : "Select ") + brand.name}
                checked={checkedIds.includes(brand.id)}
                onChange={(event) =>
                  setChecked(
                    event.target.checked
                      ? [...checkedIds, brand.id]
                      : checkedIds.filter((id) => id !== brand.id),
                  )
                }
              />
            }
            after={
              view === "grid" ? (
                <button
                  type="button"
                  className="sc-btn cb-card-add"
                  onClick={() => actions.onAddProduct(brand)}
                  aria-label={t("Add product to") + " " + brand.name}
                >
                  <Plus aria-hidden="true" />
                  {t("Product")}
                </button>
              ) : null
            }
            menu={recordActions({
              record: brand,
              addLabel: t("Assign Products"),
              storeHref: `/brand/${encodeURIComponent(brand.slug)}`,
              deleteLabel: t("Delete"),
              canDelete: actions.canDelete,
              onEdit: () => actions.onEdit(brand),
              onViewProducts: () => actions.onViewProducts(brand),
              onAddProduct: () => actions.onAddProduct(brand),
              onToggleFeatured: () => actions.onToggleFeatured(brand),
              onToggleActive: () => actions.onToggleActive(brand),
              onDuplicate: () => actions.onDuplicate(brand),
              onDelete: () => actions.onDelete(brand),
            })}
          />
        ))}
      </ul>
      <div className="sc-foot is-inside cb-list-foot">
        <span>{summary}</span>
        <span className="sc-foot-end">
          <label className="sc-page-size">
            <select
              value={pageSize}
              aria-label={ar ? "في الصفحة" : "Per page"}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                changePage(0);
              }}
            >
              {[12, 24, 48].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            {ar ? "بالصفحة" : "per page"}
          </label>
          <CatalogPager page={page} pageCount={pageCount} onChange={changePage} />
        </span>
      </div>
    </div>
  );
}
