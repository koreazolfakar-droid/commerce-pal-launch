import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  History,
  Loader2,
  Package,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import Dialog from "@/dashboard/components/page/Dialog";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import { PurchaseInput, PurchaseSelect } from "@/dashboard/components/purchasing/PurchaseField";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useLanguage } from "@/dashboard/i18n";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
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

export default function SupplierProductMapping({
  suppliers,
  actions,
}: {
  suppliers: ReceivingSupplier[];
  /** The page's own buttons, beside the search on phones. */
  actions?: ReactNode;
}) {
  const { t, lang } = useLanguage();
  const phone = useMediaQuery("(max-width: 1023px)");
  const formId = useId();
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
  /** The link form as it opened, to know whether something was typed. */
  const [openedDraft, setOpenedDraft] = useState("");
  const draftChanged = draft !== null && JSON.stringify(draft) !== openedDraft;
  useDashboardUnsavedChanges(draftChanged);
  const openDraft = (next: SupplierLinkDraft) => {
    setOpenedDraft(JSON.stringify(next));
    setDraft(next);
  };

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
  };

  const startNewLink = (product: MappingProductOption) => {
    const used = new Set(linksForTarget(links, product).map((link) => link.supplierId));
    const supplierId =
      (supplierFilter && !used.has(supplierFilter) ? supplierFilter : "") ||
      activeSuppliers.find((supplier) => !used.has(supplier.id))?.id ||
      "";
    openDraft({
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

  // The control that was pressed may be gone after a save: the focus stays in the dialog.
  useEffect(() => {
    if (saving || document.activeElement !== document.body) return;
    const open = document.querySelector<HTMLElement>('[role="dialog"]');
    const next = open?.querySelector<HTMLElement>(".sc-dialog-foot .is-primary:not([disabled])");
    (next ?? open)?.focus();
  }, [saving]);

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

  const closeProduct = () => {
    if (saving || (draftChanged && !window.confirm(t("Discard unsaved changes?")))) return;
    setSelectedKey(null);
    setDraft(null);
  };
  const closeDraft = () => {
    if (saving || (draftChanged && !window.confirm(t("Discard unsaved changes?")))) return;
    setDraft(null);
  };
  const marginOf = (product: MappingProductOption, link: SupplierProductLink | null | undefined) =>
    link && link.currency === "USD" ? marginPercent(product.price, link.unitCost) : null;
  const marginText = (margin: number | null) => (
    <bdi dir="ltr" className={margin !== null && margin < 10 ? "sc-bad" : undefined}>
      {margin === null ? "—" : `${margin}%`}
    </bdi>
  );
  const supplierName = (id: string) => supplierById.get(id)?.name ?? "—";
  const preferredCell = (product: MappingProductOption, linked: number) => {
    const preferred = preferredLink(links, product);
    if (preferred)
      return (
        <span className="sc-pu-preferred">
          <Star aria-hidden="true" />
          <bdi className="sc-one-line">{supplierName(preferred.supplierId)}</bdi>
          <bdi dir="ltr" className="sc-muted">
            {formatMoney(preferred.unitCost, preferred.currency)}
          </bdi>
        </span>
      );
    return linked ? (
      <Pill tone="warn">{L("Pick a preferred supplier", "اختار مورّد مفضّل")}</Pill>
    ) : (
      <Pill tone="plain">{L("No supplier", "بلا مورّد")}</Pill>
    );
  };
  const filters: { value: Filter; label: string; count: number }[] = [
    {
      value: "all",
      label: L("Products and options", "المنتجات وخياراتها"),
      count: coverage.total,
    },
    {
      value: "mapped",
      label: L("Linked to a supplier", "مربوطة بمورّد"),
      count: coverage.mapped,
    },
    { value: "unmapped", label: L("No supplier yet", "بلا مورّد"), count: coverage.unmapped },
    {
      value: "no-preferred",
      label: L("No preferred supplier", "بلا مورّد مفضّل"),
      count: coverage.withoutPreferred,
    },
  ];
  const searchName = L(
    "Search products, SKUs or supplier codes",
    "دوّر على منتج أو SKU أو كود مورّد",
  );
  const waiting = loading && !products.length;

  return (
    <div
      data-testid="supplier-product-mapping"
      aria-busy={loading || saving}
      className="sc-pu-mapping"
    >
      {loadError ? (
        <div className="sc-notice" data-tone={products.length ? undefined : "bad"} role="alert">
          <span className="grow break-words">{localizeMessage(loadError, lang)}</span>
          <button type="button" className="sc-link" disabled={loading} onClick={() => void load()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}
      {unavailable ? (
        <div role="status" className="sc-notice">
          <span className="grow">
            {L(
              "Supplier mapping needs its database update before links can be saved. Products are shown so you can plan.",
              "ربط الموردين بحاجة تحديث قاعدة البيانات قبل ما ينحفظ أي ربط. المنتجات ظاهرة لتقدر تخطط.",
            )}
          </span>
        </div>
      ) : null}

      <nav className="sc-stages" aria-label={L("Supplier links", "ربط الموردين")}>
        {filters.map((item) => (
          <button
            key={item.value}
            type="button"
            className="sc-stage"
            aria-pressed={filter === item.value}
            onClick={() => setFilter(item.value)}
          >
            <span className="sc-stage-label">{item.label}</span>
            <span className="sc-stage-count">{waiting ? "—" : item.count}</span>
          </button>
        ))}
      </nav>

      <div className="sc-tools sc-pu-mapping-tools">
        <label className="sc-search">
          <span className="sr-only">{searchName}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            placeholder={searchName}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {actions}
        <FilterSelect
          label={L("Filter by supplier", "فلترة حسب المورّد")}
          value={supplierFilter}
          options={[
            { value: "", label: L("All suppliers", "كل الموردين") },
            ...suppliers.map((supplier) => ({
              value: supplier.id,
              label: `${supplier.name}${supplier.isActive ? "" : ` (${L("inactive", "موقوف")})`}`,
            })),
          ]}
          onChange={setSupplierFilter}
        />
        <button
          type="button"
          className="sc-btn"
          disabled={unavailable || suggestionsLoading}
          onClick={() => void openSuggestions()}
        >
          {suggestionsLoading ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <History aria-hidden="true" />
          )}
          {L("Suggest from purchase orders", "اقتراحات من أوامر الشراء")}
        </button>
      </div>

      <div className="sc-box sc-table-box">
        {waiting ? (
          <div role="status">
            <span className="sr-only">{t("Loading…")}</span>
            <div className="sc-pu-skeleton animate-pulse" aria-hidden="true">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index}>
                  <span />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          </div>
        ) : !rows.length ? (
          <div role="status" className="sc-empty">
            <Package className="size-8" aria-hidden="true" />
            <p className="sc-strong text-foreground">
              {L(
                "No products match. Try another filter or search.",
                "ما في منتجات مطابقة. جرّب فلتر أو بحث تاني.",
              )}
            </p>
          </div>
        ) : phone ? (
          <ul className="sc-pu-rows">
            {rows.slice(0, visible).map((product) => {
              const linked = linksForTarget(links, product).filter((link) => link.isActive).length;
              return (
                <li key={product.key} data-testid="mapping-row">
                  <button type="button" onClick={() => openProduct(product)}>
                    <span className="grow">
                      <bdi className="sc-strong sc-one-line">
                        {product.productTitle ?? product.title}
                      </bdi>
                      <span className="sc-sub-line">
                        {product.variantTitle ? (
                          <>
                            <bdi>{product.variantTitle}</bdi> ·{" "}
                          </>
                        ) : null}
                        {L("Stock", "المخزون")} {product.stock}
                      </span>
                      {preferredCell(product, linked)}
                    </span>
                    <ChevronRight className="dashboard-directional" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>{L("Product", "المنتج")}</th>
                  <th>{L("Stock", "المخزون")}</th>
                  <th>{L("Preferred supplier", "المورّد المفضّل")}</th>
                  <th>{L("Margin", "الهامش")}</th>
                  <th>{L("Suppliers", "الموردين")}</th>
                  <th>
                    <span className="sr-only">{t("Actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, visible).map((product) => {
                  const linked = linksForTarget(links, product).filter(
                    (link) => link.isActive,
                  ).length;
                  return (
                    <tr
                      key={product.key}
                      data-testid="mapping-row"
                      data-open
                      onClick={() => openProduct(product)}
                    >
                      <td className="sc-pu-mapped">
                        <bdi className="sc-strong sc-one-line">
                          {product.productTitle ?? product.title}
                        </bdi>
                        {/* Options of one product share its name; the option tells the rows apart. */}
                        <span className="sc-sub-line">
                          {product.variantTitle ? (
                            <>
                              <bdi>{product.variantTitle}</bdi> ·{" "}
                            </>
                          ) : null}
                          {product.sku ? (
                            <bdi dir="ltr">{product.sku}</bdi>
                          ) : (
                            L("No SKU", "بلا SKU")
                          )}
                        </span>
                      </td>
                      <td>{product.stock}</td>
                      <td>{preferredCell(product, linked)}</td>
                      <td>{marginText(marginOf(product, preferredLink(links, product)))}</td>
                      <td>{linked}</td>
                      <td className="is-end">
                        <button
                          type="button"
                          className="sc-btn is-small"
                          disabled={saving}
                          aria-label={`${L("Manage", "إدارة")} ${product.title}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            openProduct(product);
                          }}
                        >
                          {L("Manage", "إدارة")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {rows.length ? (
        <div className="sc-foot">
          <span>
            {Math.min(visible, rows.length)} {t("of")} {rows.length}
          </span>
          {rows.length > visible ? (
            <button
              type="button"
              className="sc-btn"
              onClick={() => setVisible((count) => count + PAGE_SIZE)}
            >
              {L(
                `Show more (${rows.length - visible} left)`,
                `اعرض أكتر (باقي ${rows.length - visible})`,
              )}
            </button>
          ) : null}
        </div>
      ) : null}

      {suggestions ? (
        <Dialog
          wide
          title={L("Bought before, not linked yet", "انشرت قبل، ولسّا مش مربوطة")}
          subtitle={L(
            "From approved and received purchase orders, with the last cost paid.",
            "من أوامر الشراء الموافق عليها والمستلمة، مع آخر سعر انفع.",
          )}
          closeLabel={L("Close suggestions", "سكّر الاقتراحات")}
          busy={saving}
          onClose={() => setSuggestions(null)}
          footer={
            <button
              type="button"
              className="sc-btn is-primary"
              disabled={saving || !suggestions.length}
              onClick={() => void acceptSuggestions(suggestions)}
            >
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {L(`Link all (${suggestions.length})`, `اربط الكل (${suggestions.length})`)}
            </button>
          }
        >
          {suggestions.length ? (
            <ul className="sc-pu-links">
              {suggestions.slice(0, 30).map((item) => (
                <li key={`${item.supplierId}:${item.productId}:${item.variantId ?? ""}`}>
                  <span className="grow">
                    <bdi className="sc-strong">
                      {optionFor(item.productId, item.variantId)?.title ?? L("Product", "منتج")}
                    </bdi>
                    <span className="sc-sub-line">
                      <bdi>{supplierName(item.supplierId)}</bdi> ·{" "}
                      <bdi dir="ltr">{formatMoney(item.lastUnitCost, item.currency)}</bdi> ·{" "}
                      {L(`${item.orderCount} POs`, `${item.orderCount} أمر شراء`)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="sc-btn"
                    disabled={saving}
                    onClick={() => void acceptSuggestions([item])}
                  >
                    {L("Link", "اربط")}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="sc-muted">
              {L(
                "Every product bought on a purchase order is already linked.",
                "كل منتج انشرى بأمر شراء صار مربوط.",
              )}
            </p>
          )}
        </Dialog>
      ) : null}

      {selected ? (
        <Dialog
          wide
          title={selected.title}
          subtitle={
            <>
              {selected.sku ? <bdi dir="ltr">{selected.sku}</bdi> : L("No SKU", "بلا SKU")} ·{" "}
              {L("Price", "السعر")} <bdi dir="ltr">{formatMoney(selected.price)}</bdi> ·{" "}
              {L("Avg cost", "متوسط الكلفة")}{" "}
              <bdi dir="ltr">{formatMoney(selected.averageCost)}</bdi> · {L("Stock", "المخزون")}{" "}
              {selected.stock}
            </>
          }
          busy={saving}
          typed={draftChanged}
          onClose={closeProduct}
          footer={
            draft ? (
              <>
                <button type="button" className="sc-btn" disabled={saving} onClick={closeDraft}>
                  {L("Cancel", "إلغاء")}
                </button>
                <button
                  type="submit"
                  form={formId}
                  className="sc-btn is-primary"
                  disabled={saving || !draft.supplierId}
                >
                  {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                  {L("Save link", "احفظ الربط")}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="sc-btn is-primary"
                disabled={saving || unavailable || !activeSuppliers.length}
                onClick={() => startNewLink(selected)}
              >
                <Plus aria-hidden="true" />
                {L("Add supplier", "زيد مورّد")}
              </button>
            )
          }
        >
          {draft ? (
            <form
              id={formId}
              onSubmit={(event) => {
                event.preventDefault();
                void saveDraft();
              }}
            >
              <fieldset disabled={saving} className="sc-pu-fields">
                <PurchaseSelect
                  label={L("Supplier", "المورّد")}
                  required
                  disabled={Boolean(draft.id)}
                  value={draft.supplierId}
                  onChange={(event) => setDraft({ ...draft, supplierId: event.target.value })}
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
                              link.supplierId === supplier.id && link.variantId === draft.variantId,
                          )
                        }
                      >
                        {supplier.name}
                      </option>
                    ))}
                </PurchaseSelect>
                <PurchaseInput
                  label={L("Supplier code (their SKU)", "كود المنتج عند المورّد")}
                  value={draft.supplierSku}
                  maxLength={120}
                  dir="ltr"
                  autoComplete="off"
                  onChange={(event) => setDraft({ ...draft, supplierSku: event.target.value })}
                />
                <PurchaseInput
                  label={L("Unit cost", "سعر الكلفة")}
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  value={draft.unitCost}
                  onChange={(event) => setDraft({ ...draft, unitCost: event.target.value })}
                />
                <PurchaseSelect
                  label={L("Currency", "العملة")}
                  value={draft.currency}
                  onChange={(event) => setDraft({ ...draft, currency: event.target.value })}
                >
                  <option value="USD">USD</option>
                  <option value="LBP">LBP</option>
                  <option value="EUR">EUR</option>
                </PurchaseSelect>
                <PurchaseInput
                  label={L("Minimum order", "أقل كمية طلب")}
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={draft.minOrderQuantity}
                  onChange={(event) => setDraft({ ...draft, minOrderQuantity: event.target.value })}
                />
                <PurchaseInput
                  label={L("Lead time (days)", "مدة التوصيل (أيام)")}
                  type="number"
                  min={0}
                  max={365}
                  step={1}
                  inputMode="numeric"
                  value={draft.leadTimeDays}
                  onChange={(event) => setDraft({ ...draft, leadTimeDays: event.target.value })}
                />
                <PurchaseInput
                  className="is-wide"
                  label={L("Name at supplier", "الاسم عند المورّد")}
                  value={draft.supplierProductName}
                  maxLength={240}
                  dir="auto"
                  onChange={(event) =>
                    setDraft({ ...draft, supplierProductName: event.target.value })
                  }
                />
                <PurchaseInput
                  className="is-wide"
                  label={L("Notes", "ملاحظات")}
                  value={draft.notes}
                  maxLength={1000}
                  dir="auto"
                  onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                />
                <label className="sc-pu-tick">
                  <input
                    type="checkbox"
                    className="sc-check"
                    checked={draft.isPreferred && draft.isActive}
                    disabled={!draft.isActive}
                    onChange={(event) => setDraft({ ...draft, isPreferred: event.target.checked })}
                  />
                  {L("Preferred supplier", "المورّد المفضّل")}
                </label>
                <label className="sc-pu-tick">
                  <input
                    type="checkbox"
                    className="sc-check"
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
            </form>
          ) : selectedLinks.length ? (
            <ul
              className="sc-pu-links"
              aria-label={L("Suppliers for this product", "موردين هالمنتج")}
            >
              {selectedLinks.map((link) => (
                <li key={link.id} data-paused={!link.isActive || undefined}>
                  <span className="grow">
                    <span className="sc-pu-preferred">
                      {link.isPreferred ? <Star aria-label={L("Preferred", "مفضّل")} /> : null}
                      <bdi className="sc-strong">{supplierName(link.supplierId)}</bdi>
                      {link.isActive ? null : <Pill tone="neutral">{L("Paused", "موقوف")}</Pill>}
                    </span>
                    <span className="sc-sub-line">
                      {[
                        link.supplierSku ? `${L("Code", "الكود")} ${link.supplierSku}` : "",
                        `${L("Min order", "أقل طلب")} ${link.minOrderQuantity}`,
                        link.leadTimeDays === null
                          ? ""
                          : L(`${link.leadTimeDays} days`, `${link.leadTimeDays} يوم`),
                        !link.variantId && selected.variantId
                          ? L("Linked for all variants", "مربوط لكل النسخ")
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="sc-pu-link-cost">
                    <bdi dir="ltr" className="sc-strong">
                      {formatMoney(link.unitCost, link.currency)}
                    </bdi>
                    <span className="sc-sub-line">
                      {L("Margin", "الهامش")} {marginText(marginOf(selected, link))}
                    </span>
                  </span>
                  <MoreMenu
                    label={`${L("Actions for", "إجراءات")} ${supplierName(link.supplierId)}`}
                    disabled={saving || unavailable}
                    items={[
                      !link.isPreferred &&
                        link.isActive && {
                          key: "preferred",
                          label: L("Make preferred", "خلّيه المفضّل"),
                          icon: Star,
                          onSelect: () => void makePreferred(link),
                        },
                      {
                        key: "edit",
                        label: L("Edit link", "عدّل الربط"),
                        icon: Pencil,
                        onSelect: () => openDraft(linkToDraft(link)),
                      },
                      {
                        key: "remove",
                        label: L("Remove link", "شيل الربط"),
                        icon: Trash2,
                        danger: true,
                        onSelect: () => removeLink(link),
                      },
                    ]}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="sc-muted">
              {L("No supplier is linked to this product yet.", "ما في مورّد مربوط بهالمنتج لسّا.")}
            </p>
          )}
        </Dialog>
      ) : null}
    </div>
  );
}
