import "@/dashboard/styles/inventory.css";
import { paginationItems } from "@/dashboard/components/inventory/inventoryPagination";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import { dashboardLocale, formatMoney } from "@/dashboard/lib/format";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import FilterPanel from "@/dashboard/components/page/FilterPanel";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useSearch } from "wouter";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import {
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Truck,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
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
  loadInventoryWorkspace,
  setInventoryStock,
  type InventoryCategoryOptions,
  type InventoryRow,
  type InventorySummary,
} from "@/dashboard/data/inventory";
import {
  loadIncomingInventoryPage,
  loadIncomingStock,
  loadItemSuppliers,
  loadOrderHolds,
  loadStockCosts,
  stockValue,
  type StockCosts,
  type StockFlow,
  type SupplierChoice,
} from "@/dashboard/data/inventoryFlow";
import {
  matchesInventorySearch,
  shownOptions,
  shownVariantName,
  stockState,
  stockStateLabel,
} from "@/dashboard/lib/inventoryRows";

const InventoryScanDialog = lazy(
  () => import("@/dashboard/components/inventory/InventoryScanDialog"),
);
const LowStockOrderDialog = lazy(
  () => import("@/dashboard/components/inventory/LowStockOrderDialog"),
);

const DEFAULT_LIMIT = 10;
/** Ready limits beside the field, which takes any number. */
const LIMIT_CHOICES = [2, 3, 5, 10, 20];
/** Orders and purchases are read again at most this often after stock changes elsewhere. */
const FLOW_REFRESH_MS = 5000;

type StockView = "all" | "low" | "out" | "incoming";

