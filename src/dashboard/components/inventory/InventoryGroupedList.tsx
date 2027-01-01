import {
  Check,
  ChevronDown,
  Copy,
  History,
  Loader2,
  Minus,
  Pencil,
  Plus,
  SlidersHorizontal,
  Truck,
} from "lucide-react";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import { useLanguage } from "@/dashboard/i18n";
import { toast } from "@/dashboard/lib/toast";
import type { InventoryRow } from "@/dashboard/data/inventory";
import type { StockFlow, SupplierChoice } from "@/dashboard/data/inventoryFlow";
import type { StockLevel } from "@/dashboard/data/receivingTerms";
import { stockLevelWarning } from "@/dashboard/lib/receivingTerms";
import { formatDateTime, formatShortTime } from "@/dashboard/lib/format";
import {
  orderFromSupplierHref,
  shownOptions,
  shownVariantName,
  STOCK_STATE_TONE,
  stockState,
  stockStateLabel,
  variantLabel,
  type StockState as State,
} from "@/dashboard/lib/inventoryRows";
import { groupInventoryRows, type InventoryProductGroup } from "./groupInventoryRows";

type Props = {
  rows: InventoryRow[];
  /** Phones and tablets: rows of a plain list instead of a table. */
  narrow: boolean;
  /** A variant is low at or below this quantity. */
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
  /** Null until they are read. */
  incoming: StockFlow | null;
  holds: StockFlow | null;
  /** Who to order from, by variant id and by product id. */
  suppliers: ReadonlyMap<string, SupplierChoice>;
  /** A category's name in the language on screen. */
  categoryName: (row: InventoryRow) => string;
};

type RowProps = Omit<Props, "rows" | "completeGroups"> & { row: InventoryRow };

/** The controls a row needs, worked out once: what is blocked and what is typed. */
function useRowState({ row, savingId, draftStocks }: RowProps) {
  const { t } = useLanguage();
  const blocked = Boolean(savingId) || !row.trackInventory;
  const pendingDraft =
    draftStocks[row.variantId] !== undefined && draftStocks[row.variantId] !== String(row.stock);
  const quickBlocked = blocked || pendingDraft;
  return { blocked, pendingDraft, quickBlocked, label: variantLabel(row, t("Default")) };
}

