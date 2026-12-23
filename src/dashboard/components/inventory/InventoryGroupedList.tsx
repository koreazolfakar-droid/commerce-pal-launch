import { Link } from "wouter";
import { ChevronDown, Copy, History, Loader2, Minus, Package, Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { toast } from "sonner";
import type { InventoryRow } from "@/dashboard/data/inventory";
import type { StockLevel } from "@/dashboard/data/receivingTerms";
import { stockLevelWarning } from "@/dashboard/lib/receivingTerms";
import { formatDateTime } from "@/dashboard/lib/format";
import { groupInventoryRows } from "./groupInventoryRows";

type Props = {
  rows: InventoryRow[];
  threshold: number;
  /** True when server pagination includes every variant for a parent product. */
  completeGroups: boolean;
  savingId: string | null;
  draftStocks: Record<string, string>;
  movementLoading: boolean;
  onDraftChange: (id: string, value: string) => void;
  onCommit: (row: InventoryRow) => void;
  onChangeBy: (row: InventoryRow, delta: number) => void;
  onHistory: (row: InventoryRow) => void;
  /** Null while the levels could not be loaded. */
  levels: ReadonlyMap<string, StockLevel> | null;
  onLevel: (row: InventoryRow) => void;
};

function formatMovement(row: InventoryRow, loading: boolean, lang: string) {
  if (!row.lastMovementAt || row.lastMovementDelta === null) return null;
  const sign = row.lastMovementDelta > 0 ? "+" : "";
  return {
    delta: `${sign}${row.lastMovementDelta}`,
    direction: row.lastMovementDelta > 0 ? "up" : row.lastMovementDelta < 0 ? "down" : "flat",
    date: formatDateTime(row.lastMovementAt, lang),
    loading,
  };
}

function VariantStatus({ row, threshold }: { row: InventoryRow; threshold: number }) {
  const { t, lang } = useLanguage();
  const status = !row.trackInventory
    ? "Not tracked"
    : row.stock <= 0
      ? "Out of stock"
      : row.stock <= threshold
        ? "Low stock"
        : "In stock";
  const classes =
    status === "Out of stock"
      ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
      : status === "Low stock"
        ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        : status === "In stock"
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
          : "bg-muted text-muted-foreground";
  const text = status === "Not tracked" && lang === "ar" ? "غير متتبَّع" : t(status);
  return <span className={`sc-inv-status ${classes}`}>{text}</span>;
}

function LevelButton({
  row,
  level,
  onLevel,
}: {
  row: InventoryRow;
  level: StockLevel | undefined;
  onLevel: Props["onLevel"];
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const warning =
    level && row.trackInventory
      ? stockLevelWarning({ stock: row.stock, incoming: 0, min: level.min, max: level.max })
      : null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => onLevel(row)}
        aria-label={`${ar ? "حدود المخزون" : "Stock levels"}: ${row.productName} — ${row.variantTitle}`}
        className="min-h-10 rounded-md border border-dashed sm:min-h-8 border-border px-2 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        {level
          ? `${ar ? "أدنى" : "Min"} ${level.min ?? "—"} · ${ar ? "أعلى" : "Max"} ${level.max ?? "—"}`
          : ar
            ? "تحديد حد أدنى/أعلى"
            : "Set min / max"}
      </button>
      {warning && (
        <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
          {warning === "below_min"
            ? ar
              ? "تحت الحد الأدنى"
              : "Below minimum"
            : ar
              ? "فوق الحد الأعلى"
              : "Above maximum"}
        </span>
      )}
    </div>
  );
}

