import CatalogProgress from "@/dashboard/components/catalog/CatalogProgress";
import Dialog from "@/dashboard/components/page/Dialog";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import { loadAnalyticsSnapshot } from "@/dashboard/data/analytics";
import { loadBrandInventoryCosts } from "@/dashboard/data/brandRelationships";
import type { CatalogBrand } from "@/dashboard/data/brands";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { useLanguage } from "@/dashboard/i18n";
import { analyticsRange, type AnalyticsPeriod } from "@/dashboard/lib/analytics";
import {
  csvCell,
  getBrandHealth,
  prepareBrandImport,
  summarizeBrandInventoryCosts,
} from "@/dashboard/lib/brandWorkspace";
import { MONEY_LOCALE } from "@/dashboard/lib/format";
import { localizeMessage } from "@/dashboard/lib/toast";
import { useQuery } from "@tanstack/react-query";
import { Check, CopyCheck, Download, FileUp, Loader2, Pencil } from "lucide-react";
import { useRef, useState } from "react";

const usd = (value: number, digits = 2) =>
  "$" + value.toLocaleString(MONEY_LOCALE, { maximumFractionDigits: digits });

export function downloadBrandsCsv(brands: CatalogBrand[], counts: (brand: CatalogBrand) => number) {
  const rows = [
    [
      "Name",
      "Slug",
      "Description",
      "Active",
      "Featured",
      "Order",
      "Logo",
      "Cover",
      "Website",
      "SEO title",
      "SEO description",
      "Products",
    ],
    ...brands.map((brand) => [
      brand.name,
      brand.slug,
      brand.description,
      brand.active,
      brand.featured,
      brand.order,
      brand.logo,
      brand.coverImage,
      brand.website,
      brand.seoTitle,
      brand.seoDescription,
      counts(brand),
    ]),
  ];
  const blob = new Blob(["\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "space-call-brands.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Brands whose names are the same apart from spaces, dashes and letter case. */
function duplicateBrandGroups(brands: CatalogBrand[]) {
  const normalize = (name: string) =>
    name
      .normalize("NFKC")
      .trim()
      .toLocaleLowerCase()
      .replace(/[\s_-]+/g, "");
  const groups = new Map<string, CatalogBrand[]>();
  for (const brand of brands) {
    const key = normalize(brand.name);
    if (key) groups.set(key, [...(groups.get(key) ?? []), brand]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/** The same brand written twice: open either one, or merge them. */
export function BrandDuplicates({
  brands,
  canMerge,
  onSelect,
  onMerge,
}: {
  brands: CatalogBrand[];
  canMerge: boolean;
  onSelect: (brand: CatalogBrand) => void;
  onMerge: (source: CatalogBrand, destination: CatalogBrand) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const groups = duplicateBrandGroups(brands);
  if (!groups.length) return null;
  return (
    <section
      className="cb-duplicates"
      aria-label={ar ? "أسماء مكررة محتملة" : "Potential duplicate names"}
    >
      {groups.map(([first, ...others]) => (
        <div key={first.id} className="sc-notice">
          <CopyCheck aria-hidden="true" />
          <span className="grow">
            {ar ? "نفس الاسم أكتر من مرة:" : "The same name more than once:"}{" "}
            {[first, ...others].map((brand) => (
              <button
                key={brand.id}
                type="button"
                className="cb-name-link"
                onClick={() => onSelect(brand)}
              >
                <bdi dir="ltr">
                  {brand.name} /{brand.slug}
                </bdi>
              </button>
            ))}
          </span>
          {others.map((source) => (
            <button
              type="button"
              key={source.id}
              className="sc-link"
              disabled={!canMerge}
              title={
                canMerge ? undefined : ar ? "الدمج للمدير بس." : "Only an admin can merge brands."
              }
              onClick={() => onMerge(source, first)}
            >
              {ar ? "مراجعة دمج" : "Review merge"}{" "}
              <bdi dir="ltr">
                /{source.slug} → /{first.slug}
              </bdi>
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

/** Stock and what it cost, then which parts of the brand are still empty. */
export function BrandWorkspaceInsights({
  brand,
  products,
  onEdit,
}: {
  brand: CatalogBrand;
  products: DashboardProduct[];
  onEdit: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const health = getBrandHealth(brand, products.length);
  const complete = health.filter((item) => item.complete).length;
  const percent = Math.round((complete / health.length) * 100);
  const stock = products.reduce((sum, product) => sum + Math.max(0, product.stock), 0);
  const outOfStock = products.filter((product) => product.stock <= 0).length;
  const active = products.filter((product) => product.status === "Active").length;
  const costQuery = useQuery({
    queryKey: [
      "dashboard",
      "brand-costs",
      brand.id,
      products
        .map((product) => product.id + ":" + product.stock)
        .sort()
        .join(","),
    ],
    queryFn: () => loadBrandInventoryCosts(brand.id),
    staleTime: 30_000,
    retry: false,
  });
  const { stocked, costed, value } = summarizeBrandInventoryCosts(costQuery.data ?? []);
  const stats = [
    [ar ? "منتجات نشطة" : "Active products", active.toLocaleString(MONEY_LOCALE)],
    [ar ? "قطع بالمخزون" : "Stock units", stock.toLocaleString(MONEY_LOCALE)],
    [ar ? "منتجات نفدت" : "Out of stock", outOfStock.toLocaleString(MONEY_LOCALE)],
    [
      ar ? "قيمة المخزون بالكلفة" : "Stock value at known cost",
      costQuery.isSuccess && (costed || !stocked) ? usd(value) : "—",
    ],
  ];
  return (
    <section id="brand-insights" aria-label={ar ? "المخزون والاكتمال" : "Stock & health"}>
      <dl className="sc-figures">
        {stats.map(([label, amount]) => (
          <div key={label} className="sc-figure">
            <dt title={label}>{label}</dt>
            <dd>
              <bdi dir="ltr">{amount}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {costQuery.isPending ? (
        <p role="status" className="sc-muted cb-note">
          {ar ? "عم نحمّل كلفة المخزون…" : "Loading inventory cost…"}
        </p>
      ) : costQuery.isError ? (
        <p role="alert" className="sc-muted cb-note">
          {ar ? "ما قدرنا نحمّل كلفة المخزون." : "Unable to load inventory cost."}{" "}
          <button type="button" className="sc-link" onClick={() => void costQuery.refetch()}>
            {t("Retry")}
          </button>
        </p>
      ) : costed < stocked ? (
        <p className="sc-muted cb-note">
          {ar
            ? `القيمة ناقصة: الكلفة معروفة لـ ${costed} من ${stocked} منتجات متوفرة.`
            : `Partial value: the cost is known for ${costed} of ${stocked} stocked products.`}
        </p>
      ) : null}
      <div className="cb-section-line">
        <h3 className="cb-section-title grow">
          {ar ? "اكتمال بيانات العلامة" : "Brand completeness"}{" "}
          <span className="sc-muted">{percent}%</span>
        </h3>
        <button type="button" className="sc-link" onClick={onEdit}>
          <Pencil className="size-3.5" aria-hidden="true" />
          {ar ? "كمّل الناقص" : "Fill what is missing"}
        </button>
      </div>
      <CatalogProgress
        value={complete}
        max={health.length}
        label={ar ? "اكتمال البيانات" : "Brand completeness"}
      />
      <ul className="cb-health">
        {health.map((item) => (
          <li key={item.key} data-complete={item.complete}>
            <span className="cb-health-mark" aria-hidden="true">
              {item.complete ? <Check /> : null}
            </span>
            {ar ? item.ar : item.en}
            <span className="sr-only">
              {item.complete ? (ar ? "مكتمل" : "Complete") : ar ? "ناقص" : "Missing"}
            </span>
            {item.complete ? null : (
              <span aria-hidden="true" className="cb-missing">
                {ar ? "ناقص" : "Missing"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where this brand stands among the best sellers; a press opens another one. */
export function BrandSalesPanel({
  brandId,
  onSelect,
}: {
  brandId: string;
  onSelect: (id: string) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [period, setPeriod] = useState<AnalyticsPeriod>("30D");
  const result = useQuery({
    queryKey: ["dashboard", "brand-sales", period, "USD"],
    queryFn: ({ signal }) => loadAnalyticsSnapshot(analyticsRange(period), false, "USD", signal),
    staleTime: 60_000,
    retry: false,
  });
  const rows = result.data?.topBrands ?? [];
  const best = Math.max(0, ...rows.map((row) => row.revenue));
  return (
    <section id="brand-sales" aria-label={ar ? "المبيعات" : "Sales"}>
      <div className="cb-section-line">
        <div className="grow">
          <h3 className="cb-section-title">{ar ? "أفضل العلامات مبيعاً" : "Top selling brands"}</h3>
          <p className="sc-muted">
            {ar
              ? "المبيعات المكتملة بالدولار، حسب علامة المنتج هلّق"
              : "Completed sales value in USD, by current product brand"}
          </p>
        </div>
        <FilterSelect<AnalyticsPeriod>
          label={ar ? "الفترة" : "Period"}
          value={period}
          options={[
            { value: "30D", label: ar ? "آخر 30 يوم" : "30 days" },
            { value: "7D", label: ar ? "آخر 7 أيام" : "7 days" },
            { value: "90D", label: ar ? "آخر 90 يوم" : "90 days" },
            { value: "12M", label: ar ? "آخر 12 شهر" : "12 months" },
          ]}
          onChange={setPeriod}
        />
      </div>
      {result.isPending ? (
        <p role="status" className="sc-inline sc-muted py-6">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {ar ? "عم نحمّل المبيعات…" : "Loading sales…"}
        </p>
      ) : result.isError ? (
        <div role="alert" className="sc-notice" data-tone="bad">
          <span className="grow">
            {ar ? "ما قدرنا نحمّل المبيعات." : "Unable to load analytics."}
          </span>
          <button type="button" className="sc-link" onClick={() => void result.refetch()}>
            {t("Retry")}
          </button>
        </div>
      ) : rows.length ? (
        <>
          <ol className="cb-ranking">
            {rows.map((row, index) => (
              <li key={row.brandId}>
                <button
                  type="button"
                  data-current={row.brandId === brandId || undefined}
                  onClick={() => onSelect(row.brandId)}
                >
                  <span className="cb-order-number">{index + 1}</span>
                  <bdi className="sc-one-line sc-strong cb-ranking-name">{row.name}</bdi>
                  <span className="cb-ranking-bar" aria-hidden="true">
                    <i
                      style={{ width: `${best ? Math.max(2, (row.revenue / best) * 100) : 0}%` }}
                    />
                  </span>
                  <bdi dir="ltr" className="sc-strong cb-ranking-value">
                    {new Intl.NumberFormat(MONEY_LOCALE, {
                      style: "currency",
                      currency: "USD",
                    }).format(row.revenue)}
                  </bdi>
                </button>
              </li>
            ))}
          </ol>
          {rows.some((row) => row.brandId === brandId) ? null : (
            <p className="sc-muted cb-note">
              {ar
                ? "هالعلامة مش بين الأكثر مبيعاً بهالفترة."
                : "This brand is not among the best sellers in this period."}
            </p>
          )}
        </>
      ) : (
        <p className="sc-muted py-6">
          {ar ? "ما في مبيعات مكتملة بهالفترة." : "No completed sales in this period."}
        </p>
      )}
    </section>
  );
}

/** New brands from a file: checked and shown first, then added hidden. */
export function BrandImportDialog({
  brands,
  onClose,
  onImport,
}: {
  brands: CatalogBrand[];
  onClose: () => void;
  onImport: (rows: CatalogBrand[]) => Promise<boolean>;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [rows, setRows] = useState<CatalogBrand[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const readFile = async (file?: File) => {
    if (!file) return;
    setRows([]);
    setError("");
    setFileName(file.name);
    if (file.size > 250_000) {
      setError("CSV is too large.");
      return;
    }
    setBusy(true);
    try {
      setRows(prepareBrandImport(await file.text(), brands));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invalid CSV");
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!rows.length || busy) return;
    setBusy(true);
    try {
      if (await onImport(rows)) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={ar ? "استيراد علامات من CSV" : "Import brands from CSV"}
      subtitle={
        ar
          ? "بينضافوا علامات جديدة بس، ومخفيين لحد ما تظهّرهن. العلامات الموجودة ومنتجاتها ما بتتغيّر."
          : "Create new hidden brands only. Existing brands, product assignments and images are not modified."
      }
      busy={busy}
      typed={rows.length > 0}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={busy || !rows.length}
            onClick={() => void save()}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? "تأكيد الاستيراد" : "Confirm import"}
          </button>
        </>
      }
    >
      <div className="cb-stack">
        <p className="sc-ink2">
          {ar ? (
            <>
              لازم يكون بالملف عمودين: <bdi dir="ltr">Name</bdi> و<bdi dir="ltr">Slug</bdi>، ولحد
              100 علامة. وفيك تضيف <bdi dir="ltr">Description</bdi>، <bdi dir="ltr">SEO title</bdi>{" "}
              و<bdi dir="ltr">SEO description</bdi>.
            </>
          ) : (
            "Required columns: Name and Slug. Up to 100 brands. Optional: Description, SEO title, SEO description."
          )}
        </p>
        <div className="cb-file">
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            aria-label={ar ? "ملف CSV" : "CSV file"}
            className="sr-only"
            tabIndex={-1}
            disabled={busy}
            onChange={(event) => {
              void readFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="sc-btn is-tall"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <FileUp aria-hidden="true" />
            {fileName
              ? ar
                ? "اختار ملف تاني"
                : "Choose another file"
              : ar
                ? "اختار ملف"
                : "Choose a file"}
          </button>
          <bdi className="sc-muted sc-one-line grow">{fileName}</bdi>
          <button
            type="button"
            className="sc-link"
            disabled={busy}
            onClick={() => downloadBrandsCsv([], () => 0)}
          >
            <Download className="size-3.5" aria-hidden="true" />
            {ar ? "تنزيل نموذج CSV" : "Download CSV template"}
          </button>
        </div>
        {error ? (
          <p role="alert" className="sc-notice" data-tone="bad">
            {localizeMessage(error)}
          </p>
        ) : null}
        {rows.length ? (
          <div>
            <p className="cb-section-title">
              {rows.length} {ar ? "علامة جديدة" : rows.length === 1 ? "new brand" : "new brands"}
            </p>
            <ul className="sc-lines">
              {rows.map((brand) => (
                <li key={brand.slug} className="sc-side-row">
                  <bdi className="grow sc-strong">{brand.name}</bdi>
                  <bdi dir="ltr" className="sc-muted">
                    /{brand.slug}
                  </bdi>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
