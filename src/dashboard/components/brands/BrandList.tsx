import { useLanguage } from "@/dashboard/i18n";
import { useState } from "react";
import { ChevronDown, ChevronUp, Copy, Eye, EyeOff, LayoutGrid, List, Pencil, Plus, Sparkles } from "lucide-react";
import CatalogRowActions from "@/dashboard/components/CatalogRowActions";
import BrandMark from "@/dashboard/components/brands/BrandMark";
import type { BrandBulkPatch, CatalogBrand } from "@/dashboard/data/brands";

export default function BrandList({
  brands,
  selectedId,
  getProductCount,
  reorderMode,
  onSelect,
  onEdit,
  onViewProducts,
  onAddProduct,
  onToggleFeatured,
  onToggleActive,
  onDuplicate,
  onDelete,
  onMove,
  onBulkUpdate,
  onDropBrand,
  filterKey = "",
}: {
  brands: CatalogBrand[];
  selectedId: string;
  getProductCount: (brand: CatalogBrand) => number;
  reorderMode: boolean;
  onSelect: (brand: CatalogBrand) => void;
  onEdit: (brand: CatalogBrand) => void;
  onViewProducts: (brand: CatalogBrand) => void;
  onAddProduct: (brand: CatalogBrand) => void;
  onToggleFeatured: (brand: CatalogBrand) => void;
  onToggleActive: (brand: CatalogBrand) => void;
  onDuplicate: (brand: CatalogBrand) => void;
  onDelete: (brand: CatalogBrand) => void;
  onMove: (brandId: string, direction: -1 | 1) => void;
  onBulkUpdate?: (ids: string[], patch: BrandBulkPatch) => Promise<boolean>;
  onDropBrand?: (sourceId: string, destinationId: string) => void;
  filterKey?: string;
}) {
  const { t, lang } = useLanguage();
  const [view, setView] = useState<"list" | "grid">("list");
  const listView = view === "list" && !reorderMode;
  const [pagination, setPagination] = useState({ key: filterKey, page: 0 });
  if (pagination.key !== filterKey) setPagination({ key: filterKey, page: 0 });
  const page = pagination.key === filterKey ? pagination.page : 0;
  const [pageSize, setPageSize] = useState(24);
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: filterKey, ids: [] });
  if (selection.key !== filterKey) setSelection({ key: filterKey, ids: [] });
  const checked = selection.key === filterKey ? selection.ids : [];
  const setChecked = (update: string[] | ((ids: string[]) => string[])) => setSelection((current) => ({ key: filterKey, ids: typeof update === "function" ? update(current.key === filterKey ? current.ids : []) : update }));
  const pageCount = Math.max(1, Math.ceil(brands.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = reorderMode ? brands : brands.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const checkedIds = checked.filter((id) => visible.some((brand) => brand.id === id));
  const isArabic = lang === "ar";
  const changePage = (next: number) => { setPagination({ key: filterKey, page: next }); setChecked([]); };
  const bulk = async (patch: BrandBulkPatch) => { if (checkedIds.length && await onBulkUpdate?.(checkedIds, patch)) setChecked([]); };
  return (
    <div className="@container min-w-0 space-y-2">
      {!reorderMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="text-[13px] text-muted-foreground" role="status"><span className="tabular-nums font-medium text-foreground">{brands.length}</span> {lang === "ar" ? "علامة تجارية" : "brands"}</span>
          <div role="group" aria-label={lang === "ar" ? "طريقة العرض" : "Brand view"} className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
            {([{ value: "list", label: lang === "ar" ? "قائمة" : "List", icon: List }, { value: "grid", label: lang === "ar" ? "شبكة" : "Grid", icon: LayoutGrid }] as const).map(({ value, label, icon: Icon }) => (
              <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} className={"flex min-h-10 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-primary " + (view === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}><Icon className="size-4" aria-hidden="true" />{label}</button>
            ))}
          </div>
        </div>
      )}
      {!reorderMode && onBulkUpdate && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/30 p-1.5">
          <label className="flex min-h-10 items-center gap-2 px-2 text-[13px] font-medium"><input type="checkbox" checked={visible.length > 0 && checkedIds.length === visible.length} onChange={(event) => setChecked(event.target.checked ? visible.map((brand) => brand.id) : [])} className="size-4 accent-primary" />{isArabic ? "تحديد الصفحة" : "Select page"} ({checkedIds.length})</label>
          {([{ label: isArabic ? "إظهار" : "Show", patch: { active: true } }, { label: isArabic ? "إخفاء" : "Hide", patch: { active: false } }, { label: isArabic ? "تمييز" : "Feature", patch: { featured: true } }, { label: isArabic ? "إلغاء التمييز" : "Unfeature", patch: { featured: false } }] satisfies { label: string; patch: BrandBulkPatch }[]).map(({label, patch}) => <button type="button" key={label} disabled={!checkedIds.length} onClick={() => void bulk(patch)} className="min-h-10 rounded-md border border-border bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-40">{label}</button>)}
        </div>
      )}
      <div className={listView ? "grid gap-2" : "grid grid-cols-1 gap-3 @min-[360px]:grid-cols-2 @min-[660px]:grid-cols-3 @min-[900px]:grid-cols-4"}>
      {visible.map((brand, index) => {
        const selected = brand.id === selectedId;
        return (
          <div
            key={brand.id}
            onDragOver={reorderMode && onDropBrand ? (event) => event.preventDefault() : undefined}
            onDrop={reorderMode && onDropBrand ? (event) => { event.preventDefault(); const source = event.dataTransfer.getData("text/plain"); if (source) onDropBrand(source, brand.id); } : undefined}
            className={
              "relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center rounded-lg border p-1.5 transition " +
              (listView ? "sc-catalog-master-row " : "") +
              (selected
                ? listView ? "is-selected" : "border-primary/50 bg-muted"
                : listView ? "" : "border-border bg-card hover:bg-muted/40")
            }
          >
            {!reorderMode && onBulkUpdate && <input type="checkbox" aria-label={(isArabic ? "تحديد " : "Select ") + brand.name} checked={checkedIds.includes(brand.id)} onChange={(event) => setChecked((current) => event.target.checked ? [...new Set([...current, brand.id])] : current.filter((id) => id !== brand.id))} className="col-start-1 row-start-1 m-3 size-4 accent-primary" />}
            <button
              type="button"
              onClick={() => onSelect(brand)}
              aria-pressed={selected}
              className={`flex min-w-0 w-full flex-col items-start gap-1.5 rounded-lg p-1.5 text-start focus-visible:outline-2 focus-visible:outline-primary ${reorderMode ? "col-span-3 row-start-1 min-h-[140px]" : listView ? "col-start-2 row-start-1 min-h-14" : "col-span-3 row-start-2 min-h-[140px] justify-between"}`}
            >
              <span className={"flex w-full min-w-0 gap-2 " + (listView ? "items-center" : "flex-col items-start")}>
                <BrandMark brand={brand} className={listView ? "size-10 shrink-0" : "size-11 shrink-0"} />
                <span className="w-full min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="max-w-full min-w-0 break-words [overflow-wrap:anywhere] text-[13px] font-medium text-foreground">
                      {brand.name}
                    </span>
                    {brand.featured && (
                      <span className="sc-catalog-flag">
                        {t("Featured")}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <bdi dir="ltr" className="max-w-[10rem] truncate">/{brand.slug}</bdi>
                    <span aria-hidden="true">·</span>
                    <span><span className="tabular-nums">{getProductCount(brand)}</span> {t("products")}</span>
                    <span className={"sc-catalog-status " + (brand.active ? "is-on" : "is-off")}>
                      {brand.active ? t("Active") : t("Hidden")}
                    </span>
                  </span>
                </span>
              </span>
            </button>

            {!reorderMode && !listView && (
              <button
                type="button"
                onClick={() => onAddProduct(brand)}
                aria-label={t("Add product to") + " " + brand.name}
                title={t("Add product to") + " " + brand.name}
                className="col-span-3 row-start-3 flex min-h-10 justify-self-start items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                {t("Product")}
              </button>
            )}

            <div className={reorderMode ? "col-span-3 row-start-2 px-2 pb-2" : "col-start-3 row-start-1 justify-self-end self-center"}>
              {reorderMode ? (
                <div className="flex justify-end gap-1">
                  {onDropBrand && <span draggable onDragStart={(event) => { event.dataTransfer.setData("text/plain", brand.id); event.dataTransfer.effectAllowed = "move"; }} className="me-auto flex cursor-grab items-center px-2 text-xs text-muted-foreground" title={isArabic ? "اسحب لإعادة الترتيب" : "Drag to reorder"} aria-hidden="true">⋮⋮</span>}
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => onMove(brand.id, -1)}
                    aria-label={isArabic ? "نقل " + brand.name + " إلى الأعلى" : "Move " + brand.name + " up"}
                    className="grid size-11 place-items-center rounded-xl border border-border bg-card text-muted-foreground transition hover:bg-muted disabled:opacity-35"
                  >
                    <ChevronUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index === brands.length - 1}
                    onClick={() => onMove(brand.id, 1)}
                    aria-label={isArabic ? "نقل " + brand.name + " إلى الأسفل" : "Move " + brand.name + " down"}
                    className="grid size-11 place-items-center rounded-xl border border-border bg-card text-muted-foreground transition hover:bg-muted disabled:opacity-35"
                  >
                    <ChevronDown className="size-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-0.5">
                {listView && (
                  <button
                    type="button"
                    onClick={() => onAddProduct(brand)}
                    aria-label={t("Add product to") + " " + brand.name}
                    title={t("Add product to") + " " + brand.name}
                    className="grid size-10 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                  </button>
                )}
                <CatalogRowActions
                  entityName={brand.name}
                  entityType="Brand"
                  actions={[
                    { label: "Edit", icon: Pencil, onClick: () => onEdit(brand) },
                    { label: "View Products", icon: Eye, onClick: () => onViewProducts(brand) },
                    { label: "Assign Products", icon: Plus, onClick: () => onAddProduct(brand) },
                    {
                      label: brand.featured ? "Unfeature" : "Feature",
                      icon: Sparkles,
                      onClick: () => onToggleFeatured(brand),
                    },
                    {
                      label: brand.active ? "Hide" : "Show",
                      icon: brand.active ? EyeOff : Eye,
                      onClick: () => onToggleActive(brand),
                    },
                    { label: "Duplicate", icon: Copy, onClick: () => onDuplicate(brand) },
                  ]}
                  onDelete={() => onDelete(brand)}
                />
                </div>
              )}
            </div>
          </div>
        );
      })}
      </div>
      {!reorderMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <label className="flex items-center gap-2">{isArabic ? "في الصفحة" : "Per page"}<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); changePage(0); }} className="min-h-11 rounded-lg border border-border bg-card px-2 text-foreground">{[12,24,48].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
          <div className="flex items-center gap-2"><button type="button" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)} className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40">{isArabic ? "السابق" : "Previous"}</button><span aria-live="polite">{currentPage + 1} / {pageCount}</span><button type="button" disabled={currentPage + 1 >= pageCount} onClick={() => changePage(currentPage + 1)} className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40">{isArabic ? "التالي" : "Next"}</button></div>
        </div>
      )}
    </div>
  );
}
