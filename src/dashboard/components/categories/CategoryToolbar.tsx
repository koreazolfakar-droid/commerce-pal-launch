import { useLanguage } from "@/dashboard/i18n";
import { ArrowDownUp, House, RotateCcw, Search } from "lucide-react";
import type { ReactNode } from "react";

function FilterSelect({
  value,
  onChange,
  label,
  icon,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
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
 * Search, homepage filter and sort for the category list. The status filter
 * lives in the status tabs above it, next to its counts.
 */
export default function CategoryToolbar({
  query,
  onQueryChange,
  homepage,
  onHomepageChange,
  sort,
  onSortChange,
  onReset,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  homepage: string;
  onHomepageChange: (value: string) => void;
  sort: string;
  onSortChange: (value: string) => void;
  onReset?: () => void;
}) {
  const { t, lang } = useLanguage();
  const hasFilters = Boolean(query.trim()) || homepage !== "all" || sort !== "order";
  return (
    <div className="sc-list-toolbar">
      <label className="sc-list-search">
        <span className="sr-only">{t("Search Categories")}</span>
        <Search aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t("Search Categories")}
          className="sc-list-control"
        />
      </label>
      <div className="sc-list-filters">
        <FilterSelect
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
        <FilterSelect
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
        {hasFilters && onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="sc-list-text-button inline-flex items-center gap-1.5"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {lang === "ar" ? "إعادة الضبط" : "Reset"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
