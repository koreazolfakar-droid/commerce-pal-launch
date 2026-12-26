import { useLanguage } from "@/dashboard/i18n";
import { AlertCircle, History, Loader2, RefreshCw, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  INVENTORY_MOVEMENT_TYPES,
  INVENTORY_REFERENCE_TYPES,
  listDashboardInventoryMovements,
  type DashboardInventoryMovement,
  type InventoryMovementType,
  type InventoryReferenceType,
  type InventoryRow,
} from "@/dashboard/data/inventory";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDateTime } from "@/dashboard/lib/format";

const PAGE_SIZE = 25;

type MovementTypeFilter = "all" | InventoryMovementType;
type ReferenceTypeFilter = "all" | InventoryReferenceType;
type MovementPeriod = "all" | "7d" | "30d" | "90d";

const MOVEMENT_PERIOD_DAYS: Record<Exclude<MovementPeriod, "all">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

function movementCreatedSince(period: MovementPeriod) {
  if (period === "all") return undefined;
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - MOVEMENT_PERIOD_DAYS[period]);
  return date.toISOString();
}

const MOVEMENT_NAMES_AR: Record<string, string> = {
  purchase: "شراء",
  sale: "بيع",
  return: "إرجاع",
  adjustment: "تعديل",
  reservation: "حجز",
  release: "إلغاء حجز",
};

