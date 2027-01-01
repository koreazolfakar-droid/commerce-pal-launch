import { useLanguage } from "@/dashboard/i18n";
import { Loader2, Search, X } from "lucide-react";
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
import { shownVariantName } from "@/dashboard/lib/inventoryRows";
import { localizeMessage } from "@/dashboard/lib/toast";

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

/** Notes this dashboard writes by itself; a note typed by a person stays as written. */
const OWN_NOTES_AR: Record<string, string> = {
  "Inventory dashboard increase": "زيادة من صفحة المخزون",
  "Inventory dashboard decrease": "إنقاص من صفحة المخزون",
  "Inventory dashboard manual stock set": "كمية انكتبت بصفحة المخزون",
};

function formatActor(value: string | null, lang?: string) {
  const ar = lang === "ar";
  if (!value) return ar ? "النظام" : "System";
  return (ar ? "موظف · " : "Staff · ") + value.slice(0, 8) + "…";
}

function MovementSkeleton() {
  return (
    <div className="sc-inv-move is-wait animate-pulse" aria-hidden="true">
      <i />
      <i />
    </div>
  );
}

function MovementCard({ movement }: { movement: DashboardInventoryMovement }) {
  const { t, lang } = useLanguage();
  const positive = movement.quantityDelta > 0;
  const delta = positive ? "+" + movement.quantityDelta : String(movement.quantityDelta);

  return (
    <article className="sc-inv-move">
      <div className="grow">
        <div className="sc-strong">{movementName(movement.movementType, lang)}</div>
        <div className="sc-sub-line">
          <time dateTime={movement.createdAt}>{formatDateTime(movement.createdAt, lang)}</time>
          {" · "}
          <span className="sr-only">{lang === "ar" ? "المنفّذ" : t("Actor")}: </span>
          {formatActor(movement.createdBy, lang)}
        </div>
        <div className="sc-sub-line">
          <span className="sr-only">{lang === "ar" ? "المرجع" : t("Reference")}: </span>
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
        </div>
        {movement.note ? (
          <p className="sc-inv-move-note" dir="auto">
            {(lang === "ar" && OWN_NOTES_AR[movement.note]) || movement.note}
          </p>
        ) : null}
      </div>
      <bdi
        dir="ltr"
        className="sc-inv-delta"
        data-way={positive ? "up" : movement.quantityDelta < 0 ? "down" : undefined}
      >
        {delta}
      </bdi>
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

  const select = <T extends string>(
    label: string,
    value: T,
    set: (value: T) => void,
    options: { value: T; label: string }[],
  ) => (
    <label className="sc-field-line">
      <select value={value} aria-label={label} onChange={(event) => set(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        closeLabel={t("Close")}
        side="right"
        className="dashboard-theme-scope sc-inv-drawer w-full max-w-none overflow-hidden p-0 sm:w-[560px] sm:max-w-[92vw]"
      >
        <div className="sc-page sc-inv-drawer-page">
          <SheetHeader className="sc-inv-drawer-head text-start sm:text-start">
            <SheetTitle>{ar ? "سجل الحركة" : t("Movement history")}</SheetTitle>
            <SheetDescription>
              {row ? (
                <>
                  <bdi className="sc-one-line sc-strong" dir="auto">
                    {row.productName}
                  </bdi>
                  <span className="sc-sub-line">
                    {[
                      shownVariantName(row) || (ar ? "النسخة الافتراضية" : "Default variant"),
                      row.sku,
                      ar ? `${row.stock} بالمخزون` : `${row.stock} on hand`,
                    ]
                      .filter(Boolean)
                      .map((fact, index) => (
                        <span key={fact}>
                          {index ? " · " : ""}
                          <bdi>{fact}</bdi>
                        </span>
                      ))}
                  </span>
                </>
              ) : (
                t("Inventory movement history")
              )}
            </SheetDescription>
          </SheetHeader>

          <div className="sc-inv-drawer-filters">
            <div className="sc-search">
              <Search aria-hidden="true" />
              <input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                maxLength={80}
                autoComplete="off"
                placeholder={t("Search reference ID or note")}
                aria-label={t("Search inventory movement history")}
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
                  <X aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {select<MovementTypeFilter>(
                t("Filter inventory movement history by type"),
                movementType,
                setMovementType,
                [
                  { value: "all", label: t("All movement types") },
                  ...INVENTORY_MOVEMENT_TYPES.map((type) => ({
                    value: type,
                    label: movementName(type, lang),
                  })),
                ],
              )}
              {select<ReferenceTypeFilter>(
                t("Filter inventory movement history by source"),
                referenceType,
                setReferenceType,
                [
                  { value: "all", label: t("All sources") },
                  ...INVENTORY_REFERENCE_TYPES.map((type) => ({
                    value: type,
                    label: referenceName(type, lang),
                  })),
                ],
              )}
              {select<MovementPeriod>(
                t("Filter inventory movement history by date range"),
                period,
                setPeriod,
                [
                  { value: "all", label: t("All time") },
                  { value: "7d", label: t("Last 7 days") },
                  { value: "30d", label: t("Last 30 days") },
                  { value: "90d", label: t("Last 90 days") },
                ],
              )}
            </div>
            {filtersActive ? (
              <button type="button" onClick={resetFilters} className="sc-link">
                {ar ? "مسح الفلاتر" : t("Reset")}
              </button>
            ) : null}
          </div>

          <div className="sc-inv-drawer-body" aria-live="polite" aria-busy={loading || loadingMore}>
            {loading ? (
              <div role="status" aria-label={t("Loading movement history")}>
                {Array.from({ length: 5 }, (_, index) => (
                  <MovementSkeleton key={index} />
                ))}
              </div>
            ) : error && !items.length ? (
              <div className="sc-inv-drawer-state" role="alert">
                <b>{t("Movement history could not be loaded")}</b>
                <p className="sc-muted">{localizeMessage(error, lang)}</p>
                <button type="button" onClick={retry} className="sc-btn">
                  {t("Retry")}
                </button>
              </div>
            ) : !items.length ? (
              <div className="sc-inv-drawer-state">
                <b>
                  {unfiltered
                    ? t("No inventory movements yet")
                    : t("No movements match these filters")}
                </b>
                <p className="sc-muted">
                  {unfiltered
                    ? t("Stock changes for this variant will appear here automatically.")
                    : t(
                        "Try clearing the search or using a broader movement type, source, or time range.",
                      )}
                </p>
              </div>
            ) : (
              <>
                {items.map((movement) => (
                  <MovementCard key={movement.id} movement={movement} />
                ))}

                {error ? (
                  <div className="sc-notice sc-inv-move-error" data-tone="bad" role="alert">
                    <span className="grow break-words">
                      {t("Could not load more movements.")} {localizeMessage(error, lang)}
                    </span>
                    <button
                      type="button"
                      onClick={retry}
                      disabled={loadingMore}
                      className="sc-link"
                    >
                      {t("Retry")}
                    </button>
                  </div>
                ) : null}

                {hasMore && !error ? (
                  <button
                    type="button"
                    onClick={() => void loadPage(page + 1, true)}
                    disabled={loadingMore}
                    className="sc-btn sc-inv-load-more"
                  >
                    {loadingMore ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                    {loadingMore ? t("Loading more…") : t("Load more")}
                  </button>
                ) : null}

                {!hasMore && !error ? (
                  <p className="sc-muted sc-inv-move-end">{t("End of movement history")}</p>
                ) : null}
              </>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