function VariantEditor({
  row,
  levels,
  onLevel,
  savingId,
  draftStocks,
  onDraftChange,
  onCommit,
  onChangeBy,
  onHistory,
  movementLoading,
  threshold,
}: Omit<Props, "rows" | "completeGroups"> & { row: InventoryRow }) {
  const { t, lang } = useLanguage();
  const saving = savingId === row.variantId;
  const blocked = Boolean(savingId) || !row.trackInventory;
  const pendingDraft =
    draftStocks[row.variantId] !== undefined && draftStocks[row.variantId] !== String(row.stock);
  const quickBlocked = blocked || pendingDraft;
  const label = `${row.productName} — ${row.variantTitle || t("Default")}`;
  const variantName = row.variantTitle || (lang === "ar" ? "افتراضي" : t("Default"));
  const movement = formatMovement(row, movementLoading, lang);

  return (
    <div className={`sc-inv-variant${pendingDraft ? " is-dirty" : ""}`}>
      <div className="sc-inv-variant-info">
        <div className="sc-inv-variant-title">
          <span className="sc-inv-variant-name">{variantName}</span>
          <VariantStatus row={row} threshold={threshold} />
        </div>
        {row.optionsLabel && <p className="sc-inv-variant-options">{row.optionsLabel}</p>}
        <div className="sc-inv-variant-codes">
          <span className="sc-inv-code">
            <span className="sc-inv-code-label">{t("SKU")}</span>
            <bdi dir="ltr" className="sc-inv-code-value">
              {row.sku || "—"}
            </bdi>
            {row.sku && (
              <button
                type="button"
                title={t("Copy SKU")}
                aria-label={`${t("Copy SKU")}: ${row.sku}`}
                className="sc-inv-icon-button sc-inv-copy"
                onClick={() => {
                  const copy = navigator.clipboard.writeText(row.sku);
                  void copy
                    .then(() => toast.success(t("SKU copied")))
                    .catch(() => toast.error(t("Unable to copy SKU")));
                }}
              >
                <Copy className="size-3.5" />
              </button>
            )}
          </span>
          {row.barcode && (
            <span className="sc-inv-code">
              <span className="sc-inv-code-label">{t("Barcode")}</span>
              <bdi dir="ltr" className="sc-inv-code-value">
                {row.barcode}
              </bdi>
            </span>
          )}
        </div>
        {levels && <LevelButton row={row} level={levels.get(row.variantId)} onLevel={onLevel} />}
      </div>

      <div className="sc-inv-stock">
        <span className="sc-inv-stock-label">{t("On hand")}</span>
        <div
          className="sc-inv-stepper"
          role="group"
          aria-label={`${t("On hand")}: ${label}`}
          dir="ltr"
        >
          <button
            type="button"
            onClick={() => onChangeBy(row, -5)}
            disabled={quickBlocked || row.stock < 5}
            title={t("Decrease stock by five")}
            aria-label={`${t("Decrease stock by five")}: ${label}`}
            className="sc-inv-step is-five"
          >
            −5
          </button>
          <button
            type="button"
            onClick={() => onChangeBy(row, -1)}
            disabled={quickBlocked || row.stock <= 0}
            aria-label={`Decrease stock for ${label}`}
            className="sc-inv-step"
          >
            <Minus className="size-3.5" />
          </button>
          <input
            value={draftStocks[row.variantId] ?? String(row.stock)}
            onChange={(event) => onDraftChange(row.variantId, event.target.value)}
            onBlur={() => onCommit(row)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            disabled={blocked}
            aria-label={`Set stock for ${label}`}
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            className="sc-inv-qty"
          />
          <button
            type="button"
            onClick={() => onChangeBy(row, 1)}
            disabled={quickBlocked}
            aria-label={`Increase stock for ${label}`}
            className="sc-inv-step"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onChangeBy(row, 5)}
            disabled={quickBlocked}
            title={t("Increase stock by five")}
            aria-label={`${t("Increase stock by five")}: ${label}`}
            className="sc-inv-step is-five"
          >
            +5
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onHistory(row)}
        aria-label={`View inventory history for ${label}`}
        className="sc-inv-history"
      >
        <History className="size-4 shrink-0" aria-hidden="true" />
        <span className="sc-inv-history-text">
          <span className="sc-inv-history-title">{t("History")}</span>
          <span className="sc-inv-history-last">
            {movement ? (
              <>
                <span className={`sc-inv-delta is-${movement.direction}`} dir="ltr">
                  {movement.delta}
                </span>
                <span>{movement.date}</span>
              </>
            ) : movementLoading ? (
              t("Loading…")
            ) : (
              "—"
            )}
          </span>
        </span>
      </button>
    </div>
  );
}

