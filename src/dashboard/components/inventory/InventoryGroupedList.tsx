import { Link } from "wouter";
import {
  Check,
  ChevronDown,
  Copy,
  History,
  Loader2,
  Minus,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLanguage } from "@/dashboard/i18n";
import { toast } from "@/dashboard/lib/toast";
import type { InventoryRow } from "@/dashboard/data/inventory";
import type { StockLevel } from "@/dashboard/data/receivingTerms";
import { stockLevelWarning } from "@/dashboard/lib/receivingTerms";
import { formatDateTime, formatShortTime } from "@/dashboard/lib/format";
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

type RowProps = Omit<Props, "rows" | "completeGroups"> & { row: InventoryRow };

const TONES = {
  out: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200",
  low: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  // Nothing to do here, so no colour: only the rows that need work stand out.
  in: "is-quiet",
  none: "is-quiet",
};

/** Imported single-variant products carry a placeholder title and option. */
function isPlaceholderTitle(title: string) {
  return !title || /^default( title)?$/i.test(title.trim());
}
function visibleOptions(row: InventoryRow) {
  return /^title: default title$/i.test(row.optionsLabel) ? "" : row.optionsLabel;
}
function variantLabel(row: InventoryRow, fallback: string) {
  return `${row.productName} — ${row.variantTitle || fallback}`;
}

/** The stock state, with the item's own minimum. The page limit is written once above the list. */
function StockState({ row, threshold, levels }: Pick<RowProps, "row" | "threshold" | "levels">) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  if (!row.trackInventory)
    return (
      <span className="sc-inv-state">
        <span className={`sc-inv-status ${TONES.none}`}>{ar ? "غير متتبَّع" : "Not tracked"}</span>
      </span>
    );
  const status = row.stock <= 0 ? "out" : row.stock <= threshold ? "low" : "in";
  const text = { out: "Out of stock", low: "Low stock", in: "In stock" }[status];
  const min = levels?.get(row.variantId)?.min ?? null;
  const belowMin = min !== null && row.stock < min;
  return (
    <span className="sc-inv-state">
      <span className={`sc-inv-status ${TONES[status]}`}>{t(text)}</span>
      {min !== null && (
        <span className={`sc-inv-limit${belowMin ? " is-below" : ""}`}>
          {belowMin ? (ar ? "تحت الأدنى" : "Below min") : ar ? "الأدنى" : "Min"} {min}
        </span>
      )}
    </span>
  );
}

