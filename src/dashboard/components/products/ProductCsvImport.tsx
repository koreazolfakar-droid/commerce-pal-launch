import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { checkDashboardProductImport, importDashboardProducts } from "@/dashboard/data/catalog";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import {
  PRODUCT_CSV_FIELDS,
  PRODUCT_CSV_LIMIT,
  PRODUCT_CSV_MAX_BYTES,
  readProductCsv,
  validateProductCsv,
  type ProductCsvError,
  type ProductCsvMapping,
} from "@/dashboard/lib/productCsvImport";

export default function ProductCsvImport({
  categories,
  onImported,
  onBusyChange,
}: {
  categories: Array<{ id: string; slug: string; name: string }>;
  /** Drafts were saved, so a list beside this form can reload. */
  onImported?: () => void;
  /** True while rows are being checked or saved. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [csv, setCsv] = useState<ReturnType<typeof readProductCsv> | null>(null);
  const [mapping, setMapping] = useState<ProductCsvMapping | null>(null);
  const [catalogErrors, setCatalogErrors] = useState<ProductCsvError[]>([]);
  const [validated, setValidated] = useState("");
  const [problem, setProblem] = useState<ProductCsvError | null>(null);
  const [saved, setSaved] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  const lock = useRef(false);
  const check = useMemo(
    () => (csv && mapping ? validateProductCsv(csv.body, mapping, categories) : null),
    [csv, mapping, categories],
  );
  const messages = [...(check?.errors ?? []), ...catalogErrors, ...(problem ? [problem] : [])];
  const fingerprint = JSON.stringify(check?.rows ?? []);
  const ready = validated === fingerprint;
  const productCount = new Set(check?.rows.map((row) => row.slug)).size;

  const pick = async (file: File) => {
    setCsv(null);
    setMapping(null);
    setProblem(null);
    setCatalogErrors([]);
    setValidated("");
    setSaved(0);
    try {
      if (!file.name.toLowerCase().endsWith(".csv") || file.size > PRODUCT_CSV_MAX_BYTES) {
        throw new Error(
          ar ? "اختر ملف CSV بحجم لا يتجاوز 512 كيلوبايت." : "Choose a CSV file up to 512 KB.",
        );
      }
      const next = readProductCsv(await file.text());
      setCsv(next);
      setMapping(
        Object.fromEntries(
          PRODUCT_CSV_FIELDS.map((field) => [
            field,
            next.header.findIndex(
              (heading) => heading.trim().toLowerCase().replace(/[ -]/g, "_") === field,
            ),
          ]),
        ) as ProductCsvMapping,
      );
    } catch (cause) {
      setProblem({
        row: 1,
        message: cause instanceof Error ? cause.message : "Unable to read CSV.",
      });
    }
  };

  const validateCatalog = async () => {
    if (!check?.rows.length || check.errors.length || lock.current) return;
    lock.current = true;
    setBusy(true);
    setProblem(null);
    setCatalogErrors([]);
    setValidated("");
    try {
      const errors = await checkDashboardProductImport(check.rows);
      setCatalogErrors(errors);
      if (!errors.length) setValidated(fingerprint);
    } catch (cause) {
      setProblem({
        row: 1,
        message: cause instanceof Error ? cause.message : "Unable to check the catalog.",
      });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const save = async () => {
    if (!check?.rows.length || check.errors.length || lock.current || saved || !ready) return;
    lock.current = true;
    setBusy(true);
    setProblem(null);
    try {
      setSaved(await importDashboardProducts(check.rows));
      onImported?.();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Import failed.";
      const match = /CSV row (\d+): (?<detail>.*)/i.exec(message);
      setProblem({ row: match ? Number(match[1]) : 1, message: match?.groups?.detail ?? message });
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  return (
    <section
      id="product-csv-import"
      className="dashboard-editor-panel rounded-xl border border-border bg-card"
    >
      <div className="grid gap-4 p-4">
        <p className="text-xs text-muted-foreground">
          {ar
            ? `استورد حتى ${PRODUCT_CSV_LIMIT} سطرًا كمسودات. استخدم الرابط المختصر نفسه لتجميع متغيرات المنتج.`
            : `Import up to ${PRODUCT_CSV_LIMIT} rows as drafts. Use the same explicit slug to group variants.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="dashboard-button rounded-lg border border-border px-3 py-2 text-xs"
            onClick={() =>
              downloadCsv("space-call-product-import.csv", [
                PRODUCT_CSV_FIELDS,
                [
                  "Example phone",
                  "example-phone",
                  "Verified specifications",
                  "",
                  "EXAMPLE-128",
                  "",
                  450,
                  500,
                  "brand_new",
                  '{"color":"Black","storage":"128 GB"}',
                  '{"Display":"6.1 in"}',
                ],
              ])
            }
          >
            {ar ? "تنزيل القالب" : "Download template"}
          </button>
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            aria-label={ar ? "ملف المنتجات" : "Product CSV file"}
            className="max-w-full text-xs"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void pick(file);
            }}
          />
        </div>
        {csv && mapping ? (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              {PRODUCT_CSV_FIELDS.map((field) => (
                <label key={field} className="grid gap-1 text-xs">
                  <span dir="ltr">{field}</span>
                  <select
                    value={mapping[field]}
                    disabled={busy || saved > 0}
                    className="rounded-lg border border-input bg-background p-2"
                    onChange={(event) => {
                      setMapping({ ...mapping, [field]: Number(event.target.value) });
                      setProblem(null);
                      setCatalogErrors([]);
                      setValidated("");
                    }}
                  >
                    <option value={-1}>{ar ? "تجاهل" : "Skip"}</option>
                    {csv.header.map((heading, index) => (
                      <option key={index} value={index}>
                        {heading || index + 1}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <caption className="mb-2 text-start font-semibold">
                  {ar ? "معاينة أول عشرة أسطر صالحة" : "Preview of the first ten valid rows"}
                </caption>
                <thead>
                  <tr className="border-b border-border">
                    {[
                      ar ? "السطر" : "Row",
                      ar ? "المنتج" : "Product",
                      "SKU",
                      ar ? "السعر" : "Price",
                    ].map((label) => (
                      <th key={label} className="px-2 py-1 text-start">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {check?.rows.slice(0, 10).map((item) => (
                    <tr className="border-b border-border" key={item.row}>
                      {[item.row, item.title, item.sku, item.price || "—"].map((value, index) => (
                        <td className="px-2 py-1" key={index}>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="dashboard-button rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50"
                disabled={
                  busy || ready || saved > 0 || !check?.rows.length || Boolean(check.errors.length)
                }
                onClick={() => void validateCatalog()}
              >
                {ar ? "تحقق من الكتالوج" : "Check against catalog"}
              </button>
              <button
                type="button"
                disabled={
                  busy || saved > 0 || !ready || !check?.rows.length || Boolean(check.errors.length)
                }
                className="dashboard-button dashboard-button-primary w-fit rounded-lg px-3 py-2 text-xs disabled:opacity-50"
                onClick={() => void save()}
              >
                {busy
                  ? ar
                    ? "جارٍ الاستيراد…"
                    : "Importing…"
                  : ar
                    ? "استيراد كمسودات"
                    : "Import as drafts"}{" "}
                ({productCount})
              </button>
            </div>
          </>
        ) : null}
        {messages.length ? (
          <div role="alert" className="grid gap-2 text-xs text-rose-700 dark:text-rose-300">
            <ul className="max-h-48 list-inside list-disc overflow-y-auto">
              {messages.map((error, index) => (
                <li key={index}>
                  {ar ? "السطر" : "Row"} {error.row}. {error.message}
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="w-fit rounded-lg border border-border px-3 py-2"
              onClick={() =>
                downloadCsv("space-call-import-errors.csv", [
                  ["Row", "Error"],
                  ...messages.map((error) => [error.row, error.message]),
                ])
              }
            >
              {ar ? "تنزيل تقرير الأخطاء" : "Download error report"}
            </button>
          </div>
        ) : null}
        {saved ? (
          <p role="status" className="text-xs font-semibold">
            {ar ? `تم حفظ ${saved} مسودة.` : `${saved} products saved as drafts.`}
          </p>
        ) : null}
      </div>
    </section>
  );
}
