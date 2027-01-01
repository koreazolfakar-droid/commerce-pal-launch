import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ListOrdered,
  Loader2,
  Plus,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import CollectionLoadError from "./CollectionLoadError";
import CollectionPager from "./CollectionPager";
import CollectionProductPicker from "./CollectionProductPicker";
import CollectionProductSummary from "./CollectionProductRow";
import CollectionSkeleton from "./CollectionSkeleton";
import { focusRowAction } from "./focusRow";
import { useCollectionProductPage } from "./useCollectionProductPage";
import { useCollectionText } from "./useCollectionText";
import { useProductText } from "./useProductText";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import {
  addCollectionProducts,
  moveCollectionProduct,
  removeCollectionProducts,
  saveDashboardCollectionProducts,
  type CollectionProduct,
  type CollectionProductTarget,
  type CollectionProductsChange,
} from "@/dashboard/data/collections";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useDebouncedValue } from "@/dashboard/hooks/useDebouncedValue";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { joinChanges, pageFromOrder } from "@/dashboard/lib/collectionEdits";
import { collectionErrorCode } from "@/dashboard/lib/collectionErrors";
import { toast } from "@/dashboard/lib/toast";

const PAGE = 25;
type Move = {
  product: CollectionProduct;
  target: CollectionProductTarget;
  place: number;
  /** What was pressed, to keep the keyboard focus on it. */
  action: "up" | "down" | "menu";
};

/**
 * The products of one collection. Every change is one small request that names
 * only the products it is about, so a page that shows 25 of 600 products can
 * never remove the other 575.
 */