function StockControls({
  row,
  savingId,
  draftStocks,
  onDraftChange,
  onCommit,
  onChangeBy,
  onHistory,
  levels,
  onLevel,
  withEdit,
}: RowProps & { withEdit?: boolean }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const saving = savingId === row.variantId;
  const blocked = Boolean(savingId) || !row.trackInventory;
  const pendingDraft =
    draftStocks[row.variantId] !== undefined && draftStocks[row.variantId] !== String(row.stock);
  const quickBlocked = blocked || pendingDraft;
  const label = variantLabel(row, t("Default"));

  return (
    <div className={`sc-inv-controls${pendingDraft ? " is-dirty" : ""}`}>
      <div
        className="sc-inv-stepper"
        role="group"
        aria-label={`${t("On hand")}: ${label}`}
        dir="ltr"
      >
        <button
          type="button"
          onClick={() => onChangeBy(row, -1)}
          disabled={quickBlocked || row.stock <= 0}
          aria-label={`Decrease stock for ${label}`}
          className="sc-inv-step"
        >
          <Minus className="size-4" />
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
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        </button>
      </div>
      {pendingDraft ? (
        <button
          type="button"
          // Keep the focus in the field, so this click is the only save.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onCommit(row)}
          disabled={blocked}
          title={ar ? "حفظ الكمية" : "Save quantity"}
          aria-label={`${ar ? "حفظ الكمية" : "Save quantity"}: ${label}`}
          className="sc-inv-icon-button sc-inv-save"
        >
          <Check className="size-4" />
        </button>
      ) : (
        <DropdownMenu modal={false} dir={ar ? "rtl" : "ltr"}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={ar ? "خيارات أكثر" : "More actions"}
              aria-label={`${ar ? "خيارات أكثر" : "More actions"}: ${label}`}
              className="sc-inv-icon-button sc-inv-more"
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="sc-inv-menu">
            <DropdownMenuItem
              onSelect={() => onChangeBy(row, 5)}
              disabled={quickBlocked}
              aria-label={`${t("Increase stock by five")}: ${label}`}
            >
              <Plus aria-hidden="true" />
              {t("Increase stock by five")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => onChangeBy(row, -5)}
              disabled={quickBlocked || row.stock < 5}
              aria-label={`${t("Decrease stock by five")}: ${label}`}
            >
              <Minus aria-hidden="true" />
              {t("Decrease stock by five")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {levels && (
              <DropdownMenuItem onSelect={() => onLevel(row)}>
                <SlidersHorizontal aria-hidden="true" />
                {ar ? "تحديد حد أدنى/أعلى" : "Set min / max"}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => onHistory(row)}>
              <History aria-hidden="true" />
              {ar ? "كل حركات المخزون" : "View all movements"}
            </DropdownMenuItem>
            {withEdit && (
              <DropdownMenuItem asChild>
                <Link href={`/dashboard/products/${row.productId}`}>
                  <Pencil aria-hidden="true" />
                  {t("Edit product")}
                </Link>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Codes, stock levels and the last movement: read when a row is opened. */
function VariantDetails({ row, levels, onLevel, onHistory, movementLoading }: RowProps) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const label = variantLabel(row, t("Default"));
  const level = levels?.get(row.variantId);
  const aboveMax =
    level &&
    row.trackInventory &&
    stockLevelWarning({ stock: row.stock, incoming: 0, min: level.min, max: level.max }) ===
      "above_max";
  const delta = row.lastMovementDelta;

  return (
    <div className="sc-inv-details">
      {row.sku ? (
        <span className="sc-inv-code">
          <span>{t("SKU")}</span>
          <bdi dir="ltr" className="sc-inv-code-value">
            {row.sku}
          </bdi>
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
        </span>
      ) : (
        <span className="sc-inv-code">{ar ? "بلا SKU" : "No SKU"}</span>
      )}
      {row.barcode && (
        <span className="sc-inv-code">
          <span>{t("Barcode")}</span>
          <bdi dir="ltr" className="sc-inv-code-value">
            {row.barcode}
          </bdi>
        </span>
      )}
      {levels && (
        <button
          type="button"
          onClick={() => onLevel(row)}
          aria-label={`${ar ? "حدود المخزون" : "Stock levels"}: ${label}`}
          className="sc-inv-level"
        >
          {level
            ? `${ar ? "أدنى" : "Min"} ${level.min ?? "—"} · ${ar ? "أعلى" : "Max"} ${level.max ?? "—"}`
            : ar
              ? "تحديد حد أدنى/أعلى"
              : "Set min / max"}
        </button>
      )}
      {aboveMax && (
        <span className="sc-inv-limit is-below">{ar ? "فوق الحد الأعلى" : "Above maximum"}</span>
      )}
      <span className="sc-inv-movement">
        {row.lastMovementAt && delta !== null ? (
          <>
            <span>{ar ? "آخر حركة" : "Last movement"}</span>
            <span
              className={`sc-inv-delta is-${delta > 0 ? "up" : delta < 0 ? "down" : "flat"}`}
              dir="ltr"
            >
              {delta > 0 ? `+${delta}` : delta}
            </span>
            <time dateTime={row.lastMovementAt} title={formatDateTime(row.lastMovementAt, lang)}>
              {formatShortTime(row.lastMovementAt, lang)}
            </time>
          </>
        ) : movementLoading ? (
          t("Loading…")
        ) : ar ? (
          "لا حركات بعد"
        ) : (
          "No movements yet"
        )}
        <button
          type="button"
          onClick={() => onHistory(row)}
          aria-label={`View inventory history for ${label}`}
          className="sc-inv-history"
        >
          {ar ? "كل الحركات" : "View all movements"}
        </button>
      </span>
    </div>
  );
}

/** "3 variants"; Arabic uses a label: count form that needs no plural rules. */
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

/** Grouped presentation only; stock writes remain scoped to the original variant ID. */
export default function InventoryGroupedList(props: Props) {
  const { rows, ...actions } = props;
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { threshold, levels } = actions;
  const groups = useMemo(() => groupInventoryRows(rows, threshold), [rows, threshold]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  return (
    <div className="sc-inv-list">
      {groups.map((group) => {
        const isOpen = expanded[group.productId] ?? false;
        const sectionId = `inventory-product-${group.productId}`;
        // One variant: the product row is the variant row, so its stock is shown once.
        const single =
          props.completeGroups && group.variants.length === 1 ? group.variants[0] : null;
        const kind =
          [group.brand, group.category].filter(Boolean).join(" · ") || t("Uncategorized");
        const allOut = group.trackedCount > 0 && group.outCount === group.trackedCount;
        const facts = single
          ? [
              isPlaceholderTitle(single.variantTitle) ? "" : single.variantTitle,
              visibleOptions(single),
              single.sku,
            ].filter(Boolean)
          : [variantCountLabel(group.variants.length, props.completeGroups, lang, t)];
        return (
          <section
            key={group.productId}
            className={`sc-inv-group${isOpen ? " is-open" : ""}${allOut ? " is-out" : ""}`}
          >
            <div className="sc-inv-group-head">
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={isOpen ? sectionId : undefined}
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
                  <span className="sc-inv-group-name">
                    <bdi>{group.productName}</bdi>
                  </span>
                  <span className="sc-inv-group-meta">
                    <bdi className="sc-inv-kind">{kind}</bdi>
                    {facts.map((fact) => (
                      <bdi key={fact}>{fact}</bdi>
                    ))}
                  </span>
                </span>
              </button>
              {single ? (
                <>
                  <StockState row={single} threshold={threshold} levels={levels} />
                  <StockControls {...actions} row={single} withEdit />
                </>
              ) : (
                <>
                  <span className="sc-inv-state">
                    {group.outCount > 0 && (
                      <span className={`sc-inv-status ${TONES.out}`}>
                        {ar ? `نافد: ${group.outCount}` : `${group.outCount} out of stock`}
                      </span>
                    )}
                    {group.lowCount > 0 && (
                      <span className={`sc-inv-status ${TONES.low}`}>
                        {ar ? `منخفض: ${group.lowCount}` : `${group.lowCount} low`}
                      </span>
                    )}
                  </span>
                  <div className="sc-inv-controls">
                    <span className="sc-inv-group-total">
                      <span className="sc-inv-group-total-value">
                        {group.trackedCount ? group.visibleTrackedUnits : "—"}
                      </span>
                      <span className="sc-inv-group-total-label">
                        {t(props.completeGroups ? "On hand" : "On hand · this page")}
                      </span>
                    </span>
                    <Link
                      href={`/dashboard/products/${group.productId}`}
                      className="sc-inv-icon-button sc-inv-more"
                      aria-label={`${t("Edit product")}: ${group.productName}`}
                      title={t("Edit product")}
                    >
                      <Pencil className="size-4" />
                    </Link>
                  </div>
                </>
              )}
            </div>
            {isOpen && (
              <div
                id={sectionId}
                role="region"
                aria-label={`${group.productName} · ${t("Variants")}`}
                className="sc-inv-variants"
              >
                {single ? (
                  <VariantDetails {...actions} row={single} />
                ) : (
                  group.variants.map((row) => (
                    <div
                      key={row.variantId}
                      className={`sc-inv-variant${row.trackInventory && row.stock <= 0 ? " is-out" : ""}`}
                    >
                      <div className="sc-inv-variant-info">
                        <span className="sc-inv-variant-name">
                          <bdi>
                            {isPlaceholderTitle(row.variantTitle)
                              ? ar
                                ? "افتراضي"
                                : t("Default")
                              : row.variantTitle}
                          </bdi>
                        </span>
                        {visibleOptions(row) && (
                          <span className="sc-inv-variant-options">{visibleOptions(row)}</span>
                        )}
                      </div>
                      <StockState row={row} threshold={threshold} levels={levels} />
                      <StockControls {...actions} row={row} />
                      <VariantDetails {...actions} row={row} />
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
