import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ListOrdered,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import CollectionPager from "./CollectionPager";
import CollectionProductPicker from "./CollectionProductPicker";
import CollectionProductSummary from "./CollectionProductRow";
import { useCollectionProductPage } from "./useCollectionProductPage";
import { useCollectionText } from "./useCollectionText";
import { useProductText } from "./useProductText";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import DashboardModal from "@/dashboard/components/DashboardModal";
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
import { pageFromOrder } from "@/dashboard/lib/collectionEdits";
import { collectionErrorCode } from "@/dashboard/lib/collectionErrors";
import { toast } from "@/dashboard/lib/toast";

const PAGE = 25;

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
  const list = useRef<HTMLOListElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfter = useRef<{ id: string; action: "up" | "down" } | { row: number } | null>(null);
  const term = useDebouncedValue(search.trim());
  const { page, setPage, loading, error, reload } = useCollectionProductPage(collectionId, {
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
    const button =
      "id" in target
        ? list.current?.querySelector<HTMLElement>(
            `[data-product="${target.id}"] [data-action="${target.action}"]`,
          )
        : rows[Math.min(target.row, rows.length - 1)]?.querySelector<HTMLElement>(
            '[data-action="remove"]',
          );
    (button ?? heading.current)?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    // "Remove" is off until the new list is there.
    if (focusAfter.current && "row" in focusAfter.current && (saving || loading)) return;
    restoreFocus();
  }, [page, saving, loading]);

  const run = async (
    send: () => Promise<CollectionProductsChange>,
    done: string,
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
        done,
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

  const move = async (
    product: CollectionProduct,
    target: CollectionProductTarget,
    place: number,
    action?: "up" | "down",
  ) => {
    if (lock.current) return;
    const before = page;
    const next = items.filter((item) => item.id !== product.id);
    const index = place - 1 - offset;
    if (before && !searching && index >= 0 && index < items.length) {
      next.splice(index, 0, product);
      if (action) focusAfter.current = { id: product.id, action };
      setPage({
        ...before,
        items: next.map((item, row) => ({ ...item, position: offset + row + 1 })),
      });
    }
    const change = await run(
      () => moveCollectionProduct(collectionId, product.id, target),
      tr(
        `${text.name(product)} is now number ${place}.`,
        `صار ترتيب ⁨${text.name(product)}⁩ رقم ${place}.`,
      ),
    );
    if (!change) return;
    const settled = searching ? null : pageFromOrder(change.ids, { offset, limit: PAGE }, next);
    if (before && settled) {
      if (action) focusAfter.current = { id: product.id, action };
      setPage({ items: settled, total: change.ids.length });
    } else await reload();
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
    void move(product, target, place, direction < 0 ? "up" : "down");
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

  const pageSelected = items.length > 0 && items.every((item) => selected.includes(item.id));
  const reorderHint = searching
    ? tr("Clear the search to move products one step", "امسح البحث لتحريك المنتجات خطوة")
    : "";

  return (
    <section className="sc-list-panel sc-col-products" aria-labelledby="collection-products">
      <div className="sc-col-products-head">
        <div className="min-w-0">
          <h2
            id="collection-products"
            ref={heading}
            tabIndex={-1}
            className="sc-catalog-card-title"
          >
            {t("Products in collection")}
          </h2>
          <p className="sc-catalog-card-sub">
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
                <button
                  type="button"
                  className="sc-catalog-button"
                  onClick={() => void revert(undo)}
                >
                  <Undo2 className="size-3.5 rtl:-scale-x-100" aria-hidden="true" /> {t("Undo")}
                </button>
              </>
            ) : null}
          </span>
          <button
            type="button"
            className="dashboard-button dashboard-button-primary"
            disabled={saving}
            onClick={() => onPicking(true)}
          >
            <Plus className="size-4" aria-hidden="true" /> {t("Add products")}
          </button>
        </div>
      </div>
      {count || search ? (
        <div className="sc-col-products-tools">
          <label className="sc-list-search">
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
              className="sc-list-control"
            />
          </label>
          <label className="sc-col-check">
            <input
              type="checkbox"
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
                className="sc-catalog-button is-danger"
                disabled={saving}
                onClick={() => void remove(selected)}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {tr("Remove from collection", "إزالة من المجموعة")}
              </button>
              <button
                type="button"
                className="sc-list-text-button"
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
        <DashboardLoadError
          message={message(error instanceof Error ? error.message : String(error))}
          busy={loading}
          onRetry={() => void reload()}
        />
      ) : null}
      {!page && !error ? (
        <div
          role="status"
          aria-label={tr("Loading products", "جارٍ تحميل المنتجات")}
          className="sc-catalog-skeleton"
        >
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="sc-catalog-skeleton-row">
              <span className="sc-catalog-skeleton-thumb" />
              <span className="sc-catalog-skeleton-line" />
            </div>
          ))}
        </div>
      ) : null}

      {items.length ? (
        <ol ref={list} className="sc-col-rows" aria-busy={saving || loading} start={offset + 1}>
          {items.map((product, row) => {
            const name = text.name(product);
            const place = product.position ?? offset + row + 1;
            const blocked = saving || loading;
            const upBlocked = blocked || searching || place === 1;
            const downBlocked = blocked || searching || place === total;
            return (
              <li key={product.id} data-product={product.id} className="sc-col-row">
                <input
                  type="checkbox"
                  className="sc-col-row-check"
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
                    className="sc-catalog-icon-button"
                  >
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-action="down"
                    aria-disabled={downBlocked}
                    onClick={() => (downBlocked ? undefined : step(product, row, 1))}
                    aria-label={`${t("Move down")}: ${name}`}
                    title={reorderHint || t("Move down")}
                    className="sc-catalog-icon-button"
                  >
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-action="remove"
                    onClick={() => void remove([product.id])}
                    aria-label={`${t("Remove")}: ${name}`}
                    title={tr("Remove from collection", "إزالة من المجموعة")}
                    disabled={blocked}
                    className="sc-catalog-icon-button is-danger"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                  <DropdownMenu modal={false} dir={tr("ltr", "rtl") as "ltr" | "rtl"}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        disabled={blocked}
                        aria-label={`${tr("More actions", "إجراءات أخرى")}: ${name}`}
                        title={tr("More actions", "إجراءات أخرى")}
                        className="sc-catalog-icon-button"
                      >
                        <MoreHorizontal className="size-4" aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="sc-col-menu">
                      <DropdownMenuItem onSelect={() => setPlacing(product)}>
                        <ListOrdered aria-hidden="true" />
                        {tr("Move to position…", "نقل إلى ترتيب…")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={place === 1}
                        onSelect={() => void move(product, { position: 1 }, 1)}
                      >
                        <ArrowUpToLine aria-hidden="true" />
                        {tr("Move to the top", "نقل إلى الأول")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={place === count}
                        onSelect={() => void move(product, { position: count }, count)}
                      >
                        <ArrowDownToLine aria-hidden="true" />
                        {tr("Move to the end", "نقل إلى الأخير")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              </li>
            );
          })}
        </ol>
      ) : page && !error && !loading ? (
        <div className="sc-catalog-empty">
          {searching ? (
            <>
              <p className="sc-catalog-empty-title">
                {tr(
                  "No product in this collection matches.",
                  "لا يوجد منتج مطابق في هذه المجموعة.",
                )}
              </p>
              <button type="button" className="sc-list-text-button" onClick={() => setSearch("")}>
                {tr("Clear search", "مسح البحث")}
              </button>
            </>
          ) : (
            <>
              <p className="sc-catalog-empty-title">{t("No products in this collection.")}</p>
              <p className="sc-catalog-empty-text">
                {tr(
                  "Shoppers see an empty page until you add products.",
                  "يرى الزبائن صفحة فارغة إلى أن تضيف منتجات.",
                )}
              </p>
            </>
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
            if (place !== placing.position) void move(placing, { position: place }, place);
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
  return (
    <DashboardModal
      title={tr("Move to position", "نقل إلى ترتيب")}
      subtitle={name}
      onClose={onClose}
    >
      <form onSubmit={submit} className="sc-catalog sc-col grid gap-4">
        <div className="sc-col-field">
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
            className="sc-catalog-input"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="dashboard-button" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            className="dashboard-button dashboard-button-primary"
            disabled={!valid}
          >
            {tr("Move product", "نقل المنتج")}
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}