export default function InventoryManagerPage() {
  const { t, lang } = useLanguage();
  const { role } = useDashboardIdentity();
  const narrow = useMediaQuery("(max-width: 1023px)");
  const urlSearch = useSearch();
  const attention = new URLSearchParams(urlSearch).get("attention");
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [serverQuery, setServerQuery] = useState(query.trim());
  const [category, setCategory] = useDashboardQueryState<string>("category", "all");
  // The limit in the address; 0 is the "out of stock" view.
  const [stockLimit, setStockLimit] = useDashboardQueryState<number>(
    "threshold",
    attention === "out" ? 0 : DEFAULT_LIMIT,
  );
  // A limit typed by the user survives a look at "out of stock".
  const [lastLimit, setLastLimit] = useState(DEFAULT_LIMIT);
  useEffect(() => {
    if (stockLimit > 0) setLastLimit(stockLimit);
  }, [stockLimit]);
  const threshold = stockLimit > 0 ? stockLimit : lastLimit;
  const [onlyLow, setOnlyLow] = useDashboardQueryState<boolean>(
    "onlyLow",
    attention === "low" || attention === "out",
  );
  const [incomingOnly, setIncomingOnly] = useDashboardQueryState<boolean>("incoming", false);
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
  /** Which list the rows on screen belong to. */
  const loadedListRef = useRef("");
  const [movementVersion, setMovementVersion] = useState(0);
  const [incoming, setIncoming] = useState<StockFlow | null>(null);
  const [holds, setHolds] = useState<StockFlow | null>(null);
  const [costs, setCosts] = useState<StockCosts | null>(null);
  const [suppliers, setSuppliers] = useState<ReadonlyMap<string, SupplierChoice>>(new Map());
  const flowTimer = useRef<number | undefined>(undefined);
  const [scanning, setScanning] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [exporting, setExporting] = useState(false);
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
      const list = JSON.stringify([serverQuery, category, stockLimit, onlyLow, incomingOnly, page]);
      if (manual) setRefreshing(true);
      else if (!hasLoadedRef.current) setLoading(true);

      try {
        // Search, category and pagination do not change this threshold summary.
        const cachedSummary = manual ? undefined : summaryCacheRef.current.get(threshold);
        const [pageResult, summaryResult] = await Promise.all([
          incomingOnly
            ? loadIncomingStock().then((flow) => {
                if (requestId === loadRequestRef.current) setIncoming(flow);
                return loadIncomingInventoryPage(flow, {
                  search: serverQuery,
                  category,
                  page,
                  pageSize,
                });
              })
            : loadInventoryPage({
                search: serverQuery,
                category,
                threshold: onlyLow ? stockLimit : threshold,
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
        loadedListRef.current = list;

        if (manual) toast.success("Inventory refreshed.");
      } catch (cause) {
        if (requestId !== loadRequestRef.current) return;
        const message = cause instanceof Error ? cause.message : "Unable to load inventory.";
        setError(message);
        setMovementLoading(false);
        // Rows of another tab or filter must not stand under this one.
        if (loadedListRef.current !== list) {
          loadedListRef.current = "";
          setRows([]);
          setTotalCount(0);
        }
        if (manual) toast.error(message);
      } finally {
        if (requestId === loadRequestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [serverQuery, category, threshold, stockLimit, onlyLow, incomingOnly, page, pageSize],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  /** Purchases, open orders and costs: each fills its own column, and none blocks the list. */
  const loadFlow = useCallback(() => {
    const warn = (what: string) => (cause: unknown) =>
      console.warn(`[dashboard-inventory] ${what} failed`, cause);
    void loadIncomingStock().then(setIncoming, warn("incoming stock"));
    void loadOrderHolds().then(setHolds, warn("order holds"));
    if (role === "admin") void loadStockCosts().then(setCosts, warn("stock costs"));
  }, [role]);
  useEffect(() => {
    loadFlow();
    return () => window.clearTimeout(flowTimer.current);
  }, [loadFlow]);

  useDashboardRealtimeRefresh(["store_product_variants"], () => {
    summaryCacheRef.current.clear();
    void load(false);
    window.clearTimeout(flowTimer.current);
    flowTimer.current = window.setTimeout(loadFlow, FLOW_REFRESH_MS);
  });

  // The value follows the quantities on screen without reading every variant again.
  useEffect(() => {
    setCosts((current) => {
      if (!current) return current;
      const changed = rows.filter((row) => {
        const known = current.get(row.variantId);
        return known && known.stock !== row.stock;
      });
      if (!changed.length) return current;
      const next = new Map(current);
      for (const row of changed)
        next.set(row.variantId, { stock: row.stock, cost: current.get(row.variantId)?.cost ?? 0 });
      return next;
    });
  }, [rows]);

  // Who to order the low rows from; the link still works without an answer.
  const lowProductKey = [
    ...new Set(
      rows
        .filter(
          (row) =>
            row.trackInventory &&
            row.stock <= Math.max(threshold, levels?.get(row.variantId)?.min ?? 0),
        )
        .map((row) => row.productId),
    ),
  ].join(",");
  useEffect(() => {
    if (!lowProductKey) return;
    let active = true;
    loadItemSuppliers(lowProductKey.split(","))
      .then((next) => active && setSuppliers((current) => new Map([...current, ...next])))
      .catch((cause) => console.warn("[dashboard-inventory] suppliers failed", cause));
    return () => {
      active = false;
    };
  }, [lowProductKey]);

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
    // A failed load knows no page count: the wanted page stays for the retry.
    if (hasLoadedRef.current && !loading && !error && page !== safePage) setPage(safePage);
  }, [error, loading, page, safePage, setPage]);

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

  const stockView: StockView = incomingOnly
    ? "incoming"
    : !onlyLow
      ? "all"
      : stockLimit > 0
        ? "low"
        : "out";
  const activeFilterCount =
    Number(Boolean(query.trim())) +
    Number(category !== "all") +
    Number(stockView !== "all") +
    Number(threshold !== DEFAULT_LIMIT);
  // The tabs already show their own state; the filter button counts what it hides.
  const hiddenFilterCount = Number(category !== "all") + Number(threshold !== DEFAULT_LIMIT);
  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setOnlyLow(false);
    setIncomingOnly(false);
    setLastLimit(DEFAULT_LIMIT);
    setStockLimit(DEFAULT_LIMIT);
    setPage(1);
  };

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
  // The low list also holds what ran out, so its number counts both.
  const lowOrOut = summary.lowCount + summary.outCount;
  const value = useMemo(() => (costs ? stockValue(costs) : null), [costs]);
  const categoryNames = useMemo(
    () => new Map(categories.items.map((item) => [item.id, (ar && item.nameAr) || item.name])),
    [ar, categories.items],
  );
  const categoryName = (row: InventoryRow) =>
    (row.categoryId && categoryNames.get(row.categoryId)) || row.category;

  const showView = (view: StockView) => {
    setIncomingOnly(view === "incoming");
    setOnlyLow(view === "low" || view === "out");
    setStockLimit(view === "out" ? 0 : threshold);
    setPage(1);
  };
  const changeCategory = (next: string) => {
    setCategory(next);
    setPage(1);
  };
  const changeLimit = (next: number) => {
    setLastLimit(next);
    setStockLimit(next);
    setPage(1);
  };

  /** A scanned code is looked up in the whole inventory, whatever the filters were. */
  const findCode = (code: string) => {
    setScanning(false);
    setCategory("all");
    showView("all");
    setQuery(code);
  };

  const exportRows = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const every = await loadInventoryWorkspace();
      const wanted = every.filter((row) => {
        if (
          category === "uncategorized"
            ? row.categoryId
            : category !== "all" && row.categoryId !== category
        )
          return false;
        if (!matchesInventorySearch(row, query)) return false;
        const state = stockState(row, threshold);
        if (stockView === "low") return state === "low" || state === "out";
        if (stockView === "out") return state === "out";
        if (stockView === "incoming")
          return Boolean(
            incoming?.byVariant.has(row.variantId) || incoming?.byProduct.has(row.productId),
          );
        return true;
      });
      if (!wanted.length) {
        toast.info(ar ? "ما في شي للتصدير بهالفلاتر." : "Nothing to export with these filters.");
        return;
      }
      const head = ar
        ? [
            "المنتج",
            "النسخة",
            "SKU",
            "الباركود",
            "العلامة",
            "التصنيف",
            "الكمية",
            "الحالة",
            "الأدنى",
            "الأعلى",
            "جايين",
            "محجوز بطلبات",
          ]
        : [
            "Product",
            "Variant",
            "SKU",
            "Barcode",
            "Brand",
            "Category",
            "Quantity",
            "Status",
            "Minimum",
            "Maximum",
            "Incoming",
            "In orders",
          ];
      downloadCsv(`space-call-inventory-${new Date().toISOString().slice(0, 10)}.csv`, [
        head,
        ...wanted.map((row) => [
          row.productName,
          [shownVariantName(row), shownOptions(row)].filter(Boolean).join(" · "),
          row.sku,
          row.barcode,
          row.brand,
          categoryName(row),
          row.trackInventory ? row.stock : "",
          stockStateLabel(stockState(row, threshold), ar),
          levels?.get(row.variantId)?.min ?? "",
          levels?.get(row.variantId)?.max ?? "",
          incoming ? (incoming.byVariant.get(row.variantId) ?? 0) : "",
          holds ? (holds.byVariant.get(row.variantId) ?? 0) : "",
        ]),
      ]);
      toast.success(ar ? `تصدّر ${wanted.length} سطر.` : `${wanted.length} rows exported.`);
    } catch (cause) {
      console.warn("[dashboard-inventory] export failed", cause);
      toast.error(ar ? "ما مشي التصدير. جرّب مرة تانية." : "The export failed. Try again.");
    } finally {
      setExporting(false);
    }
  };

  const header = (
    <PageHeader
      eyebrow="Commerce / Operations"
      title={ar ? "المخزون" : "Inventory control"}
      description={
        ar
          ? "مخزون كل نسخة من المنتجات. كل تغيير يُسجَّل كحركة مخزون."
          : "Stock for every variant. Each change is recorded as a movement."
      }
    >
      {narrow && !(error && !summary.variantCount) ? null : (
        <>
          <button
            type="button"
            className="sc-btn is-ghost"
            disabled={loading || exporting || !summary.variantCount}
            aria-busy={exporting}
            onClick={() => void exportRows()}
          >
            {exporting ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Download aria-hidden="true" />
            )}
            {t("Export")}
          </button>
          <button type="button" className="sc-btn sc-only-wide" onClick={() => setScanning(true)}>
            <Search aria-hidden="true" />
            {ar ? "مسح باركود" : "Scan barcode"}
          </button>
          <button type="button" className="sc-btn is-primary" onClick={() => setOrdering(true)}>
            <Truck aria-hidden="true" />
            {ar ? "أمر شراء للناقص" : "Order what is low"}
          </button>
        </>
      )}
    </PageHeader>
  );

  if (loading) {
    return (
      <div className="sc-page has-late-actions sc-inv-page">
        {header}
        <div
          role="status"
          aria-label={ar ? "جارٍ تحميل المخزون" : "Loading inventory"}
          className="sc-inv-skeleton"
        >
          <div className="sc-inv-skeleton-figures animate-pulse" />
          <div className="sc-inv-skeleton-bar animate-pulse" />
          <div className="sc-box">
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <div key={item} className="sc-inv-skeleton-row animate-pulse">
                <i />
                <span />
                <span />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // After a first good load the tabs stay, so another view is one press away.
  if (error && !rows.length && !summary.variantCount) {
    return (
      <div className="sc-page has-late-actions sc-inv-page">
        {header}
        <DashboardLoadError
          message={localizeMessage(error, lang)}
          busy={refreshing}
          onRetry={() => void load(true)}
        />
      </div>
    );
  }

  const searchName = t("Search product, variant, SKU, barcode, or brand");
  const categoryOptions = [
    { value: "all", label: t("All categories") },
    ...categories.items.map((item) => ({
      value: item.id,
      label: categoryNames.get(item.id) ?? item.name,
    })),
    ...(categories.hasUncategorized ? [{ value: "uncategorized", label: t("Uncategorized") }] : []),
  ];
  const limitField = <LimitField value={threshold} onChange={changeLimit} />;
  const savedViews = (
    <DashboardListViews
      quiet={!narrow}
      scope="inventory"
      keys={["category", "onlyLow", "threshold", "incoming", "pageSize", "attention"]}
    />
  );

  return (
    <div className="sc-page has-late-actions sc-inv-page">
      {header}
      {error && (
        <DashboardLoadError
          message={localizeMessage(error, lang)}
          busy={refreshing}
          onRetry={() => void load(true)}
        />
      )}

      <dl
        className="sc-figures sc-only-wide"
        aria-label={ar ? "ملخص المخزون" : "Inventory summary"}
        style={{ "--figures": role === "admin" ? 5 : 4 } as React.CSSProperties}
      >
        {role === "admin" ? (
          <div className="sc-figure">
            <dt>{ar ? "قيمة المخزون" : "Stock value"}</dt>
            <dd>
              <bdi dir="ltr">
                {value ? formatMoney(value.value, "USD", { maximumFractionDigits: 0 }) : "—"}
              </bdi>
              <small>
                {value?.withoutCost
                  ? ar
                    ? `بسعر الكلفة · ${formatCount(value.withoutCost)} بلا كلفة`
                    : `at cost · ${formatCount(value.withoutCost)} without a cost`
                  : ar
                    ? "بسعر الكلفة"
                    : "at cost"}
              </small>
            </dd>
          </div>
        ) : null}
        <div className="sc-figure">
          <dt>{ar ? "قطع بالمخزون" : "Units in stock"}</dt>
          <dd>{formatCount(summary.totalUnits)}</dd>
        </div>
        <div className="sc-figure">
          <dt>{ar ? "مخزون منخفض" : "Low stock"}</dt>
          <dd>
            {formatCount(lowOrOut)}
            <small className="sc-inv-limit-note">
              {ar ? `≤ ${formatCount(threshold)} قطع` : `${formatCount(threshold)} or less`}
            </small>
          </dd>
        </div>
        <div className="sc-figure">
          <dt>{ar ? "نفد" : "Out of stock"}</dt>
          <dd>{formatCount(summary.outCount)}</dd>
        </div>
        <div className="sc-figure">
          <dt>{ar ? "جايين بأوامر شراء" : "On purchase orders"}</dt>
          <dd>{incoming ? formatCount(incoming.units) : "—"}</dd>
        </div>
      </dl>

      <div className="sc-tabs-row sc-inv-tabs">
        <ListStatusTabs<StockView>
          label="Inventory stock views"
          value={stockView}
          onChange={showView}
          tabs={[
            { value: "all", label: ar ? "الكل" : "All stock", count: summary.variantCount },
            { value: "low", label: ar ? "منخفض" : "Low stock", count: lowOrOut },
            { value: "out", label: ar ? "نفد" : "Out of stock", count: summary.outCount },
            {
              value: "incoming",
              label: ar ? "جايين" : "Incoming",
              count: incoming ? incoming.itemCount : null,
            },
          ]}
        />
        {narrow ? (
          <FilterPanel compact label={t("Advanced inventory filters")} count={hiddenFilterCount}>
            <label className="sc-field-line">
              <span>{t("Category")}</span>
              <select
                value={category}
                aria-label={t("All categories")}
                onChange={(event) => changeCategory(event.target.value)}
              >
                {categoryOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            {limitField}
            {savedViews}
            {activeFilterCount ? (
              <button type="button" className="sc-link" onClick={resetFilters}>
                {t("Reset filters")}
              </button>
            ) : null}
          </FilterPanel>
        ) : (
          savedViews
        )}
      </div>

      <div className="sc-tools sc-inv-toolbar">
        <div className="sc-search">
          <Search aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder={
              ar
                ? narrow
                  ? "المنتج أو SKU"
                  : "المنتج، SKU، الباركود أو العلامة"
                : narrow
                  ? "Product or SKU"
                  : "Product, SKU, barcode or brand"
            }
            aria-label={searchName}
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
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        {narrow ? (
          <>
            <button
              type="button"
              className="sc-btn is-primary"
              aria-label={ar ? "مسح باركود" : "Scan barcode"}
              onClick={() => setScanning(true)}
            >
              {ar ? "مسح" : "Scan"}
            </button>
            <MoreMenu
              label={ar ? "إجراءات المخزون" : "Inventory actions"}
              items={[
                {
                  key: "order",
                  icon: Truck,
                  label: ar ? "أمر شراء للناقص" : "Order what is low",
                  onSelect: () => setOrdering(true),
                },
                {
                  key: "export",
                  icon: Download,
                  label: t("Export"),
                  disabled: exporting || !summary.variantCount,
                  onSelect: () => void exportRows(),
                },
              ]}
            />
          </>
        ) : (
          <>
            <FilterSelect
              label={t("All categories")}
              value={category}
              options={categoryOptions}
              onChange={changeCategory}
            />
            {limitField}
            {activeFilterCount ? (
              <button type="button" className="sc-link" onClick={resetFilters}>
                {t("Reset filters")}
              </button>
            ) : null}
          </>
        )}
      </div>

      {error && !totalCount ? null : (
        <div className="sc-box sc-table-box sc-inv-box" aria-busy={refreshing}>
          <h2 className="sr-only">{t("Inventory products")}</h2>
          {totalCount ? (
            <InventoryGroupedList
              rows={pageRows}
              narrow={narrow}
              completeGroups={paginationMode === "products"}
              threshold={threshold}
              savingId={savingId}
              draftStocks={draftStocks}
              movementLoading={movementLoading}
              onDraftChange={(id, value) =>
                setDraftStocks((current) => ({ ...current, [id]: value }))
              }
              onCommit={(row) => void commitAbsolute(row)}
              onChangeBy={(row, delta) => void changeBy(row, delta)}
              onHistory={(row) => setHistoryRow(row)}
              levels={levels}
              onLevel={setLevelRow}
              incoming={incoming}
              holds={holds}
              suppliers={suppliers}
              categoryName={categoryName}
            />
          ) : (
            <div className="sc-empty sc-inv-empty">
              <Boxes className="size-7" aria-hidden="true" />
              <b>
                {stockView === "incoming" && !query.trim() && category === "all"
                  ? ar
                    ? "ما في شي جايي هلق"
                    : "Nothing is on its way"
                  : t("No inventory variants match these filters.")}
              </b>
              {activeFilterCount > 0 ? (
                <button type="button" onClick={resetFilters} className="sc-btn">
                  {t("Reset filters")}
                </button>
              ) : (
                <p className="sc-muted">
                  {ar
                    ? "أضف منتجًا مع تتبّع المخزون ليظهر هنا."
                    : "Add a product with inventory tracking to manage its stock here."}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {inventoryDirty ? (
        <div className="sc-notice sc-inv-unsaved" role="status">
          <span className="grow">
            {ar
              ? `تعديلات بالكمية ما انحفظت: ${pendingDraftCount}`
              : `${pendingDraftCount} unsaved quantity ${pendingDraftCount === 1 ? "edit" : "edits"}`}
          </span>
          <button
            type="button"
            disabled={Boolean(savingId)}
            onClick={() => {
              if (savingRef.current) return;
              draftSnapshots.current.clear();
              setDraftStocks({});
            }}
            className="sc-btn"
          >
            {ar ? "إلغاء التعديلات" : "Discard edits"}
          </button>
        </div>
      ) : null}

      <div className="sc-foot sc-inv-foot">
        <span>
          {totalCount ? (
            <>
              {t("Showing")} {formatCount(pageStart + 1)}–{formatCount(pageEnd)} {t("of")}{" "}
              {formatCount(totalCount)} {t(paginationMode === "products" ? "products" : "variants")}
              {" · "}
            </>
          ) : null}
          <span>
            {ar
              ? `${formatCount(summary.variantCount)} ${summary.variantCount % 100 >= 3 && summary.variantCount % 100 <= 10 ? "نسخ" : "نسخة"}`
              : `${formatCount(summary.variantCount)} variants`}
          </span>
          <span className="lg:hidden">
            {" · "}
            {ar
              ? `${formatCount(summary.totalUnits)} قطعة`
              : `${formatCount(summary.totalUnits)} total units`}
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            void load(true);
            loadFlow();
          }}
          disabled={refreshing}
          aria-label={t("Refresh inventory")}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          {t("Refresh")}
        </button>
        {paginationMode === "variants" && (
          <span>{t("Products are grouped by ID. Counts apply to variants on this page.")}</span>
        )}
        {totalCount ? (
          <div className="sc-foot-end">
            <label className="sc-page-size">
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
              {ar ? "بالصفحة" : "per page"}
            </label>
            {totalPages > 1 ? (
              <nav className="sc-inv-pager" aria-label={t("Inventory pagination")}>
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={safePage <= 1}
                  className="sc-btn is-icon"
                  aria-label={t("Previous inventory page")}
                >
                  <ChevronLeft className="dashboard-directional" aria-hidden="true" />
                </button>
                {paginationItems(safePage, totalPages).map((item) =>
                  typeof item === "number" ? (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPage(item)}
                      aria-current={item === safePage ? "page" : undefined}
                      className="sc-btn is-ghost is-icon sc-inv-page-button"
                    >
                      {formatCount(item)}
                    </button>
                  ) : (
                    <span key={item} aria-hidden="true">
                      …
                    </span>
                  ),
                )}
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  disabled={safePage >= totalPages}
                  className="sc-btn is-icon"
                  aria-label={t("Next inventory page")}
                >
                  <ChevronRight className="dashboard-directional" aria-hidden="true" />
                </button>
              </nav>
            ) : null}
          </div>
        ) : null}
      </div>

      <Suspense fallback={null}>
        {scanning ? (
          <InventoryScanDialog onCode={findCode} onClose={() => setScanning(false)} />
        ) : null}
        {ordering ? (
          <LowStockOrderDialog
            threshold={threshold}
            incoming={incoming}
            onClose={() => setOrdering(false)}
          />
        ) : null}
      </Suspense>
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

/** "Low limit: 5 ▾": any number can be typed, and the arrow offers the usual ones. */
function LimitField({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [typed, setTyped] = useState(String(value));
  // A limit set elsewhere (a tab, a saved view, reset) replaces what was typed.
  useEffect(
    () => setTyped((current) => (Number(current) === value ? current : String(value))),
    [value],
  );
  const choices = [...new Set([...LIMIT_CHOICES, value])].sort((a, b) => a - b);
  return (
    <div
      className="sc-filter sc-inv-threshold"
      data-set={value !== DEFAULT_LIMIT || undefined}
      title={
        ar
          ? "الكمية التي يُعتبر عندها المتغير منخفض المخزون"
          : "A variant counts as low stock at or below this quantity"
      }
    >
      <label>
        <span>{ar ? "حد المنخفض:" : "Low limit:"}</span>
        <input
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            const next = Number(event.target.value);
            if (Number.isSafeInteger(next) && next > 0 && next !== value) onChange(next);
          }}
          onBlur={() => setTyped(String(value))}
          type="number"
          min={1}
          inputMode="numeric"
          dir="ltr"
          aria-label={t("Low stock threshold")}
          style={{ "--digits": Math.max(1, typed.length) } as React.CSSProperties}
        />
      </label>
      <span className="sc-inv-threshold-pick">
        <ChevronDown aria-hidden="true" />
        <select
          aria-label={ar ? "حدود جاهزة" : "Usual limits"}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
        >
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}
