import "@/dashboard/styles/inventory.css";
import { paginationItems } from "@/dashboard/components/inventory/inventoryPagination";
import { dashboardLocale } from "@/dashboard/lib/format";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useSearch } from "wouter";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  Filter,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useDashboardRealtimeRefresh } from "@/dashboard/hooks/useDashboardRealtimeRefresh";
import InventoryMovementHistoryDrawer from "@/dashboard/components/inventory/InventoryMovementHistoryDrawer";
import StockLevelDialog from "@/dashboard/components/inventory/StockLevelDialog";
import { loadStockLevels, type StockLevel } from "@/dashboard/data/receivingTerms";
import InventoryGroupedList from "@/dashboard/components/inventory/InventoryGroupedList";
import {
  adjustInventoryDelta,
  loadInventoryCategoryOptions,
  loadInventoryLatestMovements,
  loadInventoryPage,
  loadInventorySummary,
  setInventoryStock,
  type InventoryCategoryOptions,
  type InventoryRow,
  type InventorySummary,
} from "@/dashboard/data/inventory";

export default function InventoryManagerPage() {
  const { t, lang } = useLanguage();
  const urlSearch = useSearch();
  const attention = new URLSearchParams(urlSearch).get("attention");
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [serverQuery, setServerQuery] = useState(query.trim());
  const [category, setCategory] = useDashboardQueryState<string>("category", "all");
  const [threshold, setThreshold] = useDashboardQueryState<number>(
    "threshold",
    attention === "out" ? 0 : 10,
  );
  const [onlyLow, setOnlyLow] = useDashboardQueryState<boolean>(
    "onlyLow",
    attention === "low" || attention === "out",
  );
  const [categories, setCategories] = useState<InventoryCategoryOptions>({
    items: [],
    hasUncategorized: false,
  });
  const [summary, setSummary] = useState<InventorySummary>({
    totalUnits: 0,
    variantCount: 0,
    lowCount: 0,
    outCount: 0,
  });
  const [totalCount, setTotalCount] = useState(0);
  const [productCountOnPage, setProductCountOnPage] = useState(0);
  const [paginationMode, setPaginationMode] = useState<"products" | "variants">("products");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [movementLoading, setMovementLoading] = useState(false);
  const loadRequestRef = useRef(0);
  const summaryCacheRef = useRef(new Map<number, InventorySummary>());
  const movementRequestRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const [movementVersion, setMovementVersion] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  // React state disables controls on the next render; this lock also blocks same-tick repeats.
  const savingRef = useRef(false);
  const [draftStocks, setDraftStocks] = useState<Record<string, string>>({});
  const draftSnapshots = useRef(new Map<string, InventoryRow>());
  useEffect(() => {
    for (const [id] of Object.entries(draftStocks)) {
      if (!draftSnapshots.current.has(id)) {
        const row = rows.find((item) => item.variantId === id);
        if (row) draftSnapshots.current.set(id, row);
      }
    }
    for (const id of draftSnapshots.current.keys())
      if (!(id in draftStocks)) draftSnapshots.current.delete(id);
  }, [draftStocks, rows]);
  const pendingDraftCount = Object.entries(draftStocks).filter(
    ([id, value]) =>
      value !==
      String(
        draftSnapshots.current.get(id)?.stock ?? rows.find((row) => row.variantId === id)?.stock,
      ),
  ).length;
  const inventoryDirty = pendingDraftCount > 0;
  useDashboardUnsavedChanges(inventoryDirty);
  const [historyRow, setHistoryRow] = useState<InventoryRow | null>(null);
  const [levels, setLevels] = useState<ReadonlyMap<string, StockLevel> | null>(null);
  const [levelRow, setLevelRow] = useState<InventoryRow | null>(null);
  useEffect(() => {
    let active = true;
    // Optional: the list stays usable when the levels cannot be read.
    loadStockLevels()
      .then((next) => active && setLevels(next))
      .catch((cause) => console.warn("[dashboard-inventory] stock levels failed", cause));
    return () => {
      active = false;
    };
  }, []);
  const [page, setPage] = useDashboardQueryState<number>("page", 1);
  const [pageSize, setPageSize] = useDashboardQueryState<number>("pageSize", 20, [20, 50, 100]);

  const load = useCallback(
    async (manual = false) => {
      const requestId = ++loadRequestRef.current;
      if (manual) setRefreshing(true);
      else if (!hasLoadedRef.current) setLoading(true);

      try {
        // Search, category and pagination do not change this threshold summary.
        const cachedSummary = manual ? undefined : summaryCacheRef.current.get(threshold);
        const [pageResult, summaryResult] = await Promise.all([
          loadInventoryPage({
            search: serverQuery,
            category,
            threshold,
            onlyLow,
            page,
            pageSize,
          }),
          cachedSummary ? Promise.resolve(cachedSummary) : loadInventorySummary(threshold),
        ]);

        if (requestId !== loadRequestRef.current) return;

        setRows(pageResult.items);
        setTotalCount(pageResult.totalCount);
        setProductCountOnPage(pageResult.productCountOnPage);
        setPaginationMode(pageResult.paginationMode);
        summaryCacheRef.current.set(threshold, summaryResult);
        setSummary(summaryResult);
        setError("");
        setMovementVersion((current) => current + 1);
        hasLoadedRef.current = true;

        if (manual) toast.success("Inventory refreshed.");
      } catch (cause) {
        if (requestId !== loadRequestRef.current) return;
        const message = cause instanceof Error ? cause.message : "Unable to load inventory.";
        setError(message);
        setMovementLoading(false);
        if (manual) toast.error(message);
      } finally {
        if (requestId === loadRequestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [serverQuery, category, threshold, onlyLow, page, pageSize],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useDashboardRealtimeRefresh(["store_product_variants"], () => {
    summaryCacheRef.current.clear();
    void load(false);
  });

  useEffect(() => {
    let active = true;
    void loadInventoryCategoryOptions()
      .then((next) => {
        if (active) setCategories(next);
      })
      .catch((cause) => {
        console.warn(
          "[dashboard-inventory] category options failed",
          cause instanceof Error ? cause.message : cause,
        );
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setServerQuery(query.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = totalCount ? (safePage - 1) * pageSize : 0;
  const pageEnd = Math.min(
    pageStart + (paginationMode === "products" ? productCountOnPage : rows.length),
    totalCount,
  );
  const pageRows = rows;
  const pageVariantKey = pageRows.map((row) => row.variantId).join(",");

  useEffect(() => {
    if (hasLoadedRef.current && !loading && page !== safePage) setPage(safePage);
  }, [loading, page, safePage, setPage]);

  useEffect(() => {
    const variantIds = pageVariantKey ? pageVariantKey.split(",") : [];
    const requestId = ++movementRequestRef.current;

    if (!variantIds.length) {
      setMovementLoading(false);
      return;
    }

    setMovementLoading(true);
    void loadInventoryLatestMovements(variantIds)
      .then((movements) => {
        if (requestId !== movementRequestRef.current) return;
        const latestByVariant = new Map(
          movements.map((movement) => [movement.variantId, movement]),
        );
        setRows((current) =>
          current.map((row) => {
            const movement = latestByVariant.get(row.variantId);
            return movement
              ? {
                  ...row,
                  lastMovementAt: movement.createdAt,
                  lastMovementDelta: movement.quantityDelta,
                }
              : row;
          }),
        );
      })
      .catch((cause) => {
        console.warn(
          "[dashboard-inventory] paged movement hydration failed",
          cause instanceof Error ? cause.message : cause,
        );
      })
      .finally(() => {
        if (requestId === movementRequestRef.current) setMovementLoading(false);
      });
  }, [pageVariantKey, movementVersion]);

  const activeFilterCount =
    Number(Boolean(query.trim())) +
    Number(category !== "all") +
    Number(onlyLow) +
    Number(threshold !== 10);
  const totalUnits = summary.totalUnits;
  const low = summary.lowCount;
  const out = summary.outCount;

  const replaceRowStock = (variantId: string, stock: number, delta: number) => {
    summaryCacheRef.current.clear();
    setRows((current) =>
      current.map((row) =>
        row.variantId === variantId
          ? {
              ...row,
              stock,
              lastMovementAt: delta === 0 ? row.lastMovementAt : new Date().toISOString(),
              lastMovementDelta: delta === 0 ? row.lastMovementDelta : delta,
            }
          : row,
      ),
    );
    setDraftStocks((current) => {
      const next = { ...current };
      delete next[variantId];
      return next;
    });
  };

  const changeBy = async (row: InventoryRow, delta: number) => {
    if (!row.trackInventory || savingRef.current) return;
    if (row.stock + delta < 0) return;
    savingRef.current = true;
    setSavingId(row.variantId);
    try {
      const newStock = await adjustInventoryDelta(
        row,
        delta,
        `Inventory dashboard ${delta > 0 ? "increase" : "decrease"}`,
      );
      replaceRowStock(row.variantId, newStock, delta);
      toast.success(`${row.productName} stock updated to ${newStock}.`);
      void load(false);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Inventory adjustment failed.");
    } finally {
      savingRef.current = false;
      setSavingId(null);
    }
  };

  const commitAbsolute = async (row: InventoryRow) => {
    if (!row.trackInventory || savingRef.current) return;
    const raw = draftStocks[row.variantId];
    if (raw == null) return;

    const nextStock = Number(raw);
    // An empty number input coerces to zero; never turn clearing the field into a stock write.
    if (!raw.trim() || !Number.isSafeInteger(nextStock) || nextStock < 0) {
      toast.error(
        lang === "ar"
          ? "أدخل كمية صحيحة تساوي صفرًا أو أكثر. لم يُحفظ التعديل."
          : "Enter a non-negative whole quantity. Your edit has not been saved.",
      );
      return;
    }

    if (nextStock === row.stock) {
      setDraftStocks((current) => {
        const next = { ...current };
        delete next[row.variantId];
        return next;
      });
      return;
    }

    savingRef.current = true;
    setSavingId(row.variantId);
    try {
      const snapshot = draftSnapshots.current.get(row.variantId) ?? row;
      const newStock = await setInventoryStock(
        snapshot,
        nextStock,
        "Inventory dashboard manual stock set",
      );
      replaceRowStock(row.variantId, newStock, newStock - row.stock);
      toast.success(`${row.productName} stock updated to ${newStock}.`);
      void load(false);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Inventory update failed.");
    } finally {
      savingRef.current = false;
      setSavingId(null);
    }
  };

  const ar = lang === "ar";
  const numberLocale = dashboardLocale(lang);
  const formatCount = (value: number) => value.toLocaleString(numberLocale);
  const stockView: "all" | "low" | "out" = !onlyLow ? "all" : threshold > 0 ? "low" : "out";
  const stockViews = [
    {
      value: "all",
      label: "All stock",
      count: summary.variantCount,
      low: false,
      limit: 10,
      tone: "",
    },
    {
      value: "low",
      label: "Low stock",
      count: low,
      low: true,
      limit: 10,
      tone: "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200",
    },
    {
      value: "out",
      label: "Out of stock",
      count: out,
      low: true,
      limit: 0,
      tone: "bg-rose-50 text-rose-800 dark:bg-rose-950/30 dark:text-rose-200",
    },
  ] as const;

  const header = (
    <PageHeader
      eyebrow="Commerce / Operations"
      title="Inventory control"
      description={
        ar
          ? "مخزون كل نسخة من المنتجات. كل تغيير يُسجَّل كحركة مخزون."
          : "Stock for every variant. Each change is recorded as a movement."
      }
    >
      <button
        onClick={() => void load(true)}
        disabled={refreshing || loading}
        className="dashboard-button"
      >
        <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
        {t("Refresh inventory")}
      </button>
    </PageHeader>
  );

  if (loading) {
    return (
      <div className="sc-list-page sc-inv-page">
        {header}
        <div
          role="status"
          aria-label={ar ? "جارٍ تحميل المخزون" : "Loading inventory"}
          className="sc-list-panel sc-inv-skeleton"
        >
          <div className="sc-inv-skeleton-tabs">
            {[0, 1, 2].map((item) => (
              <span key={item} />
            ))}
          </div>
          <div className="sc-inv-skeleton-toolbar">
            <span />
          </div>
          {[0, 1, 2, 3, 4].map((item) => (
            <div key={item} className="sc-inv-skeleton-row">
              <span className="sc-inv-skeleton-thumb" />
              <span className="sc-inv-skeleton-lines">
                <span />
                <span />
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && !rows.length) {
    return (
      <div className="sc-list-page sc-inv-page">
        {header}
        <DashboardLoadError message={error} busy={refreshing} onRetry={() => void load(true)} />
      </div>
    );
  }

  return (
    <div className="sc-list-page sc-inv-page">
      {error && (
        <DashboardLoadError message={error} busy={refreshing} onRetry={() => void load(true)} />
      )}
      {header}

      <div className="sc-list-panel sc-inv-panel" aria-busy={refreshing}>
        <nav
          className="sc-list-tabs dashboard-inventory-stock-tabs"
          aria-label={t("Inventory stock views")}
        >
          <div className="sc-list-tabs-track">
            {stockViews.map((view) => {
              const selected = stockView === view.value;
              return (
                <button
                  key={view.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setOnlyLow(view.low);
                    setThreshold(view.limit);
                    setPage(1);
                  }}
                  className={`sc-list-tab${selected ? " is-active" : ""}`}
                >
                  <span>{t(view.label)}</span>
                  <span
                    className={`sc-list-tab-count${view.tone && view.count > 0 ? ` sc-inv-tone ${view.tone}` : ""}`}
                  >
                    {formatCount(view.count)}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="sc-list-toolbar sc-inv-toolbar">
          <div className="sc-inv-search-row">
            <label className="sc-list-search">
              <Search aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder={t("Search product, variant, SKU, barcode, or brand")}
                aria-label={t("Search product, variant, SKU, barcode, or brand")}
                className="sc-list-control sc-inv-search-input"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t("Clear inventory search")}
                  title={t("Clear inventory search")}
                  onClick={() => {
                    setQuery("");
                    setPage(1);
                  }}
                  className="sc-inv-search-clear"
                >
                  <X className="size-4" />
                </button>
              )}
            </label>
            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
              className={`sc-inv-filter-toggle lg:hidden${activeFilterCount > 0 ? " has-filters" : ""}`}
              aria-label={t("Advanced inventory filters")}
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              {activeFilterCount > 0 && (
                <span className="sc-inv-filter-count">{activeFilterCount}</span>
              )}
            </button>
          </div>
          <div className={`sc-list-filters sc-inv-filters${filtersOpen ? " is-open" : ""}`}>
            <label className="sc-list-select is-plain sc-inv-category">
              <span className="sr-only">{t("All categories")}</span>
              <select
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value);
                  setPage(1);
                }}
                aria-label={t("All categories")}
                className="sc-list-control"
              >
                <option value="all">{t("All categories")}</option>
                {categories.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
                {categories.hasUncategorized && (
                  <option value="uncategorized">{t("Uncategorized")}</option>
                )}
              </select>
            </label>
            <label
              className="sc-inv-threshold"
              title={
                ar
                  ? "الكمية التي يُعتبر عندها المتغير منخفض المخزون"
                  : "A variant counts as low stock at or below this quantity"
              }
            >
              <span>{t("Low ≤")}</span>
              <input
                value={threshold}
                onChange={(event) => {
                  setThreshold(Math.max(0, Number(event.target.value) || 0));
                  setPage(1);
                }}
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={t("Low stock threshold")}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setOnlyLow((current) => !current);
                setPage(1);
              }}
              aria-pressed={onlyLow}
              className={`sc-inv-toggle${onlyLow ? " is-active" : ""}`}
            >
              <Filter className="size-3.5" aria-hidden="true" />
              {t("Low stock only")}
            </button>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCategory("all");
                setOnlyLow(false);
                setThreshold(10);
                setPage(1);
              }}
              className="sc-list-text-button"
            >
              {t("Reset filters")}
            </button>
          </div>
          <DashboardListViews
            scope="inventory"
            keys={["category", "onlyLow", "threshold", "pageSize", "attention"]}
            presets={[
              { name: "Low stock", query: "onlyLow=1&threshold=10" },
              { name: "Out of stock", query: "onlyLow=1&threshold=0&attention=out" },
            ]}
          />
        </div>

        <div className="sc-list-statusbar sc-inv-statusbar">
          <p className="sc-inv-status-text">
            <span>
              <span className="sc-inv-strong">{formatCount(totalUnits)}</span>{" "}
              {ar ? "وحدة في المخزون" : "units on hand"}
            </span>
            <span className="sc-inv-status-sep" aria-hidden="true" />
            <span>
              {paginationMode === "products"
                ? ar
                  ? "كل نسخ المنتج معروضة داخل مجموعته."
                  : "All variants are included in each product group."
                : t("Products are grouped by ID. Counts apply to variants on this page.")}
            </span>
          </p>
          {inventoryDirty ? (
            <div className="sc-inv-unsaved" role="status">
              <span>
                <span className="sc-inv-strong">{pendingDraftCount}</span>{" "}
                {ar ? "تعديلات لم تُحفظ" : "unsaved quantity edits"}
              </span>
              <button
                type="button"
                disabled={Boolean(savingId)}
                onClick={() => {
                  if (savingRef.current) return;
                  draftSnapshots.current.clear();
                  setDraftStocks({});
                }}
                className="sc-list-bulk-button"
              >
                {ar ? "إلغاء التعديلات" : "Discard edits"}
              </button>
            </div>
          ) : (
            <p className="sc-inv-hint">
              {ar
                ? "لحفظ الكمية، اضغط Enter أو اخرج من حقل الكمية. الحقل الفارغ لا يغيّر المخزون."
                : "Press Enter or leave the quantity field to save. An empty field never changes stock."}
            </p>
          )}
        </div>

        <h2 className="sr-only">{t("Inventory products")}</h2>
        <InventoryGroupedList
          rows={pageRows}
          completeGroups={paginationMode === "products"}
          threshold={threshold}
          savingId={savingId}
          draftStocks={draftStocks}
          movementLoading={movementLoading}
          onDraftChange={(id, value) => setDraftStocks((current) => ({ ...current, [id]: value }))}
          onCommit={(row) => void commitAbsolute(row)}
          onChangeBy={(row, delta) => void changeBy(row, delta)}
          onHistory={(row) => setHistoryRow(row)}
          levels={levels}
          onLevel={setLevelRow}
        />
        {!totalCount && (
          <div className="sc-inv-empty">
            <Boxes className="size-6" aria-hidden="true" />
            <p className="sc-inv-empty-title">{t("No inventory variants match these filters.")}</p>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("all");
                  setOnlyLow(false);
                  setThreshold(10);
                  setPage(1);
                }}
                className="dashboard-button"
              >
                {t("Reset filters")}
              </button>
            ) : (
              <p className="sc-inv-empty-text">
                {ar
                  ? "أضف منتجًا مع تتبّع المخزون ليظهر هنا."
                  : "Add a product with inventory tracking to manage its stock here."}
              </p>
            )}
          </div>
        )}

        {totalCount > 0 && (
          <div className="sc-inv-footer">
            <div className="sc-inv-footer-meta">
              <span className="sc-inv-range">
                {t("Showing")}{" "}
                <span className="sc-inv-strong">
                  {formatCount(pageStart + 1)}–{formatCount(pageEnd)}
                </span>{" "}
                {t("of")} <span className="sc-inv-strong">{formatCount(totalCount)}</span>{" "}
                {t(paginationMode === "products" ? "products" : "variants")}
              </span>
              <label className="sc-inv-page-size">
                {t("Per page")}
                <select
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                  aria-label={t("Inventory rows per page")}
                >
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>

            <nav className="sc-inv-pager" aria-label={t("Inventory pagination")}>
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={safePage <= 1}
                className="sc-inv-page-button"
                aria-label={t("Previous inventory page")}
              >
                <ChevronLeft className="size-4 rtl:rotate-180" />
              </button>

              {paginationItems(safePage, totalPages).map((item) =>
                typeof item === "number" ? (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPage(item)}
                    aria-current={item === safePage ? "page" : undefined}
                    className={`sc-inv-page-button${item === safePage ? " is-current" : ""}`}
                  >
                    {formatCount(item)}
                  </button>
                ) : (
                  <span key={item} className="sc-inv-page-gap" aria-hidden="true">
                    …
                  </span>
                ),
              )}

              <button
                type="button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={safePage >= totalPages}
                className="sc-inv-page-button"
                aria-label={t("Next inventory page")}
              >
                <ChevronRight className="size-4 rtl:rotate-180" />
              </button>
            </nav>
          </div>
        )}
      </div>

      {levelRow && (
        <StockLevelDialog
          row={levelRow}
          level={levels?.get(levelRow.variantId)}
          onClose={() => setLevelRow(null)}
          onSaved={(saved) => {
            setLevels((current) => {
              const next = new Map(current ?? []);
              if (saved.min === null && saved.max === null) next.delete(saved.variantId);
              else next.set(saved.variantId, saved);
              return next;
            });
            setLevelRow(null);
          }}
        />
      )}
      <InventoryMovementHistoryDrawer
        row={historyRow}
        open={Boolean(historyRow)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setHistoryRow(null);
        }}
      />
    </div>
  );
}