function movementName(value: string, lang?: string) {
  if (lang === "ar" && MOVEMENT_NAMES_AR[value]) return MOVEMENT_NAMES_AR[value];
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function referenceName(value: InventoryReferenceType, lang?: string) {
  const ar = lang === "ar";
  if (value === "manual_dashboard") return ar ? "تعديل يدوي من لوحة التحكم" : "Manual dashboard";
  if (value === "variant_manager") return ar ? "إدارة المتغيرات" : "Variant manager";
  if (value === "order") return ar ? "طلب من المتجر" : "Web order";
  if (value === "receiving") return ar ? "استلام / شراء" : "Receiving / purchase";
  return ar ? "إلغاء طلب" : "Order cancellation";
}

// Ledger sources written by the database that have no filter option.
const EXTRA_REFERENCE_NAMES: Record<string, { ar: string; en: string }> = {
  product_editor: { ar: "محرر المنتج", en: "Product editor" },
  inventory_reconciliation: { ar: "تسوية رصيد سابق", en: "Opening balance reconciliation" },
};

function displayReferenceName(value: string, lang?: string) {
  if (INVENTORY_REFERENCE_TYPES.includes(value as InventoryReferenceType)) {
    return referenceName(value as InventoryReferenceType, lang);
  }
  const extra = EXTRA_REFERENCE_NAMES[value];
  if (extra) return lang === "ar" ? extra.ar : extra.en;
  return movementName(value, lang);
}

function formatActor(value: string | null, lang?: string) {
  const ar = lang === "ar";
  if (!value) return ar ? "النظام" : "System";
  return (ar ? "موظف · " : "Staff · ") + value.slice(0, 8) + "…";
}

function MovementSkeleton() {
  return (
    <div className="sc-inv-move sc-inv-move-skeleton" aria-hidden="true">
      <span className="sc-inv-move-line w-28" />
      <span className="sc-inv-move-line w-10" />
      <span className="sc-inv-move-line col-span-2 w-2/3" />
    </div>
  );
}

function MovementCard({ movement }: { movement: DashboardInventoryMovement }) {
  const { t, lang } = useLanguage();
  const positive = movement.quantityDelta > 0;
  const neutral = movement.quantityDelta === 0;
  const deltaClass = neutral ? "is-flat" : positive ? "is-up" : "is-down";
  const delta = positive ? "+" + movement.quantityDelta : String(movement.quantityDelta);

  return (
    <article className="sc-inv-move">
      <div className="sc-inv-move-main">
        <div className="sc-inv-move-type">{movementName(movement.movementType, lang)}</div>
        <time className="sc-inv-move-date" dateTime={movement.createdAt}>
          {formatDateTime(movement.createdAt, lang)}
        </time>
      </div>
      <span className={"sc-inv-move-delta " + deltaClass} dir="ltr">
        {delta}
      </span>

      {movement.note ? <p className="sc-inv-move-note">{movement.note}</p> : null}

      <dl className="sc-inv-move-meta">
        <div>
          <dt>{lang === "ar" ? "المنفّذ" : t("Actor")}</dt>
          <dd>{formatActor(movement.createdBy, lang)}</dd>
        </div>
        <div>
          <dt>{lang === "ar" ? "المرجع" : t("Reference")}</dt>
          <dd>
            {movement.referenceType ? (
              <>
                {displayReferenceName(movement.referenceType, lang)}
                {movement.referenceId ? (
                  <>
                    {" · "}
                    <bdi dir="ltr">{movement.referenceId}</bdi>
                  </>
                ) : null}
              </>
            ) : (
              t("Manual / none")
            )}
          </dd>
        </div>
      </dl>
    </article>
  );
}

export default function InventoryMovementHistoryDrawer({
  row,
  open,
  onOpenChange,
}: {
  row: InventoryRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [items, setItems] = useState<DashboardInventoryMovement[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [movementType, setMovementType] = useState<MovementTypeFilter>("all");
  const [referenceType, setReferenceType] = useState<ReferenceTypeFilter>("all");
  const [period, setPeriod] = useState<MovementPeriod>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const createdSince = useMemo(() => movementCreatedSince(period), [period]);
  const requestId = useRef(0);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => window.clearTimeout(timeout);
  }, [searchInput]);

  const loadPage = useCallback(
    async (nextPage: number, append: boolean) => {
      if (!row) return;

      const currentRequest = ++requestId.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError("");
      }

      try {
        const result = await listDashboardInventoryMovements({
          productId: row.productId,
          variantId: row.variantId,
          movementType: movementType === "all" ? undefined : movementType,
          referenceType: referenceType === "all" ? undefined : referenceType,
          search: debouncedSearch,
          createdSince,
          page: nextPage,
          pageSize: PAGE_SIZE,
        });
        if (requestId.current !== currentRequest) return;

        setItems((current) => {
          if (!append) return result.items;
          const known = new Set(current.map((movement) => movement.id));
          return [...current, ...result.items.filter((movement) => !known.has(movement.id))];
        });
        setPage(result.page);
        setHasMore(result.hasMore);
        setError("");
      } catch (cause) {
        if (requestId.current !== currentRequest) return;
        setError(cause instanceof Error ? cause.message : "Unable to load movement history.");
      } finally {
        if (requestId.current === currentRequest) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [createdSince, debouncedSearch, movementType, referenceType, row],
  );

  useEffect(() => {
    if (!open || !row) {
      requestId.current += 1;
      return;
    }

    setItems([]);
    setPage(1);
    setHasMore(false);
    setError("");
    void loadPage(1, false);

    return () => {
      requestId.current += 1;
    };
  }, [loadPage, open, row]);

  useEffect(() => {
    if (open) return;
    setItems([]);
    setPage(1);
    setHasMore(false);
    setError("");
    setMovementType("all");
    setReferenceType("all");
    setPeriod("all");
    setSearchInput("");
    setDebouncedSearch("");
  }, [open]);

  const retry = () => {
    if (items.length && hasMore) void loadPage(page + 1, true);
    else void loadPage(1, false);
  };

  const resetFilters = () => {
    setMovementType("all");
    setReferenceType("all");
    setPeriod("all");
    setSearchInput("");
    setDebouncedSearch("");
  };

  const filtersActive =
    movementType !== "all" ||
    referenceType !== "all" ||
    period !== "all" ||
    searchInput.trim().length > 0;

  const unfiltered =
    movementType === "all" && referenceType === "all" && period === "all" && !debouncedSearch;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="dashboard-theme-scope sc-inv-drawer w-full max-w-none overflow-hidden p-0 sm:w-[560px] sm:max-w-[92vw]"
      >
        <div className="flex h-full min-h-0 flex-col bg-background">
          <SheetHeader className="sc-inv-drawer-head text-start sm:text-start">
            <div className="sc-inv-drawer-kicker">
              <History className="size-3.5" aria-hidden="true" />
              {t("Inventory history")}
            </div>
            <SheetTitle className="sc-inv-drawer-title">
              {row?.productName ?? t("Movement history")}
            </SheetTitle>
            <SheetDescription className="sc-inv-drawer-desc">
              {row ? (
                <>
                  <span>{row.variantTitle || (ar ? "النسخة الافتراضية" : "Default variant")}</span>
                  {row.sku ? (
                    <span>
                      SKU <bdi dir="ltr">{row.sku}</bdi>
                    </span>
                  ) : null}
                  <span>
                    <span className="sc-inv-strong">{row.stock}</span>{" "}
                    {ar ? "في المخزون" : "on hand"}
                  </span>
                </>
              ) : (
                t("Inventory movement history")
              )}
            </SheetDescription>
          </SheetHeader>

          <div className="sc-inv-drawer-filters">
            <div className="flex items-center justify-between gap-3">
              <div className="sc-inv-drawer-filters-title">
                {t("History filters")}
                <span className="sc-inv-drawer-filters-hint">{t("Applied before paging")}</span>
              </div>
              {filtersActive ? (
                <button type="button" onClick={resetFilters} className="sc-list-text-button">
                  {t("Reset")}
                </button>
              ) : null}
            </div>
            <div className="sc-list-search mt-2">
              <Search aria-hidden="true" />
              <input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                maxLength={80}
                autoComplete="off"
                placeholder={t("Search reference ID or note")}
                aria-label={t("Search inventory movement history")}
                className="sc-list-control sc-inv-search-input"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedSearch("");
                  }}
                  aria-label={t("Clear inventory movement history search")}
                  className="sc-inv-search-clear"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <label className="sc-list-select is-plain">
                <select
                  value={movementType}
                  onChange={(event) => setMovementType(event.target.value as MovementTypeFilter)}
                  className="sc-list-control"
                  aria-label={t("Filter inventory movement history by type")}
                >
                  <option value="all">{t("All movement types")}</option>
                  {INVENTORY_MOVEMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {movementName(type, lang)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-list-select is-plain">
                <select
                  value={referenceType}
                  onChange={(event) => setReferenceType(event.target.value as ReferenceTypeFilter)}
                  className="sc-list-control"
                  aria-label={t("Filter inventory movement history by source")}
                >
                  <option value="all">{t("All sources")}</option>
                  {INVENTORY_REFERENCE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {referenceName(type, lang)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-list-select is-plain">
                <select
                  value={period}
                  onChange={(event) => setPeriod(event.target.value as MovementPeriod)}
                  className="sc-list-control"
                  aria-label={t("Filter inventory movement history by date range")}
                >
                  <option value="all">{t("All time")}</option>
                  <option value="7d">{t("Last 7 days")}</option>
                  <option value="30d">{t("Last 30 days")}</option>
                  <option value="90d">{t("Last 90 days")}</option>
                </select>
              </label>
            </div>
          </div>

          <div
            className="sc-inv-drawer-body min-h-0 flex-1 overflow-y-auto"
            aria-live="polite"
            aria-busy={loading || loadingMore}
          >
            {loading ? (
              <div className="sc-inv-move-list" aria-label={t("Loading movement history")}>
                {Array.from({ length: 5 }, (_, index) => (
                  <MovementSkeleton key={index} />
                ))}
              </div>
            ) : error && !items.length ? (
              <div className="sc-inv-drawer-state" role="alert">
                <AlertCircle
                  className="size-5 text-rose-600 dark:text-rose-300"
                  aria-hidden="true"
                />
                <div className="sc-inv-drawer-state-title">
                  {t("Movement history could not be loaded")}
                </div>
                <p className="sc-inv-drawer-state-text">{error}</p>
                <button type="button" onClick={retry} className="dashboard-button">
                  <RefreshCw className="size-3.5" />
                  {t("Retry")}
                </button>
              </div>
            ) : !items.length ? (
              <div className="sc-inv-drawer-state">
                <History className="size-5 text-muted-foreground" aria-hidden="true" />
                <div className="sc-inv-drawer-state-title">
                  {unfiltered
                    ? t("No inventory movements yet")
                    : t("No movements match these filters")}
                </div>
                <p className="sc-inv-drawer-state-text">
                  {unfiltered
                    ? t("Stock changes for this variant will appear here automatically.")
                    : t(
                        "Try clearing the search or using a broader movement type, source, or time range.",
                      )}
                </p>
                {!unfiltered ? (
                  <button type="button" onClick={resetFilters} className="dashboard-button">
                    {t("Reset")}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="sc-inv-move-list">
                {items.map((movement) => (
                  <MovementCard key={movement.id} movement={movement} />
                ))}

                {error ? (
                  <div className="sc-inv-move-error" role="alert">
                    <div className="font-semibold">{t("Could not load more movements.")}</div>
                    <div className="mt-1 break-words">{error}</div>
                    <button
                      type="button"
                      onClick={retry}
                      disabled={loadingMore}
                      className="dashboard-button mt-2"
                    >
                      <RefreshCw className={"size-3.5 " + (loadingMore ? "animate-spin" : "")} />
                      {t("Retry")}
                    </button>
                  </div>
                ) : null}

                {hasMore && !error ? (
                  <button
                    type="button"
                    onClick={() => void loadPage(page + 1, true)}
                    disabled={loadingMore}
                    className="sc-inv-load-more"
                  >
                    {loadingMore ? <Loader2 className="size-4 animate-spin" /> : null}
                    {loadingMore ? t("Loading more…") : t("Load more")}
                  </button>
                ) : null}

                {!hasMore && !error ? (
                  <div className="sc-inv-move-end">{t("End of movement history")}</div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