/** Grouped presentation only; stock writes remain scoped to the original variant ID. */
/** "1 variant" / "3 variants"; Arabic uses a label: count form that needs no plural rules. */
function variantCountLabel(
  count: number,
  completeGroups: boolean,
  lang: string,
  t: (key: string) => string,
) {
  if (!completeGroups) return `${count} ${t("Variants on this page")}`;
  if (lang === "ar") return `${t("Variants")}: ${count}`;
  return `${count} ${count === 1 ? "variant" : "variants"}`;
}

export default function InventoryGroupedList(props: Props) {
  const { t, lang } = useLanguage();
  const groups = useMemo(
    () => groupInventoryRows(props.rows, props.threshold),
    [props.rows, props.threshold],
  );
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  return (
    <div className="sc-inv-list">
      {groups.map((group) => {
        const isOpen = expanded[group.productId] ?? group.variants.length === 1;
        const sectionId = `inventory-product-${group.productId}`;
        const meta =
          [group.brand, group.category].filter(Boolean).join(" · ") || t("Uncategorized");
        return (
          <section key={group.productId} className={`sc-inv-group${isOpen ? " is-open" : ""}`}>
            <div className="sc-inv-group-head">
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={sectionId}
                onClick={() =>
                  setExpanded((current) => ({ ...current, [group.productId]: !isOpen }))
                }
                className="sc-inv-group-toggle"
              >
                <ChevronDown className="sc-inv-chevron" aria-hidden="true" />
                <span className="sc-inv-thumb">
                  {group.image ? (
                    <img src={group.image} alt="" loading="lazy" />
                  ) : (
                    <Package className="size-4" aria-hidden="true" />
                  )}
                </span>
                <span className="sc-inv-group-main">
                  <span className="sc-inv-group-name">{group.productName}</span>
                  <span className="sc-inv-group-meta">
                    <span>
                      <bdi>{meta}</bdi>
                      {" · "}
                      <bdi>
                        {variantCountLabel(group.variants.length, props.completeGroups, lang, t)}
                      </bdi>
                    </span>
                    {group.outCount > 0 && (
                      <span className="sc-inv-chip bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200">
                        {group.outCount} {t("Out of stock")}
                      </span>
                    )}
                    {group.lowCount > 0 && (
                      <span className="sc-inv-chip bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        {group.lowCount} {t("Low stock")}
                      </span>
                    )}
                  </span>
                </span>
                <span className="sc-inv-group-total">
                  <span className="sc-inv-group-total-label">
                    {t(props.completeGroups ? "On hand" : "On hand · this page")}
                  </span>
                  <span className="sc-inv-group-total-value">
                    {group.trackedCount ? group.visibleTrackedUnits : "—"}
                  </span>
                </span>
              </button>
              <Link
                href={`/dashboard/products/${group.productId}`}
                className="sc-inv-icon-button sc-inv-edit"
                aria-label={`${t("Edit product")}: ${group.productName}`}
                title={t("Edit product")}
              >
                <Pencil className="size-3.5" />
              </Link>
            </div>
            {isOpen && (
              <div
                id={sectionId}
                role="region"
                aria-label={`${group.productName} · ${t("Variants")}`}
                className="sc-inv-variants"
              >
                {group.variants.map((row) => (
                  <VariantEditor
                    key={row.variantId}
                    row={row}
                    threshold={props.threshold}
                    savingId={props.savingId}
                    draftStocks={props.draftStocks}
                    onDraftChange={props.onDraftChange}
                    onCommit={props.onCommit}
                    onChangeBy={props.onChangeBy}
                    onHistory={props.onHistory}
                    levels={props.levels}
                    onLevel={props.onLevel}
                    movementLoading={props.movementLoading}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
