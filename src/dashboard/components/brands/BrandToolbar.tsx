import { useLanguage } from "@/dashboard/i18n";
import { ArrowDownUp, House, RotateCcw, Search } from "lucide-react";
import type { ReactNode } from "react";

function Select({
  label,
  value,
  onChange,
  icon,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  icon: ReactNode;
  options: Array<{ value: string; label: string }>;
}) {
  const { t } = useLanguage();
  return (
    <label className="sc-list-select">
      <span className="sr-only">{t(label)}</span>
      {icon}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="sc-list-control"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {t(option.label)}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Search, homepage filter and sort for the brand list. The status filter is
 * the row of status tabs above it, where its counts are shown.
 */
export default function BrandToolbar({
  query,
  onQueryChange,
  status,
  homepage,
  onHomepageChange,
  sort,
  onSortChange,
  onReset,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  status: string;
  homepage: string;
  onHomepageChange: (value: string) => void;
  sort: string;
  onSortChange: (value: string) => void;
  onReset: () => void;
}) {
  const { t, lang } = useLanguage();
  const hasFilters =
    Boolean(query.trim()) || status !== "all" || homepage !== "all" || sort !== "order";
  return (
    <div className="sc-list-toolbar">
      <label className="sc-list-search">
        <span className="sr-only">{t("Search Brands")}</span>
        <Search aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={lang === "ar" ? "ابحث عن علامة، منتج أو SKU" : "Search brands, products or SKU"}
          className="sc-list-control"
        />
      </label>
      <div className="sc-list-filters">
        <Select
          label="Homepage"
          value={homepage}
          onChange={onHomepageChange}
          icon={<House aria-hidden="true" />}
          options={[
            { value: "all", label: lang === "ar" ? "الرئيسية: الكل" : "Homepage: All" },
            { value: "featured", label: "Featured" },
            { value: "not-featured", label: "Not Featured" },
          ]}
        />
        <Select
          label="Sort"
          value={sort}
          onChange={onSortChange}
          icon={<ArrowDownUp aria-hidden="true" />}
          options={[
            { value: "order", label: lang === "ar" ? "الترتيب المخصص" : "Custom Order" },
            { value: "name", label: "Name A–Z" },
            { value: "products", label: lang === "ar" ? "عدد المنتجات" : "Product Count" },
            { value: "updated", label: lang === "ar" ? "آخر تحديث" : "Last Updated" },
          ]}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={onReset}
            className="sc-list-text-button inline-flex items-center gap-1.5"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {t("Reset")}
          </button>
        )}
      </div>
    </div>
  );
}
