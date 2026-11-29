import { useLanguage } from "@/dashboard/i18n";
import { ChevronDown, RotateCcw, Search } from "lucide-react";

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  const { t } = useLanguage();
  return (
    <label className="relative min-w-0">
      <span className="sr-only">{t(label)}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full appearance-none rounded-xl border border-border bg-card ps-3 pe-8 text-sm font-medium text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {t(option.label)}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute end-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
    </label>
  );
}

export default function BrandToolbar({
  query,
  onQueryChange,
  status,
  onStatusChange,
  homepage,
  onHomepageChange,
  sort,
  onSortChange,
  onReset,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  status: string;
  onStatusChange: (value: string) => void;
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
    <div className="mb-3 rounded-2xl border border-border bg-card p-3 shadow-[0_8px_24px_rgba(33,47,82,.04)]">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,150px)_minmax(0,160px)_minmax(0,170px)_auto]">
        <label className="relative sm:col-span-2 xl:col-span-1">
          <span className="sr-only">{t("Search Brands")}</span>
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={lang === "ar" ? "ابحث عن علامة، منتج أو SKU" : "Search brands, products or SKU"}
            className="min-h-11 w-full rounded-xl border border-border bg-card ps-9 pe-3 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </label>
        <Select
          label="Status"
          value={status}
          onChange={onStatusChange}
          options={[
            { value: "all", label: "All Status" },
            { value: "active", label: "Active" },
            { value: "hidden", label: "Hidden" },
          ]}
        />
        <Select
          label="Homepage"
          value={homepage}
          onChange={onHomepageChange}
          options={[
            { value: "all", label: "Homepage: All" },
            { value: "featured", label: "Featured" },
            { value: "not-featured", label: "Not Featured" },
          ]}
        />
        <Select
          label="Sort"
          value={sort}
          onChange={onSortChange}
          options={[
            { value: "order", label: "Custom Order" },
            { value: "name", label: "Name A–Z" },
            { value: "products", label: "Product Count" },
            { value: "updated", label: "Last Updated" },
          ]}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={onReset}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground transition hover:bg-muted"
          >
            <RotateCcw className="size-3.5" />
            {t("Reset")}
          </button>
        )}
      </div>
    </div>
  );
}
