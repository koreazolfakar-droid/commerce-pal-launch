import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import Dialog from "@/dashboard/components/page/Dialog";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import { loadInventoryPage, type InventoryRow } from "@/dashboard/data/inventory";
import {
  loadItemSuppliers,
  type StockFlow,
  type SupplierChoice,
} from "@/dashboard/data/inventoryFlow";
import { useLanguage } from "@/dashboard/i18n";
import {
  orderFromSupplierHref,
  shownVariantName,
  STOCK_STATE_TONE,
  stockState,
  stockStateLabel,
} from "@/dashboard/lib/inventoryRows";
import { localizeMessage } from "@/dashboard/lib/toast";

const PAGE = 100;

/** Every item at or below the limit, under the supplier it is ordered from. */
export default function LowStockOrderDialog({
  threshold,
  incoming,
  onClose,
}: {
  threshold: number;
  incoming: StockFlow | null;
  onClose: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [rows, setRows] = useState<InventoryRow[] | null>(null);
  const [suppliers, setSuppliers] = useState<ReadonlyMap<string, SupplierChoice>>(new Map());
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const read = useCallback(async () => {
    const low: InventoryRow[] = [];
    for (let page = 1; ; page += 1) {
      const result = await loadInventoryPage({ onlyLow: true, threshold, page, pageSize: PAGE });
      low.push(...result.items.filter((row) => row.trackInventory && row.stock <= threshold));
      if (page * PAGE >= result.totalCount || !result.items.length) break;
    }
    const known = await loadItemSuppliers([...new Set(low.map((row) => row.productId))]).catch(
      (cause: unknown) => {
        console.warn("[dashboard-inventory] suppliers failed", cause);
        return new Map<string, SupplierChoice>();
      },
    );
    return { low: low.sort((a, b) => a.stock - b.stock), known };
  }, [threshold]);

  useEffect(() => {
    let current = true;
    setError("");
    setRows(null);
    read()
      .then(({ low, known }) => {
        if (!current) return;
        setSuppliers(known);
        setRows(low);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Unable to load inventory.");
      });
    return () => {
      current = false;
    };
  }, [read, attempt]);

  const groups = useMemo(() => {
    const bySupplier = new Map<string, { supplier?: SupplierChoice; rows: InventoryRow[] }>();
    for (const row of rows ?? []) {
      const supplier = suppliers.get(row.variantId) ?? suppliers.get(row.productId);
      const key = supplier?.id ?? "";
      const group = bySupplier.get(key) ?? { supplier, rows: [] };
      group.rows.push(row);
      bySupplier.set(key, group);
    }
    // Items without a known supplier come last.
    return [...bySupplier.values()].sort((a, b) =>
      !a.supplier ? 1 : !b.supplier ? -1 : a.supplier.name.localeCompare(b.supplier.name),
    );
  }, [rows, suppliers]);

  return (
    <Dialog
      wide
      title={ar ? "أمر شراء للناقص" : "Order what is low"}
      subtitle={
        ar
          ? `كل صنف فيه ${threshold} قطع أو أقل، تحت المورد يلي بتطلبو منو.`
          : `Every item with ${threshold} or less, under the supplier you order it from.`
      }
      onClose={onClose}
      footer={
        <>
          <Link href="/dashboard/procurement" className="sc-btn is-tall">
            {ar ? "اقتراحات إعادة الطلب" : "Reorder suggestions"}
          </Link>
          <button type="button" className="sc-btn is-tall" onClick={onClose}>
            {t("Close")}
          </button>
        </>
      }
    >
      {error ? (
        <div className="sc-notice" data-tone="bad" role="alert">
          <span className="grow">{localizeMessage(error, lang)}</span>
          <button type="button" className="sc-link" onClick={() => setAttempt((n) => n + 1)}>
            {t("Retry")}
          </button>
        </div>
      ) : !rows ? (
        <div className="sc-inv-order-wait" role="status">
          <span className="sr-only">{t("Loading…")}</span>
          {[0, 1, 2].map((item) => (
            <i key={item} className="animate-pulse" />
          ))}
        </div>
      ) : !rows.length ? (
        <p className="sc-muted py-6 text-center">
          {ar ? "ما في شي ناقص هلق." : "Nothing is low right now."}
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.supplier?.id ?? "none"} className="sc-inv-order-group">
            <h3>
              {group.supplier ? (
                <bdi>{group.supplier.name}</bdi>
              ) : ar ? (
                "بلا مورد معروف"
              ) : (
                "No known supplier"
              )}
              <span className="sc-muted"> {group.rows.length}</span>
            </h3>
            <ul>
              {group.rows.map((row) => {
                const state = stockState(row, threshold);
                const units =
                  incoming?.byVariant.get(row.variantId) ??
                  incoming?.byProduct.get(row.productId) ??
                  0;
                const version = shownVariantName(row);
                return (
                  <li key={row.variantId}>
                    <Thumb src={row.image} size={36} />
                    <span className="grow">
                      <span dir="auto" className="sc-one-line sc-strong">
                        {row.productName}
                      </span>
                      <span className="sc-sub-line">
                        <bdi>{[version, row.sku || row.brand].filter(Boolean).join(" · ")}</bdi>
                        {units ? (
                          <span className="sc-inv-order-units">
                            {ar ? `جايين ${units}` : `${units} incoming`}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <Pill tone={STOCK_STATE_TONE[state]}>
                      {stockStateLabel(state, ar)}
                      {state === "low" ? ` ${row.stock}` : ""}
                    </Pill>
                    <Link
                      href={orderFromSupplierHref(row.variantId, group.supplier?.id)}
                      className="sc-link"
                      aria-label={`${ar ? "أمر شراء" : "Purchase order"}: ${[row.productName, version].filter(Boolean).join(" — ")}`}
                    >
                      {ar ? "أمر شراء" : "Order"}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </Dialog>
  );
}