export default function CollectionProducts({
  collectionId,
  collectionName,
  count,
  picking,
  onPicking,
  onCount,
}: {
  collectionId: string;
  collectionName: string;
  count: number;
  picking: boolean;
  onPicking: (open: boolean) => void;
  onCount: (count: number) => void;
}) {
  const { t, tr, message, products: productCount } = useCollectionText();
  const text = useProductText();
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [undo, setUndo] = useState<CollectionProductsChange | null>(null);
  const [placing, setPlacing] = useState<CollectionProduct | null>(null);
  const lock = useRef(false);
  // Moves that wait for the one being saved. Null when no move is being saved.
  const moves = useRef<Move[] | null>(null);
  const [moving, setMoving] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfter = useRef<{ id: string; action: Move["action"] } | { row: number } | null>(null);
  const term = useDebouncedValue(search.trim());
  const { page, showPage, loading, error, reload } = useCollectionProductPage(collectionId, {
    membership: "in",
    search: term,
    offset,
    limit: PAGE,
  });
  useDashboardUnsavedChanges(saving);

  const items = page?.items ?? [];
  const searching = Boolean(term);
  const total = page?.total ?? 0;

  // The last product of the last page was removed: show the page before it.
  useEffect(() => {
    if (page && !page.items.length && page.total > 0 && offset > 0) {
      setOffset(Math.floor((page.total - 1) / PAGE) * PAGE);
    }
  }, [page, offset]);

  useEffect(() => {
    if (page && !term) onCount(page.total);
    // Only a new answer counts, not a new callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, term]);

  // A row that moves or goes away drops the keyboard focus: give it to the same
  // button of that row, or to the row that took its place.
  const restoreFocus = () => {
    const target = focusAfter.current;
    if (!target || (document.activeElement && document.activeElement !== document.body)) return;
    focusAfter.current = null;
    const rows = list.current?.querySelectorAll<HTMLElement>("[data-product]") ?? [];
    const moved =
      "id" in target
        ? focusRowAction(
            list.current?.querySelector(`[data-product="${target.id}"]`),
            target.action,
          )
        : focusRowAction(rows[Math.min(target.row, rows.length - 1)], "remove");
    if (!moved) heading.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    // "Remove" is off until the new list is there.
    if (focusAfter.current && "row" in focusAfter.current && (saving || loading)) return;
    restoreFocus();
  }, [page, saving, loading]);

  const run = async (
    send: () => Promise<CollectionProductsChange>,
    done: string | (() => string),
    undoable = true,
  ) => {
    if (lock.current) return null;
    lock.current = true;
    setSaving(true);
    setUndo(null);
    try {
      const change = await send();
      onCount(change.ids.length);
      const reversible = undoable && change.changed ? change : null;
      setUndo(reversible);
      toast.success(
        typeof done === "string" ? done : done(),
        reversible
          ? { action: { label: t("Undo"), onClick: () => void revert(reversible) }, duration: 8000 }
          : undefined,
      );
      return change;
    } catch (cause) {
      // Never leave a guess on screen: read what the database has now.
      const current = await reload();
      const lost = collectionErrorCode(cause) === "unconfirmed";
      toast.error(
        lost
          ? current
            ? "The connection was lost before the server answered. The list shows what is saved now. Check it before you try again."
            : "The connection was lost before the server answered. Load the list again to see what was saved."
          : cause instanceof Error
            ? cause.message
            : "Products update failed.",
      );
      return null;
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };

  const revert = async (change: CollectionProductsChange) => {
    const undone = await run(
      () => saveDashboardCollectionProducts(collectionId, change.previousIds, change.ids),
      tr("Change undone.", "تم التراجع عن التعديل."),
      false,
    );
    if (undone) await reload();
  };

  /**
   * The row moves on screen at once, and a press while the last one is still being
   * saved waits for its turn: on a slow connection no press may be lost.
   */
  const move = (next: Move) => {
    if (lock.current && !moves.current) return;
    const index = next.place - 1 - offset;
    if (page && !searching && index >= 0 && index < items.length) {
      const rows = items.filter((item) => item.id !== next.product.id);
      rows.splice(index, 0, next.product);
      focusAfter.current = { id: next.product.id, action: next.action };
      showPage({
        ...page,
        items: rows.map((item, row) => ({ ...item, position: offset + row + 1 })),
      });
    }
    if (!moves.current) {
      moves.current = [next];
      void saveMoves();
    } else if (moves.current.at(-1)?.product.id === next.product.id) {
      // Only the last place counts: the steps in between need no request.
      moves.current[moves.current.length - 1] = next;
    } else moves.current.push(next);
  };

  const saveMoves = async () => {
    const waiting = moves.current;
    if (!waiting?.length) return;
    let last = waiting[0];
    setMoving(true);
    const change = await run(
      async () => {
        let all: CollectionProductsChange | null = null;
        try {
          for (let next = waiting.shift(); next; next = waiting.shift()) {
            last = next;
            const saved = await moveCollectionProduct(collectionId, next.product.id, next.target);
            all = joinChanges(all, saved);
          }
        } finally {
          // After a failure the presses that still wait are dropped, not guessed.
          moves.current = null;
        }
        return all!;
      },
      () =>
        tr(
          `${text.name(last.product)} is now number ${last.place}.`,
          `صار ترتيب ⁨${text.name(last.product)}⁩ رقم ${last.place}.`,
        ),
    );
    setMoving(false);
    if (!change) return;
    const settled = searching ? null : pageFromOrder(change.ids, { offset, limit: PAGE }, items);
    focusAfter.current = { id: last.product.id, action: last.action };
    if (!settled || !showPage({ items: settled, total: change.ids.length })) await reload();
  };

  const step = (product: CollectionProduct, row: number, direction: -1 | 1) => {
    if (searching || !product.position) return;
    const place = product.position + direction;
    if (place < 1 || place > total) return;
    // Next to the neighbour staff see, so a colleague's change cannot shift the place.
    const neighbour = items[row + direction];
    const target: CollectionProductTarget = !neighbour
      ? { position: place }
      : direction < 0
        ? { before: neighbour.id }
        : { after: neighbour.id };
    move({ product, target, place, action: direction < 0 ? "up" : "down" });
  };

  const remove = async (ids: string[]) => {
    const [only] = ids;
    const single = ids.length === 1 && items.find((item) => item.id === only);
    const change = await run(
      () => removeCollectionProducts(collectionId, ids),
      single
        ? tr(
            `${text.name(single)} was removed from the collection.`,
            `أُزيل ⁨${text.name(single)}⁩ من المجموعة.`,
          )
        : tr(
            `${productCount(ids.length)} removed from the collection.`,
            `أُزيل من المجموعة: ${productCount(ids.length)}.`,
          ),
    );
    focusAfter.current = { row: items.findIndex((item) => ids.includes(item.id)) };
    if (!change) {
      window.requestAnimationFrame(restoreFocus);
      return;
    }
    setSelected((current) => current.filter((id) => !ids.includes(id)));
    await reload();
  };

  const add = async (ids: string[]) => {
    const change = await run(
      () => addCollectionProducts(collectionId, ids),
      tr(
        `${productCount(ids.length)} added to the collection.`,
        `أُضيف إلى المجموعة: ${productCount(ids.length)}.`,
      ),
    );
    if (!change) return false;
    void reload();
    return true;
  };

  /** Phones have no arrows in the row: the same steps are in its menu. */
  const stepsInMenu = useMediaQuery("(max-width: 1023px)");
  const pageSelected = items.length > 0 && items.every((item) => selected.includes(item.id));
  const reorderHint = searching
    ? tr("Clear the search to move products one step", "امسح البحث لتحريك المنتجات خطوة")
    : "";

  return (
    <section className="sc-box sc-col-products" aria-labelledby="collection-products">
      <div className="sc-col-products-head">
        <div className="min-w-0">
          <h2 id="collection-products" ref={heading} tabIndex={-1}>
            {t("Products in collection")}
          </h2>
          <p className="sc-muted">
            {tr(
              "The order here is the order in the store. Changes to this list are saved right away.",
              "الترتيب هنا هو الترتيب في المتجر. تُحفظ تعديلات هذه القائمة فوراً.",
            )}
          </p>
        </div>
        <div className="sc-col-products-actions">
          <span className="sc-col-save-state" data-saving={saving}>
            {saving ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                {t("Saving...")}
              </>
            ) : undo ? (
              <>
                {tr("Saved", "تم الحفظ")}
                <button type="button" className="sc-btn" onClick={() => void revert(undo)}>
                  <Undo2 className="rtl:-scale-x-100" aria-hidden="true" /> {t("Undo")}
                </button>
              </>
            ) : null}
          </span>
          <button
            type="button"
            className="sc-btn is-primary dashboard-button-primary"
            disabled={saving}
            onClick={() => onPicking(true)}
          >
            <Plus aria-hidden="true" /> {t("Add products")}
          </button>
        </div>
      </div>
      {count || search ? (
        <div className="sc-col-products-tools">
          <label className="sc-search">
            <span className="sr-only">
              {tr("Search the products of this collection", "البحث في منتجات هذه المجموعة")}
            </span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setOffset(0);
              }}
              placeholder={tr("Title, SKU or barcode", "الاسم أو SKU أو الباركود")}
              aria-label={tr(
                "Search the products of this collection",
                "البحث في منتجات هذه المجموعة",
              )}
            />
          </label>
          <label className="sc-col-check">
            <input
              type="checkbox"
              className="sc-check"
              checked={pageSelected}
              disabled={!items.length || saving}
              onChange={() => {
                const ids = items.map((item) => item.id);
                setSelected((current) =>
                  pageSelected
                    ? current.filter((id) => !ids.includes(id))
                    : [...new Set([...current, ...ids])],
                );
              }}
            />
            {tr("Select this page", "تحديد هذه الصفحة")}
          </label>
          {selected.length ? (
            <span className="sc-col-bulk">
              <span role="status">
                {tr(`${selected.length} selected`, `المحدد: ${selected.length}`)}
              </span>
              <button
                type="button"
                className="sc-btn is-danger"
                disabled={saving}
                onClick={() => void remove(selected)}
              >
                <Trash2 aria-hidden="true" />
                {tr("Remove from collection", "إزالة من المجموعة")}
              </button>
              <button
                type="button"
                className="sc-link"
                disabled={saving}
                onClick={() => setSelected([])}
              >
                {tr("Clear selection", "مسح التحديد")}
              </button>
            </span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <CollectionLoadError
          message={message(error instanceof Error ? error.message : String(error))}
          busy={loading}
          onRetry={() => void reload()}
        />
      ) : null}
      {!page && !error ? (
        <CollectionSkeleton label={tr("Loading products", "جارٍ تحميل المنتجات")} rows={5} />
      ) : null}

      {items.length ? (
        <ol ref={list} className="sc-col-rows" aria-busy={saving || loading} start={offset + 1}>
          {items.map((product, row) => {
            const name = text.name(product);
            const place = product.position ?? offset + row + 1;
            const blocked = saving || loading;
            const stepBlocked = loading || (saving && !moving) || searching;
            const upBlocked = stepBlocked || place === 1;
            const downBlocked = stepBlocked || place === total;
            return (
              <li
                key={product.id}
                data-product={product.id}
                className="sc-col-row"
                data-selected={selected.includes(product.id) || undefined}
              >
                <input
                  type="checkbox"
                  className="sc-check sc-col-row-check"
                  aria-label={tr(`Select ${name}`, `تحديد ${name}`)}
                  checked={selected.includes(product.id)}
                  disabled={saving}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, product.id]
                        : current.filter((id) => id !== product.id),
                    )
                  }
                />
                <span className="sc-col-row-place">
                  <span className="sr-only">{t("Position")} </span>
                  <bdi>{place}</bdi>
                </span>
                <CollectionProductSummary product={product} linked />
                <span className="sc-col-row-actions">
                  <button
                    type="button"
                    data-action="up"
                    aria-disabled={upBlocked}
                    onClick={() => (upBlocked ? undefined : step(product, row, -1))}
                    aria-label={`${t("Move up")}: ${name}`}
                    title={reorderHint || t("Move up")}
                    className="sc-btn is-icon is-ghost"
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-action="down"
                    aria-disabled={downBlocked}
                    onClick={() => (downBlocked ? undefined : step(product, row, 1))}
                    aria-label={`${t("Move down")}: ${name}`}
                    title={reorderHint || t("Move down")}
                    className="sc-btn is-icon is-ghost"
                  >
                    <ArrowDown aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-action="remove"
                    onClick={() => void remove([product.id])}
                    aria-label={`${t("Remove")}: ${name}`}
                    title={tr("Remove from collection", "إزالة من المجموعة")}
                    disabled={blocked}
                    className="sc-btn is-icon is-ghost"
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                  <MoreMenu
                    label={`${tr("More actions", "إجراءات أخرى")}: ${name}`}
                    triggerClassName="sc-btn is-icon is-ghost"
                    items={[
                      stepsInMenu && {
                        key: "up",
                        label: t("Move up"),
                        icon: ArrowUp,
                        disabled: upBlocked,
                        title: reorderHint || undefined,
                        onSelect: () => step(product, row, -1),
                      },
                      stepsInMenu && {
                        key: "down",
                        label: t("Move down"),
                        icon: ArrowDown,
                        disabled: downBlocked,
                        title: reorderHint || undefined,
                        onSelect: () => step(product, row, 1),
                      },
                      {
                        key: "place",
                        label: tr("Move to position…", "نقل إلى ترتيب…"),
                        icon: ListOrdered,
                        disabled: blocked,
                        onSelect: () => setPlacing(product),
                      },
                      {
                        key: "top",
                        label: tr("Move to the top", "نقل إلى الأول"),
                        icon: ArrowUpToLine,
                        disabled: blocked || place === 1,
                        onSelect: () =>
                          move({ product, target: { position: 1 }, place: 1, action: "menu" }),
                      },
                      {
                        key: "end",
                        label: tr("Move to the end", "نقل إلى الأخير"),
                        icon: ArrowDownToLine,
                        disabled: blocked || place === count,
                        onSelect: () =>
                          move({
                            product,
                            target: { position: count },
                            place: count,
                            action: "menu",
                          }),
                      },
                      stepsInMenu && {
                        key: "remove",
                        label: tr("Remove from collection", "إزالة من المجموعة"),
                        icon: Trash2,
                        danger: true,
                        disabled: blocked,
                        onSelect: () => void remove([product.id]),
                      },
                    ]}
                  />
                </span>
              </li>
            );
          })}
        </ol>
      ) : page && !error && !loading ? (
        <div className="sc-empty sc-catalog-empty">
          {searching ? (
            <>
              <p>
                {tr(
                  "No product in this collection matches.",
                  "لا يوجد منتج مطابق في هذه المجموعة.",
                )}
              </p>
              <button type="button" className="sc-btn is-tall" onClick={() => setSearch("")}>
                {tr("Clear search", "مسح البحث")}
              </button>
            </>
          ) : (
            <div>
              <p className="sc-col-empty-title">{t("No products in this collection.")}</p>
              <p>
                {tr(
                  "Shoppers see an empty page until you add products.",
                  "يرى الزبائن صفحة فارغة إلى أن تضيف منتجات.",
                )}
              </p>
            </div>
          )}
        </div>
      ) : null}
      {page && !error ? (
        <CollectionPager
          offset={offset}
          shown={items.length}
          total={total}
          limit={PAGE}
          busy={loading || saving}
          onOffset={setOffset}
        />
      ) : null}

      {picking ? (
        <CollectionProductPicker
          collectionId={collectionId}
          collectionName={collectionName}
          onAdd={add}
          onClose={() => onPicking(false)}
        />
      ) : null}
      {placing ? (
        <PlaceDialog
          name={text.name(placing)}
          place={placing.position ?? 1}
          count={count}
          onClose={() => setPlacing(null)}
          onPlace={(place) => {
            setPlacing(null);
            if (place !== placing.position) {
              move({ product: placing, target: { position: place }, place, action: "menu" });
            }
          }}
        />
      ) : null}
    </section>
  );
}

