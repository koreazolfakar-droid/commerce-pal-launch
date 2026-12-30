import FilterPanel from "@/dashboard/components/page/FilterPanel";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import type { CatalogHomepage, CatalogSort, CatalogView } from "@/dashboard/lib/catalogRecords";
import { useLanguage } from "@/dashboard/i18n";
import { LayoutGrid, List, Plus, Search, X } from "lucide-react";
import type { ReactNode } from "react";

export function CatalogSortSelect({
  value,
  onChange,
}: {
  value: CatalogSort;
  onChange: (value: CatalogSort) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <FilterSelect<CatalogSort>
      label={t("Sort")}
      value={value}
      options={[
        { value: "order", label: ar ? "ترتيب المتجر" : "Custom Order" },
        { value: "name", label: t("Name A–Z") },
        { value: "products", label: ar ? "عدد المنتجات" : "Product Count" },
        { value: "updated", label: ar ? "آخر تعديل" : "Last Updated" },
      ]}
      onChange={onChange}
    />
  );
}

/** Search, filters and order above the list; phones also get "add" here. */
export function CatalogTools({
  searchLabel,
  placeholder,
  query,
  onQueryChange,
  homepage,
  onHomepageChange,
  sort,
  onSortChange,
  filterCount,
  extraFilters,
  addLabel,
  onAdd,
}: {
  searchLabel: string;
  placeholder: string;
  query: string;
  onQueryChange: (value: string) => void;
  homepage: CatalogHomepage;
  onHomepageChange: (value: CatalogHomepage) => void;
  sort: CatalogSort;
  onSortChange: (value: CatalogSort) => void;
  filterCount: number;
  extraFilters?: ReactNode;
  addLabel: string;
  onAdd: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <div className="sc-tools">
      <label className="sc-search">
        <span className="sr-only">{searchLabel}</span>
        <Search aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={placeholder}
        />
      </label>
      <FilterPanel label={ar ? "فلترة" : "Filters"} count={filterCount}>
        <label className="sc-field-line">
          <span>{t("Homepage")}</span>
          <select
            value={homepage}
            onChange={(event) => onHomepageChange(event.target.value as CatalogHomepage)}
          >
            <option value="all">{ar ? "الكل" : "Homepage: All"}</option>
            <option value="featured">{t("Featured")}</option>
            <option value="not-featured">{t("Not Featured")}</option>
          </select>
        </label>
        {extraFilters}
      </FilterPanel>
      <div className="sc-only-wide">
        <CatalogSortSelect value={sort} onChange={onSortChange} />
      </div>
      <button
        type="button"
        className="sc-btn is-tall is-icon is-primary cb-phone-add"
        aria-label={addLabel}
        onClick={onAdd}
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}

export function CatalogFilterChip({
  children,
  onRemove,
}: {
  children: ReactNode;
  onRemove: () => void;
}) {
  const { lang } = useLanguage();
  return (
    <span className="sc-chip">
      <span className="sc-chip-text">{children}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={lang === "ar" ? "شيل هالفلتر" : "Remove this filter"}
      >
        <X aria-hidden="true" />
      </button>
    </span>
  );
}

/** The two ways to see the list, in the list's own head. */
export function CatalogViewToggle({
  value,
  gridLabel,
  onChange,
}: {
  value: CatalogView;
  gridLabel: string;
  onChange: (value: CatalogView) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <div className="sc-seg is-icons" role="group" aria-label={ar ? "طريقة العرض" : "Layout"}>
      {(
        [
          { view: "list", label: ar ? "لائحة" : "List", icon: List },
          { view: "grid", label: gridLabel, icon: LayoutGrid },
        ] as const
      ).map(({ view, label, icon: Icon }) => (
        <button
          key={view}
          type="button"
          aria-pressed={value === view}
          aria-label={label}
          title={label}
          onClick={() => onChange(view)}
        >
          <Icon aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