/** The item's own minimum, and a warning when the stock is under it. */
function MinimumNote({
  row,
  levels,
  inline,
}: Pick<RowProps, "row" | "levels"> & {
  /** After other words on one line. */
  inline?: boolean;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const min = levels?.get(row.variantId)?.min ?? null;
  if (min === null || !row.trackInventory) return null;
  const below = row.stock < min;
  return (
    <span className="sc-inv-limit" data-below={below || undefined}>
      {inline ? " · " : null}
      {below ? (ar ? "تحت الأدنى" : "Below min") : ar ? "الأدنى" : "Min"} {min}
    </span>
  );
}

function StatePill({ state, count }: { state: State; count?: number }) {
  const { lang } = useLanguage();
  return (
    <Pill tone={STOCK_STATE_TONE[state]}>
      {stockStateLabel(state, lang === "ar")}
      {count === undefined ? null : ` ${count}`}
    </Pill>
  );
}

function Stepper(props: RowProps) {
  const { row, savingId, draftStocks, onDraftChange, onCommit, onChangeBy } = props;
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { blocked, pendingDraft, quickBlocked, label } = useRowState(props);
  const value = draftStocks[row.variantId] ?? String(row.stock);
  return (
    <div
      className="sc-inv-stepper"
      role="group"
      aria-label={`${t("On hand")}: ${label}`}
      data-dirty={pendingDraft || undefined}
    >
      <button
        type="button"
        onClick={() => onChangeBy(row, -1)}
        disabled={quickBlocked || row.stock <= 0}
        aria-label={`${ar ? "إنقاص كمية" : "Decrease stock for"} ${label}`}
        className="sc-inv-step"
      >
        <Minus aria-hidden="true" />
      </button>
      <input
        value={value}
        onChange={(event) => onDraftChange(row.variantId, event.target.value)}
        onBlur={() => onCommit(row)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        disabled={blocked}
        aria-label={`${ar ? "كمية" : "Set stock for"} ${label}`}
        type="number"
        min={0}
        step={1}
        inputMode="numeric"
        dir="ltr"
        className="sc-inv-qty"
        style={{ "--digits": Math.max(2, value.length) } as React.CSSProperties}
      />
      <button
        type="button"
        onClick={() => onChangeBy(row, 1)}
        disabled={quickBlocked}
        aria-label={`${ar ? "زيادة كمية" : "Increase stock for"} ${label}`}
        className="sc-inv-step"
      >
        {savingId === row.variantId ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          <Plus aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

/** Shown while a typed quantity waits: the one place to save it by hand. */
function SaveQuantity(props: RowProps & { text?: boolean }) {
  const { row, onCommit, text } = props;
  const { lang } = useLanguage();
  const { blocked, pendingDraft, label } = useRowState(props);
  if (!pendingDraft) return null;
  const name = lang === "ar" ? "حفظ الكمية" : "Save quantity";
  return (
    <button
      type="button"
      // Keep the focus in the field, so this click is the only save.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onCommit(row)}
      disabled={blocked}
      title={text ? undefined : name}
      aria-label={`${name}: ${label}`}
      className={`sc-btn is-primary sc-inv-save${text ? "" : " is-icon"}`}
    >
      <Check aria-hidden="true" />
      {text ? name : null}
    </button>
  );
}

function RowMenu(props: RowProps & { withEdit?: boolean }) {
  const { row, onChangeBy, onHistory, levels, onLevel, withEdit } = props;
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const { quickBlocked, label } = useRowState(props);
  const ar = lang === "ar";
  return (
    <MoreMenu
      label={`${ar ? "خيارات أكثر" : "More actions"}: ${label}`}
      triggerClassName="sc-btn is-icon is-ghost sc-inv-more"
      items={[
        {
          key: "up",
          icon: Plus,
          label: t("Increase stock by five"),
          disabled: quickBlocked,
          onSelect: () => onChangeBy(row, 5),
        },
        {
          key: "down",
          icon: Minus,
          label: t("Decrease stock by five"),
          disabled: quickBlocked || row.stock < 5,
          onSelect: () => onChangeBy(row, -5),
        },
        levels
          ? {
              key: "levels",
              icon: SlidersHorizontal,
              label: ar ? "تحديد حد أدنى/أعلى" : "Set min / max",
              onSelect: () => onLevel(row),
            }
          : null,
        {
          key: "history",
          icon: History,
          label: ar ? "كل حركات المخزون" : "View all movements",
          onSelect: () => onHistory(row),
        },
        withEdit
          ? {
              key: "edit",
              icon: Pencil,
              label: t("Edit product"),
              onSelect: () => navigate(`/dashboard/products/${row.productId}`),
            }
          : null,
      ]}
    />
  );
}

function OrderLink({ row, suppliers }: Pick<RowProps, "row" | "suppliers">) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const supplier = suppliers.get(row.variantId) ?? suppliers.get(row.productId);
  const label = variantLabel(row, t("Default"));
  return (
    <Link
      href={orderFromSupplierHref(row.variantId, supplier?.id)}
      className="sc-link sc-inv-order"
      title={supplier ? `${ar ? "المورد" : "Supplier"}: ${supplier.name}` : undefined}
      aria-label={`${ar ? "اطلب من المورد" : "Order from supplier"}: ${label}`}
    >
      <Truck aria-hidden="true" />
      {ar ? "اطلب من المورد" : "Order more"}
    </Link>
  );
}

function needsOrder(row: InventoryRow, threshold: number, levels: Props["levels"]) {
  const state = stockState(row, threshold);
  const min = levels?.get(row.variantId)?.min ?? null;
  return state === "out" || state === "low" || (state === "in" && min !== null && row.stock < min);
}

/** What a row most needs: an order when it runs low, else its movements. */
function RowAction(props: RowProps) {
  const { row, threshold, levels, onHistory } = props;
  const { t, lang } = useLanguage();
  if (needsOrder(row, threshold, levels)) return <OrderLink {...props} />;
  const text = lang === "ar" ? "سجل الحركة" : "Movements";
  return (
    <button
      type="button"
      className="sc-inv-history"
      aria-label={`${text}: ${variantLabel(row, t("Default"))}`}
      onClick={() => onHistory(row)}
    >
      {text}
    </button>
  );
}

function flowUnits(flow: StockFlow, keys: { variants: InventoryRow[]; productId?: string }) {
  const units = keys.variants.reduce(
    (sum, row) => sum + (flow.byVariant.get(row.variantId) ?? 0),
    0,
  );
  return units + (keys.productId ? (flow.byProduct.get(keys.productId) ?? 0) : 0);
}

/** Units on their way (+4) or held by orders (1); a dash when there are none. */
function FlowUnits({
  flow,
  kind,
  variants,
  productId,
}: {
  flow: StockFlow | null;
  kind: "incoming" | "held";
  variants: InventoryRow[];
  /** Also count the lines saved for the product without a variant. */
  productId?: string;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  if (!flow) return <span className="sc-inv-unread">…</span>;
  const units = flowUnits(flow, { variants, productId });
  if (!units) return <>—</>;
  const orders = [
    ...new Set(
      [...variants.map((row) => row.variantId), productId ?? ""].flatMap(
        (key) => flow.sources.get(key) ?? [],
      ),
    ),
  ];
  const hint =
    kind === "incoming"
      ? `${ar ? "أوامر الشراء" : "Purchase orders"}: ${orders.join(ar ? "، " : ", ")}`
      : ar
        ? "بطلبات مؤكدة لسا ما تسلّمت. مخصومة أصلًا من الكمية."
        : "In confirmed orders not delivered yet. Already taken off the quantity.";
  return (
    <bdi dir="ltr" title={hint}>
      {kind === "incoming" ? `+${units}` : units}
    </bdi>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sc-inv-fact">
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

/** Codes, stock levels and the last movement: read when a row is opened. */
function VariantDetails(props: RowProps & { single?: boolean; withEdit?: boolean }) {
  const { row, levels, onLevel, onHistory, movementLoading, narrow, single, categoryName } = props;
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { label } = useRowState(props);
  const level = levels?.get(row.variantId);
  const aboveMax =
    level &&
    row.trackInventory &&
    stockLevelWarning({ stock: row.stock, incoming: 0, min: level.min, max: level.max }) ===
      "above_max";
  const delta = row.lastMovementDelta;
  const version = [shownVariantName(row), shownOptions(row)].filter(Boolean).join(" · ");
  const productId = single ? row.productId : undefined;

  return (
    <div className="sc-inv-details">
      <Fact label={t("SKU")}>
        {row.sku ? (
          <>
            <bdi dir="ltr">{row.sku}</bdi>
            <button
              type="button"
              title={t("Copy SKU")}
              aria-label={`${t("Copy SKU")}: ${row.sku}`}
              className="sc-btn is-icon is-ghost sc-inv-copy"
              onClick={() => {
                const copy = navigator.clipboard.writeText(row.sku);
                void copy
                  .then(() => toast.success(t("SKU copied")))
                  .catch(() => toast.error(t("Unable to copy SKU")));
              }}
            >
              <Copy aria-hidden="true" />
            </button>
          </>
        ) : ar ? (
          "بلا SKU"
        ) : (
          "No SKU"
        )}
      </Fact>
      {row.barcode ? (
        <Fact label={t("Barcode")}>
          <bdi dir="ltr">{row.barcode}</bdi>
        </Fact>
      ) : null}
      {single ? (
        <Fact label={t("Category")}>
          <bdi>{categoryName(row) || t("Uncategorized")}</bdi>
        </Fact>
      ) : null}
      {single && version ? (
        <Fact label={ar ? "النسخة" : "Version"}>
          <bdi>{version}</bdi>
        </Fact>
      ) : null}
      {narrow ? (
        <>
          <Fact label={ar ? "جايين" : "Incoming"}>
            <FlowUnits
              flow={props.incoming}
              kind="incoming"
              variants={[row]}
              productId={productId}
            />
          </Fact>
          <Fact label={ar ? "محجوز بطلبات" : "In orders"}>
            <FlowUnits flow={props.holds} kind="held" variants={[row]} productId={productId} />
          </Fact>
        </>
      ) : null}
      {levels ? (
        <Fact label={ar ? "الحدود" : "Levels"}>
          <button
            type="button"
            onClick={() => onLevel(row)}
            aria-label={`${ar ? "حدود المخزون" : "Stock levels"}: ${label}`}
            className="sc-link"
          >
            {level
              ? `${ar ? "أدنى" : "Min"} ${level.min ?? "—"} · ${ar ? "أعلى" : "Max"} ${level.max ?? "—"}`
              : ar
                ? "حدّد أدنى وأعلى"
                : "Set min / max"}
          </button>
          {aboveMax ? (
            <span className="sc-inv-limit" data-below>
              {ar ? "فوق الحد الأعلى" : "Above maximum"}
            </span>
          ) : null}
        </Fact>
      ) : null}
      <Fact label={ar ? "آخر حركة" : "Last movement"}>
        {row.lastMovementAt && delta !== null ? (
          <>
            <bdi
              dir="ltr"
              className="sc-inv-delta"
              data-way={delta > 0 ? "up" : delta < 0 ? "down" : undefined}
            >
              {delta > 0 ? `+${delta}` : delta}
            </bdi>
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
          className="sc-link"
        >
          {ar ? "كل الحركات" : "View all"}
        </button>
      </Fact>
      {narrow ? (
        <div className="sc-inv-details-end">
          {needsOrder(row, props.threshold, levels) ? <OrderLink {...props} /> : null}
          <RowMenu {...props} />
        </div>
      ) : null}
    </div>
  );
}

/** "3 variants"; Arabic counts the way it is spoken. */
function variantCountLabel(
  count: number,
  completeGroups: boolean,
  lang: string,
  t: (key: string) => string,
) {
  if (!completeGroups) return `${count} ${t("Variants on this page")}`;
  if (lang === "ar")
    return count === 1
      ? "نسخة واحدة"
      : count === 2
        ? "نسختين"
        : `${count} ${count <= 10 ? "نسخ" : "نسخة"}`;
  return `${count} ${count === 1 ? "variant" : "variants"}`;
}

/** Grouped presentation only; stock writes remain scoped to the original variant ID. */
export default function InventoryGroupedList(props: Props) {
  const { rows, ...actions } = props;
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const ar = lang === "ar";
  const { threshold, narrow, categoryName } = actions;
  const groups = useMemo(() => groupInventoryRows(rows, threshold), [rows, threshold]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const toggleGroup = (id: string) =>
    setExpanded((current) => ({ ...current, [id]: !current[id] }));

  const parts = (group: InventoryProductGroup) => {
    const isOpen = expanded[group.productId] ?? false;
    // One variant: the product row is the variant row, so its stock is shown once.
    const single = props.completeGroups && group.variants.length === 1 ? group.variants[0] : null;
    const sectionId = `inventory-product-${group.productId}`;
    const count = variantCountLabel(group.variants.length, props.completeGroups, lang, t);
    const brand = group.brand || categoryName(group.variants[0]) || t("Uncategorized");
    return { isOpen, single, sectionId, count, brand };
  };

  /** The states inside a product with several versions. */
  const groupStates = (group: InventoryProductGroup) => {
    const inStock = group.trackedCount - group.lowCount - group.outCount;
    return (
      <span className="sc-inv-states">
        {group.outCount ? <StatePill state="out" count={group.outCount} /> : null}
        {group.lowCount ? <StatePill state="low" count={group.lowCount} /> : null}
        {!group.trackedCount ? (
          <StatePill state="none" />
        ) : inStock === group.trackedCount ? (
          <StatePill state="in" />
        ) : null}
      </span>
    );
  };

  const groupTotal = (group: InventoryProductGroup) => (
    <span
      className="sc-inv-total"
      title={t(props.completeGroups ? "On hand" : "On hand · this page")}
    >
      {group.trackedCount ? group.visibleTrackedUnits : "—"}
    </span>
  );

  const groupMenu = (group: InventoryProductGroup) => (
    <MoreMenu
      label={`${ar ? "خيارات أكثر" : "More actions"}: ${group.productName}`}
      triggerClassName="sc-btn is-icon is-ghost sc-inv-more"
      items={[
        {
          key: "edit",
          icon: Pencil,
          label: t("Edit product"),
          onSelect: () => navigate(`/dashboard/products/${group.productId}`),
        },
      ]}
    />
  );

  const variantName = (row: InventoryRow) => (
    <>
      <span className="sc-one-line sc-strong" dir="auto">
        {shownVariantName(row) || (ar ? "افتراضي" : t("Default"))}
      </span>
      {shownOptions(row) ? (
        <span className="sc-sub-line">
          <bdi>{shownOptions(row)}</bdi>
        </span>
      ) : null}
    </>
  );

  if (narrow)
    return (
      <ul className="sc-inv-rows">
        {groups.map((group) => {
          const { isOpen, single, sectionId, count, brand } = parts(group);
          const state = single
            ? stockState(single, threshold)
            : group.outCount
              ? "out"
              : group.lowCount
                ? "low"
                : group.trackedCount
                  ? "in"
                  : "none";
          return (
            <li key={group.productId} className="sc-inv-group" data-open={isOpen || undefined}>
              <div className="sc-inv-line">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? sectionId : undefined}
                  onClick={() => toggleGroup(group.productId)}
                  className="sc-inv-group-toggle"
                >
                  <Thumb src={group.image} size={48} />
                  <span className="grow">
                    <span dir="auto" className="sc-one-line sc-strong">
                      {group.productName}
                    </span>
                    <span className="sc-inv-state-line" data-stock={state}>
                      {single ? (
                        <>
                          <span>{stockStateLabel(state, ar)}</span>
                          <MinimumNote {...actions} row={single} inline />
                          {" · "}
                          <bdi>{single.sku || brand}</bdi>
                        </>
                      ) : (
                        <>
                          {[
                            group.outCount
                              ? ar
                                ? `نفد ${group.outCount}`
                                : `${group.outCount} out of stock`
                              : "",
                            group.lowCount
                              ? ar
                                ? `منخفض ${group.lowCount}`
                                : `${group.lowCount} low`
                              : "",
                            state === "in" || state === "none" ? stockStateLabel(state, ar) : "",
                            count,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </>
                      )}
                    </span>
                  </span>
                  {single ? null : (
                    <span className="sc-inv-group-end">
                      {groupTotal(group)}
                      <ChevronDown aria-hidden="true" />
                    </span>
                  )}
                </button>
                {single ? <Stepper {...actions} row={single} /> : null}
              </div>
              {single ? <SaveQuantity {...actions} row={single} text /> : null}
              {isOpen ? (
                <div
                  id={sectionId}
                  role="region"
                  aria-label={`${group.productName} · ${t("Variants")}`}
                  className="sc-inv-open"
                >
                  {single ? (
                    <VariantDetails {...actions} row={single} single withEdit />
                  ) : (
                    <>
                      {group.variants.map((row) => (
                        <div key={row.variantId} className="sc-inv-variant">
                          <div className="sc-inv-line">
                            <div className="grow">
                              {variantName(row)}
                              <span
                                className="sc-inv-state-line"
                                data-stock={stockState(row, threshold)}
                              >
                                <span>{stockStateLabel(stockState(row, threshold), ar)}</span>
                                <MinimumNote {...actions} row={row} inline />
                              </span>
                            </div>
                            <Stepper {...actions} row={row} />
                          </div>
                          <SaveQuantity {...actions} row={row} text />
                          <VariantDetails {...actions} row={row} />
                        </div>
                      ))}
                      <Link
                        href={`/dashboard/products/${group.productId}`}
                        className="sc-link"
                        aria-label={`${t("Edit product")}: ${group.productName}`}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        {t("Edit product")}
                      </Link>
                    </>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    );

  const cells = (row: InventoryRow, productId: string | undefined, withEdit: boolean) => (
    <>
      <td>
        <span className="sc-inv-states">
          <StatePill state={stockState(row, threshold)} />
          <MinimumNote {...actions} row={row} />
        </span>
      </td>
      <td className="sc-ink2">
        <FlowUnits flow={actions.incoming} kind="incoming" variants={[row]} productId={productId} />
      </td>
      <td className="sc-ink2">
        <FlowUnits flow={actions.holds} kind="held" variants={[row]} productId={productId} />
      </td>
      <td className="sc-inv-qty-cell">
        <span className="sc-inv-qty-wrap">
          <Stepper {...actions} row={row} />
          <SaveQuantity {...actions} row={row} />
        </span>
      </td>
      <td className="sc-inv-end-cell">
        <div>
          <RowAction {...actions} row={row} />
          <RowMenu {...actions} row={row} withEdit={withEdit} />
        </div>
      </td>
    </>
  );

  return (
    <table className="sc-table sc-inv-table">
      <thead>
        <tr>
          <th>{t("Product")}</th>
          <th>{t("Status")}</th>
          <th>{ar ? "جايين" : "Incoming"}</th>
          <th
            title={
              ar
                ? "بطلبات مؤكدة لسا ما تسلّمت. مخصومة أصلًا من الكمية."
                : "In confirmed orders not delivered yet. Already taken off the quantity."
            }
          >
            {ar ? "محجوز بطلبات" : "In orders"}
          </th>
          <th className="sc-inv-qty-cell">{ar ? "الكمية" : "Quantity"}</th>
          <th className="sc-inv-end-cell">
            <span className="sr-only">{ar ? "إجراءات" : "Actions"}</span>
          </th>
        </tr>
      </thead>
      {groups.map((group) => {
        const { isOpen, single, sectionId, count, brand } = parts(group);
        return (
          <tbody key={group.productId} className="sc-inv-group" data-open={isOpen || undefined}>
            <tr
              onClick={(event) => {
                // The empty parts of a row open it too; its controls keep their own press.
                if ((event.target as HTMLElement).closest("button, a, input, .sc-more")) return;
                toggleGroup(group.productId);
              }}
            >
              <td className="sc-inv-name-cell">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? sectionId : undefined}
                  onClick={() => toggleGroup(group.productId)}
                  className="sc-inv-group-toggle"
                >
                  <Thumb src={group.image} size={40} />
                  <span className="grow">
                    <span dir="auto" className="sc-one-line sc-strong">
                      {group.productName}
                    </span>
                    <span className="sc-sub-line">
                      <bdi dir="ltr">{[single?.sku, brand].filter(Boolean).join(" · ")}</bdi>
                      {single ? null : ` · ${count}`}
                    </span>
                  </span>
                </button>
              </td>
              {single ? (
                cells(single, group.productId, true)
              ) : (
                <>
                  <td>{groupStates(group)}</td>
                  <td className="sc-ink2">
                    <FlowUnits
                      flow={actions.incoming}
                      kind="incoming"
                      variants={group.variants}
                      productId={group.productId}
                    />
                  </td>
                  <td className="sc-ink2">
                    <FlowUnits
                      flow={actions.holds}
                      kind="held"
                      variants={group.variants}
                      productId={group.productId}
                    />
                  </td>
                  <td className="sc-inv-qty-cell">{groupTotal(group)}</td>
                  <td className="sc-inv-end-cell">
                    <div>
                      <button
                        type="button"
                        className="sc-inv-history"
                        tabIndex={-1}
                        aria-hidden="true"
                        onClick={() => toggleGroup(group.productId)}
                      >
                        {isOpen
                          ? ar
                            ? "سكّر النسخ"
                            : "Hide versions"
                          : ar
                            ? "شوف النسخ"
                            : "Show versions"}
                        <ChevronDown aria-hidden="true" />
                      </button>
                      {groupMenu(group)}
                    </div>
                  </td>
                </>
              )}
            </tr>
            {isOpen && single ? (
              <tr className="sc-inv-details-row">
                <td colSpan={6}>
                  <div
                    id={sectionId}
                    role="region"
                    aria-label={`${group.productName} · ${t("Variants")}`}
                  >
                    <VariantDetails {...actions} row={single} single />
                  </div>
                </td>
              </tr>
            ) : null}
            {isOpen && !single
              ? group.variants.map((row, index) => (
                  <Fragment key={row.variantId}>
                    <tr className="sc-inv-variant" id={index ? undefined : sectionId}>
                      <td className="sc-inv-name-cell">{variantName(row)}</td>
                      {cells(row, undefined, false)}
                    </tr>
                    <tr className="sc-inv-details-row is-variant">
                      <td colSpan={6}>
                        <VariantDetails {...actions} row={row} />
                      </td>
                    </tr>
                  </Fragment>
                ))
              : null}
          </tbody>
        );
      })}
    </table>
  );
}