function PlaceDialog({
  name,
  place,
  count,
  onPlace,
  onClose,
}: {
  name: string;
  place: number;
  count: number;
  onPlace: (place: number) => void;
  onClose: () => void;
}) {
  const { t, tr } = useCollectionText();
  const [value, setValue] = useState(String(place));
  const number = Number(value);
  const valid = Number.isInteger(number) && number >= 1 && number <= count;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) onPlace(number);
  };
  const formId = useId();
  return (
    <Dialog
      title={tr("Move to position", "نقل إلى ترتيب")}
      subtitle={<bdi>{name}</bdi>}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            className="sc-btn is-tall is-primary"
            disabled={!valid}
          >
            {tr("Move product", "نقل المنتج")}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="sc-col-field">
        <label htmlFor="collection-place" className="sc-col-label">
          {tr(`New position, from 1 to ${count}`, `الترتيب الجديد، من 1 إلى ${count}`)}
        </label>
        <input
          id="collection-place"
          type="number"
          inputMode="numeric"
          autoFocus
          min={1}
          max={count}
          value={value}
          aria-invalid={!valid}
          onChange={(event) => setValue(event.target.value)}
          onFocus={(event) => event.target.select()}
          className="sc-col-input"
        />
      </form>
    </Dialog>
  );
}
