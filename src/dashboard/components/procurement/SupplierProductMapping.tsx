import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import {
  History,
  Link2,
  Loader2,
  Package,
  Pencil,
  Plus,
  Save,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import type { ReceivingSupplier } from "@/dashboard/data/receiving";
import {
  deleteSupplierLink,
  isMappingUnavailable,
  linkSuggestions,
  loadMappingProductOptions,
  loadMappingSuggestions,
  loadSupplierLinks,
  saveSupplierLink,
  setPreferredSupplierLink,
  type MappingProductOption,
  type MappingSuggestion,
} from "@/dashboard/data/supplierMapping";
import {
  blankLinkDraft,
  linkToDraft,
  linksForTarget,
  mappingCoverage,
  mappingKey,
  marginPercent,
  preferredLink,
  validateLinkDraft,
  type SupplierLinkDraft,
  type SupplierProductLink,
} from "@/dashboard/lib/supplierMapping";

const FILTERS = ["all", "unmapped", "no-preferred", "mapped"] as const;
type Filter = (typeof FILTERS)[number];
const PAGE_SIZE = 40;
/**
 * One column template for the header and every row. The last column is a fixed
 * width: as "auto" it was 0 in the empty header and button-wide in the rows, so
 * the header labels sat over the wrong values.
 */
const MAPPING_COLUMNS = "md:grid-cols-[1.6fr_.5fr_1.2fr_.6fr_.5fr_6.5rem]";

function formatMoney(value: number | null, currency = "USD") {
  if (value === null) return "—";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "LBP" ? 0 : 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export default function SupplierProductMapping({ suppliers }: { suppliers: ReceivingSupplier[] }) {
  const { lang } = useLanguage();
  const L = (en: string, ar: string) => (lang === "ar" ? ar : en);
  const [filter, setFilter] = useDashboardQueryState<Filter>("mapping", "all", FILTERS);
  const [supplierFilter, setSupplierFilter] = useDashboardQueryState<string>("supplier", "");
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [links, setLinks] = useState<SupplierProductLink[]>([]);
  const [products, setProducts] = useState<MappingProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<SupplierLinkDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [suggestions, setSuggestions] = useState<MappingSuggestion[] | null>(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const editorRef = useRef<HTMLDivElement>(null);

  const supplierById = useMemo(
    () => new Map(suppliers.map((item) => [item.id, item])),
    [suppliers],
  );
  const productByKey = useMemo(() => new Map(products.map((item) => [item.key, item])), [products]);
  const optionFor = useCallback(
    (productId: string, variantId: string | null) =>
      productByKey.get(mappingKey(productId, variantId)) ??
      (variantId
        ? undefined
        : products.find((item) => item.productId === productId && !item.variantId)),
    [productByKey, products],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [nextProducts, nextLinks] = await Promise.all([
        loadMappingProductOptions(),
        loadSupplierLinks().catch((cause) => {
          if (isMappingUnavailable(cause)) return null;
          throw cause;
        }),
      ]);
      if (!mounted.current) return;
      setProducts(nextProducts);
      setUnavailable(nextLinks === null);
      setLinks(nextLinks ?? []);
    } catch (cause) {
      if (mounted.current)
        setLoadError(cause instanceof Error ? cause.message : "Unable to load supplier mapping.");
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  useEffect(() => setVisible(PAGE_SIZE), [filter, supplierFilter, query]);

  const coverage = useMemo(() => mappingCoverage(products, links), [products, links]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((product) => {
      const productLinks = linksForTarget(links, product).filter((link) => link.isActive);
      if (supplierFilter && !productLinks.some((link) => link.supplierId === supplierFilter))
        return false;
      if (filter === "unmapped" && productLinks.length) return false;
      if (filter === "mapped" && !productLinks.length) return false;
      if (filter === "no-preferred" && (!productLinks.length || preferredLink(links, product)))
        return false;
      if (!needle) return true;
      const supplierText = productLinks
        .map((link) => `${supplierById.get(link.supplierId)?.name ?? ""} ${link.supplierSku ?? ""}`)
        .join(" ");
      return `${product.title} ${product.sku} ${supplierText}`.toLowerCase().includes(needle);
    });
  }, [filter, links, products, query, supplierById, supplierFilter]);

  const selected = selectedKey ? (productByKey.get(selectedKey) ?? null) : null;
  const selectedLinks = selected ? linksForTarget(links, selected) : [];
  const activeSuppliers = suppliers.filter((supplier) => supplier.isActive);

  const openProduct = (product: MappingProductOption) => {
    if (lock.current) return;
    setSelectedKey(product.key);
    setDraft(null);
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }),
    );
  };

  const startNewLink = (product: MappingProductOption) => {
    const used = new Set(linksForTarget(links, product).map((link) => link.supplierId));
    const supplierId =
      (supplierFilter && !used.has(supplierFilter) ? supplierFilter : "") ||
      activeSuppliers.find((supplier) => !used.has(supplier.id))?.id ||
      "";
    setDraft({
      ...blankLinkDraft({ productId: product.productId, variantId: product.variantId, supplierId }),
      isPreferred: !preferredLink(links, product),
    });
  };

  const run = async (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    try {
      await work();
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : L("Saving failed.", "فشل الحفظ."));
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const saveDraft = () =>
    run(async () => {
      if (!draft) return;
      const errors = Object.values(validateLinkDraft(draft));
      if (errors.length) {
        toast.error(errors[0]);
        return;
      }
      await saveSupplierLink(draft);
      toast.success(
        draft.id
          ? L("Supplier link updated.", "تم تحديث ربط المورّد.")
          : L("Supplier linked.", "تم ربط المورّد."),
      );
      setDraft(null);
      const next = await loadSupplierLinks();
      if (mounted.current) setLinks(next);
    });

  const makePreferred = (link: SupplierProductLink) =>
    run(async () => {
      await setPreferredSupplierLink(link.id);
      const next = await loadSupplierLinks();
      if (mounted.current) setLinks(next);
      toast.success(L("Preferred supplier set.", "صار هيدا المورّد المفضّل."));
    });

  const removeLink = (link: SupplierProductLink) => {
    const name = supplierById.get(link.supplierId)?.name ?? "";
    if (!window.confirm(L(`Remove ${name} from this product?`, `شيل ${name} من هالمنتج؟`))) return;
    void run(async () => {
      await deleteSupplierLink(link.id);
      if (draft?.id === link.id) setDraft(null);
      const next = await loadSupplierLinks();
      if (mounted.current) setLinks(next);
      toast.success(L("Supplier link removed.", "انشال ربط المورّد."));
    });
  };

  const openSuggestions = async () => {
    if (suggestions) {
      setSuggestions(null);
      return;
    }
    setSuggestionsLoading(true);
    try {
      const next = await loadMappingSuggestions(supplierFilter || undefined);
      if (mounted.current) setSuggestions(next);
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : L("Unable to load suggestions.", "ما قدرنا نجيب الاقتراحات."),
      );
    } finally {
      if (mounted.current) setSuggestionsLoading(false);
    }
  };

  const acceptSuggestions = (items: MappingSuggestion[]) =>
    run(async () => {
      const count = await linkSuggestions(items);
      const [nextLinks, nextSuggestions] = await Promise.all([
        loadSupplierLinks(),
        loadMappingSuggestions(supplierFilter || undefined),
      ]);
      if (!mounted.current) return;
      setLinks(nextLinks);
      setSuggestions(nextSuggestions);
      toast.success(L(`${count} supplier links added.`, `انضاف ${count} ربط مورّد.`));
    });

  if (loading && !products.length) {
    return (
      <div className="grid min-h-[320px] place-items-center rounded-2xl border border-border bg-card">
        <Loader2 className="size-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  const stat = (
    label: string,
    value: number,
    tone: string,
    onClick?: () => void,
    active?: boolean,
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-2xl border bg-card p-4 text-start transition hover:border-indigo-200 ${active ? "border-indigo-300 ring-2 ring-indigo-100" : "border-border"}`}
    >
      <div className="text-[10px] font-bold uppercase tracking-[.08em] text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${tone}`}>{value}</div>
    </button>
  );

  return (
    <div data-testid="supplier-product-mapping" aria-busy={loading || saving}>
      {loadError && (
        <DashboardLoadError message={loadError} busy={loading} onRetry={() => void load()} />
      )}

      {unavailable && (
        <div
          role="status"
          className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-[12px] text-amber-800"
        >
          {L(
            "Supplier mapping needs its database update before links can be saved. Products are shown so you can plan.",
            "ربط الموردين بحاجة تحديث قاعدة البيانات قبل ما ينحفظ أي ربط. المنتجات ظاهرة لتقدر تخطط.",
          )}
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stat(
          L("Products and options", "المنتجات وخياراتها"),
          coverage.total,
          "text-[#14203a]",
          () => setFilter("all"),
          filter === "all",
        )}
        {stat(
          L("Linked to a supplier", "مربوطة بمورّد"),
          coverage.mapped,
          "text-emerald-600",
          () => setFilter("mapped"),
          filter === "mapped",
        )}
        {stat(
          L("No supplier yet", "بلا مورّد"),
          coverage.unmapped,
          "text-rose-600",
          () => setFilter("unmapped"),
          filter === "unmapped",
        )}
        {stat(
          L("No preferred supplier", "بلا مورّد مفضّل"),
          coverage.withoutPreferred,
          "text-amber-600",
          () => setFilter("no-preferred"),
          filter === "no-preferred",
        )}
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label={L(
              "Search products, SKUs or supplier codes",
              "دوّر على منتج أو SKU أو كود مورّد",
            )}
            placeholder={L(
              "Search products, SKUs or supplier codes",
              "دوّر على منتج أو SKU أو كود مورّد",
            )}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-10 w-full rounded-xl border border-slate-200 ps-9 pe-3 text-[11px]"
          />
        </div>
        <select
          aria-label={L("Filter by supplier", "فلترة حسب المورّد")}
          value={supplierFilter}
          onChange={(event) => setSupplierFilter(event.target.value)}
          className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
        >
          <option value="">{L("All suppliers", "كل الموردين")}</option>
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
              {supplier.isActive ? "" : ` (${L("inactive", "موقوف")})`}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={unavailable || suggestionsLoading}
          onClick={() => void openSuggestions()}
          aria-expanded={Boolean(suggestions)}
          className="dashboard-button"
        >
          {suggestionsLoading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <History className="size-3.5" />
          )}
          {L("Suggest from purchase orders", "اقتراحات من أوامر الشراء")}
        </button>
      </div>

      {suggestions && (
        <section
          aria-label={L("Suggestions from purchase orders", "اقتراحات من أوامر الشراء")}
          className="mb-5 overflow-hidden rounded-2xl border border-indigo-100 bg-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
            <div>
              <div className="text-[13px] font-bold text-[#14203a]">
                {L("Bought before, not linked yet", "انشرت قبل، ولسّا مش مربوطة")}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">
                {L(
                  "From approved and received purchase orders, with the last cost paid.",
                  "من أوامر الشراء الموافق عليها والمستلمة، مع آخر سعر انفع.",
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving || !suggestions.length}
                onClick={() => void acceptSuggestions(suggestions)}
                className="dashboard-button dashboard-button-primary"
              >
                <Link2 className="size-3.5" />{" "}
                {L(`Link all (${suggestions.length})`, `اربط الكل (${suggestions.length})`)}
              </button>
              <button
                type="button"
                onClick={() => setSuggestions(null)}
                aria-label={L("Close suggestions", "سكّر الاقتراحات")}
                className="grid size-9 place-items-center rounded-lg hover:bg-slate-100"
              >
                <X className="size-4 text-slate-500" />
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {!suggestions.length && (
              <p role="status" className="p-5 text-center text-[12px] text-slate-500">
                {L(
                  "Every product bought on a purchase order is already linked.",
                  "كل منتج انشرى بأمر شراء صار مربوط.",
                )}
              </p>
            )}
            {suggestions.slice(0, 30).map((item) => {
              const product = optionFor(item.productId, item.variantId);
              return (
                <div
                  key={`${item.supplierId}:${item.productId}:${item.variantId ?? ""}`}
                  className="grid gap-2 p-3 md:grid-cols-[1.4fr_1fr_.8fr_.6fr_auto] md:items-center"
                >
                  <div className="text-[12px] font-semibold text-slate-800">
                    {product?.title ?? L("Product", "منتج")}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {supplierById.get(item.supplierId)?.name ?? "—"}
                  </div>
                  <div className="text-[11px] font-bold text-slate-700">
                    {formatMoney(item.lastUnitCost, item.currency)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {L(`${item.orderCount} POs`, `${item.orderCount} أمر شراء`)}
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void acceptSuggestions([item])}
                    className="dashboard-button"
                  >
                    <Link2 className="size-3.5" /> {L("Link", "اربط")}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {selected && (
        <section
          ref={editorRef}
          aria-label={L("Suppliers for this product", "موردين هالمنتج")}
          className="mb-5 scroll-mt-24 rounded-2xl border border-border bg-card p-5 shadow-[0_8px_24px_rgba(33,47,82,.05)]"
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[.08em] text-slate-400">
                {L("Suppliers for", "موردين")}
              </div>
              <div className="text-[15px] font-bold text-[#14203a]">{selected.title}</div>
              <div className="mt-1 text-[10px] text-slate-400">
                {selected.sku || L("No SKU", "بلا SKU")} · {L("Price", "السعر")}{" "}
                {formatMoney(selected.price)} · {L("Avg cost", "متوسط الكلفة")}{" "}
                {formatMoney(selected.averageCost)} · {L("Stock", "المخزون")} {selected.stock}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving || unavailable || !activeSuppliers.length}
                onClick={() => startNewLink(selected)}
                className="dashboard-button dashboard-button-primary"
              >
                <Plus className="size-3.5" /> {L("Add supplier", "زيد مورّد")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedKey(null);
                  setDraft(null);
                }}
                disabled={saving}
                aria-label={L("Close", "سكّر")}
                className="grid size-9 place-items-center rounded-lg hover:bg-slate-100"
              >
                <X className="size-4 text-slate-500" />
              </button>
            </div>
          </div>

          {!selectedLinks.length && !draft && (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-[12px] text-slate-500">
              {L("No supplier is linked to this product yet.", "ما في مورّد مربوط بهالمنتج لسّا.")}
            </p>
          )}

          {selectedLinks.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-start text-[11px]">
                <thead>
                  <tr className="text-[9px] uppercase tracking-[.08em] text-slate-400">
                    <th className="p-2 text-start">{L("Supplier", "المورّد")}</th>
                    <th className="p-2 text-start">{L("Supplier code", "كود المورّد")}</th>
                    <th className="p-2 text-start">{L("Cost", "الكلفة")}</th>
                    <th className="p-2 text-start">{L("Margin", "الهامش")}</th>
                    <th className="p-2 text-start">{L("Min order", "أقل طلب")}</th>
                    <th className="p-2 text-start">{L("Lead time", "مدة التوصيل")}</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedLinks.map((link) => {
                    const margin =
                      link.currency === "USD" ? marginPercent(selected.price, link.unitCost) : null;
                    return (
                      <tr key={link.id} className={link.isActive ? "" : "opacity-50"}>
                        <td className="p-2">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                            {link.isPreferred && (
                              <Star
                                aria-label={L("Preferred", "مفضّل")}
                                className="size-3.5 fill-amber-400 text-amber-400"
                              />
                            )}
                            {supplierById.get(link.supplierId)?.name ?? "—"}
                          </div>
                          {!link.variantId && selected.variantId && (
                            <div className="text-[9px] text-slate-400">
                              {L("Linked for all variants", "مربوط لكل النسخ")}
                            </div>
                          )}
                          {!link.isActive && (
                            <div className="text-[9px] text-slate-400">{L("Paused", "موقوف")}</div>
                          )}
                        </td>
                        <td className="p-2 font-mono text-[10px] text-indigo-600">
                          {link.supplierSku ?? "—"}
                        </td>
                        <td className="p-2 font-bold text-slate-700">
                          {formatMoney(link.unitCost, link.currency)}
                        </td>
                        <td
                          className={`p-2 font-semibold ${margin !== null && margin < 10 ? "text-rose-600" : "text-emerald-600"}`}
                        >
                          {margin === null ? "—" : `${margin}%`}
                        </td>
                        <td className="p-2 text-slate-600">{link.minOrderQuantity}</td>
                        <td className="p-2 text-slate-600">
                          {link.leadTimeDays === null
                            ? "—"
                            : L(`${link.leadTimeDays} days`, `${link.leadTimeDays} يوم`)}
                        </td>
                        <td className="p-2">
                          <div className="flex justify-end gap-1">
                            {!link.isPreferred && link.isActive && (
                              <button
                                type="button"
                                disabled={saving || unavailable}
                                onClick={() => void makePreferred(link)}
                                className="dashboard-button"
                                title={L("Make preferred", "خلّيه المفضّل")}
                              >
                                <Star className="size-3.5" />{" "}
                                <span className="sr-only md:not-sr-only">
                                  {L("Preferred", "مفضّل")}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={saving || unavailable}
                              onClick={() => setDraft(linkToDraft(link))}
                              aria-label={L("Edit link", "عدّل الربط")}
                              className="grid size-8 place-items-center rounded-lg hover:bg-slate-100"
                            >
                              <Pencil className="size-3.5 text-slate-500" />
                            </button>
                            <button
                              type="button"
                              disabled={saving || unavailable}
                              onClick={() => removeLink(link)}
                              aria-label={L("Remove link", "شيل الربط")}
                              className="grid size-8 place-items-center rounded-lg text-rose-500 hover:bg-rose-50"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {draft && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveDraft();
              }}
              className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4"
            >
              <div className="mb-3 text-[12px] font-bold text-[#14203a]">
                {draft.id
                  ? L("Edit supplier link", "عدّل ربط المورّد")
                  : L("Link a supplier", "اربط مورّد")}
              </div>
              <fieldset
                disabled={saving}
                className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-4"
              >
                <label className="text-[10px] font-semibold text-slate-500">
                  {L("Supplier", "المورّد")}
                  <select
                    required
                    disabled={Boolean(draft.id)}
                    value={draft.supplierId}
                    onChange={(event) => setDraft({ ...draft, supplierId: event.target.value })}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                  >
                    <option value="">{L("Choose supplier", "اختار مورّد")}</option>
                    {suppliers
                      .filter((supplier) => supplier.isActive || supplier.id === draft.supplierId)
                      .map((supplier) => (
                        <option
                          key={supplier.id}
                          value={supplier.id}
                          disabled={
                            !draft.id &&
                            selectedLinks.some(
                              (link) =>
                                link.supplierId === supplier.id &&
                                link.variantId === draft.variantId,
                            )
                          }
                        >
                          {supplier.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="text-[10px] font-semibold text-slate-500">
                  {L("Supplier code (their SKU)", "كود المنتج عند المورّد")}
                  <input
                    value={draft.supplierSku}
                    maxLength={120}
                    onChange={(event) => setDraft({ ...draft, supplierSku: event.target.value })}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-[12px]"
                  />
                </label>
                <label className="text-[10px] font-semibold text-slate-500">
                  {L("Unit cost", "سعر الكلفة")}
                  <div className="mt-1 flex gap-1">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      value={draft.unitCost}
                      onChange={(event) => setDraft({ ...draft, unitCost: event.target.value })}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                    />
                    <select
                      aria-label={L("Currency", "العملة")}
                      value={draft.currency}
                      onChange={(event) => setDraft({ ...draft, currency: event.target.value })}
                      className="h-10 rounded-xl border border-slate-200 bg-white px-2 text-[11px]"
                    >
                      <option value="USD">USD</option>
                      <option value="LBP">LBP</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </div>
                </label>
                <label className="text-[10px] font-semibold text-slate-500">
                  {L("Name at supplier", "الاسم عند المورّد")}
                  <input
                    value={draft.supplierProductName}
                    maxLength={240}
                    onChange={(event) =>
                      setDraft({ ...draft, supplierProductName: event.target.value })
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                  />
                </label>
                <label className="text-[10px] font-semibold text-slate-500">
                  {L("Minimum order", "أقل كمية طلب")}
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={draft.minOrderQuantity}
                    onChange={(event) =>
                      setDraft({ ...draft, minOrderQuantity: event.target.value })
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                  />
                </label>
                <label className="text-[10px] font-semibold text-slate-500">
                  {L("Lead time (days)", "مدة التوصيل (أيام)")}
                  <input
                    type="number"
                    min={0}
                    max={365}
                    step={1}
                    value={draft.leadTimeDays}
                    onChange={(event) => setDraft({ ...draft, leadTimeDays: event.target.value })}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                  />
                </label>
                <label className="text-[10px] font-semibold text-slate-500 md:col-span-2">
                  {L("Notes", "ملاحظات")}
                  <input
                    value={draft.notes}
                    maxLength={1000}
                    onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                  />
                </label>
                <label className="flex h-10 items-center gap-2 self-end rounded-xl border border-slate-200 bg-white px-3 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.isPreferred && draft.isActive}
                    disabled={!draft.isActive}
                    onChange={(event) => setDraft({ ...draft, isPreferred: event.target.checked })}
                  />
                  {L("Preferred supplier", "المورّد المفضّل")}
                </label>
                <label className="flex h-10 items-center gap-2 self-end rounded-xl border border-slate-200 bg-white px-3 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.isActive}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        isActive: event.target.checked,
                        isPreferred: event.target.checked && draft.isPreferred,
                      })
                    }
                  />
                  {L("Active", "فعّال")}
                </label>
              </fieldset>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setDraft(null)}
                  className="dashboard-button"
                >
                  {L("Cancel", "إلغاء")}
                </button>
                <button
                  type="submit"
                  disabled={saving || !draft.supplierId}
                  className="dashboard-button dashboard-button-primary"
                >
                  {saving ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}{" "}
                  {L("Save link", "احفظ الربط")}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-slate-100 p-4">
          <div className="flex items-center gap-2 text-[14px] font-bold text-[#14203a]">
            <Package className="size-4" />{" "}
            {L("Product ↔ supplier mapping", "ربط المنتجات بالموردين")}
          </div>
          <span className="text-[10px] font-bold text-slate-400">{rows.length}</span>
        </div>
        <div
          className={`hidden gap-3 border-b border-slate-100 px-4 py-2 text-[9px] font-bold uppercase tracking-[.08em] text-slate-400 md:grid ${MAPPING_COLUMNS}`}
        >
          <span>{L("Product", "المنتج")}</span>
          <span>{L("Stock", "المخزون")}</span>
          <span>{L("Preferred supplier", "المورّد المفضّل")}</span>
          <span>{L("Margin", "الهامش")}</span>
          <span>{L("Suppliers", "الموردين")}</span>
          <span />
        </div>
        <div className="divide-y divide-slate-100">
          {!rows.length && (
            <div role="status" className="p-6 text-center text-sm text-muted-foreground">
              {L(
                "No products match. Try another filter or search.",
                "ما في منتجات مطابقة. جرّب فلتر أو بحث تاني.",
              )}
            </div>
          )}
          {rows.slice(0, visible).map((product) => {
            const productLinks = linksForTarget(links, product).filter((link) => link.isActive);
            const preferred = preferredLink(links, product);
            const margin =
              preferred && preferred.currency === "USD"
                ? marginPercent(product.price, preferred.unitCost)
                : null;
            const isSelected = product.key === selectedKey;
            return (
              <div
                key={product.key}
                data-testid="mapping-row"
                className={`grid gap-3 p-4 md:items-center ${MAPPING_COLUMNS} ${isSelected ? "bg-indigo-50/40" : ""}`}
              >
                <div className="min-w-0">
                  <div
                    dir="auto"
                    className="truncate text-[12px] font-bold text-slate-800 rtl:text-right"
                  >
                    {product.productTitle ?? product.title}
                  </div>
                  {/* Options of one product share its name; the option tells the rows apart. */}
                  {product.variantTitle ? (
                    <div dir="auto" className="truncate text-[11px] text-slate-600 rtl:text-right">
                      {product.variantTitle}
                    </div>
                  ) : null}
                  <div className="mt-0.5 font-mono text-[9px] text-slate-400">
                    {product.sku || L("No SKU", "بلا SKU")}
                  </div>
                </div>
                <div className="text-[11px] text-slate-600">
                  <span className="md:hidden text-slate-400">{L("Stock", "المخزون")}: </span>
                  {product.stock}
                </div>
                <div className="min-w-0 text-[11px]">
                  {preferred ? (
                    <div className="flex items-center gap-1.5">
                      <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />
                      <span className="truncate font-semibold text-slate-700">
                        {supplierById.get(preferred.supplierId)?.name ?? "—"}
                      </span>
                      <span className="shrink-0 text-slate-500">
                        {formatMoney(preferred.unitCost, preferred.currency)}
                      </span>
                    </div>
                  ) : productLinks.length ? (
                    <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-700">
                      {L("Pick a preferred supplier", "اختار مورّد مفضّل")}
                    </span>
                  ) : (
                    <span className="rounded-full bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-600">
                      {L("No supplier", "بلا مورّد")}
                    </span>
                  )}
                </div>
                <div
                  className={`text-[11px] font-semibold ${margin !== null && margin < 10 ? "text-rose-600" : "text-slate-600"}`}
                >
                  <span className="md:hidden text-slate-400">{L("Margin", "الهامش")}: </span>
                  {margin === null ? "—" : `${margin}%`}
                </div>
                <div className="text-[11px] font-bold text-slate-700">
                  <span className="md:hidden font-normal text-slate-400">
                    {L("Suppliers", "الموردين")}:{" "}
                  </span>
                  {productLinks.length}
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => openProduct(product)}
                  className="dashboard-button justify-self-start md:justify-self-end"
                >
                  <Link2 className="size-3.5" /> {L("Manage", "إدارة")}
                </button>
              </div>
            );
          })}
        </div>
        {rows.length > visible && (
          <div className="border-t border-slate-100 p-3 text-center">
            <button
              type="button"
              onClick={() => setVisible((count) => count + PAGE_SIZE)}
              className="dashboard-button"
            >
              {L(
                `Show more (${rows.length - visible} left)`,
                `اعرض أكتر (باقي ${rows.length - visible})`,
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
