import { RecordCard } from "@/dashboard/components/orders/RecordPage";
import { PurchaseInput, PurchaseSelect } from "@/dashboard/components/purchasing/PurchaseField";
import type {
  ProcurementLocation,
  ProcurementProductOption,
  ReceivingSupplier,
} from "@/dashboard/data/receiving";
import type { useSupplierLinePrefill } from "@/dashboard/hooks/useSupplierLinePrefill";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";
import { nameDirection } from "@/dashboard/lib/orderLabels";
import {
  draftLineTotal,
  draftTotals,
  newDraftLine,
  type PurchaseOrderDraft,
  type PurchaseOrderDraftLine,
} from "@/dashboard/lib/purchaseOrderDraft";
import { Link2, Plus, X } from "lucide-react";
import { useCallback, type ReactNode } from "react";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";

type Prefill = ReturnType<typeof useSupplierLinePrefill>;

/** The fields of a purchase order, for a new one and for a draft being changed. */
export default function PurchaseOrderForm({
  draft,
  onChange,
  suppliers,
  locations,
  options,
  hintFor,
  totalLabel,
  onAddSupplier,
  linkedCount = 0,
  onAddLinked,
  after,
}: {
  draft: PurchaseOrderDraft;
  onChange: (update: (current: PurchaseOrderDraft) => PurchaseOrderDraft) => void;
  suppliers: ReceivingSupplier[];
  locations: ProcurementLocation[];
  options: ProcurementProductOption[];
  hintFor: Prefill["hintFor"];
  totalLabel: string;
  onAddSupplier?: () => void;
  /** Products linked to the chosen supplier that one press adds. */
  linkedCount?: number;
  onAddLinked?: () => void;
  after?: ReactNode;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { subtotal, total } = draftTotals(draft);
  const money = (value: number) => formatMoney(value, draft.currency);
  const set = useCallback(
    (part: Partial<PurchaseOrderDraft>) => onChange((current) => ({ ...current, ...part })),
    [onChange],
  );
  const setLine = (id: string, part: Partial<PurchaseOrderDraftLine>) =>
    onChange((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.id === id ? { ...line, ...part } : line)),
    }));
  const amount = (key: "discount" | "tax" | "shipping", label: string) => (
    <label className="sc-pu-sum-field">
      <span>{label}</span>
      <input
        className="sc-od-input"
        type="number"
        min={0}
        step="0.01"
        inputMode="decimal"
        value={draft[key]}
        onChange={(event) => set({ [key]: event.target.value })}
      />
    </label>
  );
  const words = {
    paid: ar ? "الكمية المدفوعة" : "Paid qty",
    free: ar ? "مجاني" : "Free qty",
    total: ar ? "إجمالي السطر" : "Line total",
  };

  return (
    <div className="sc-od-grid sc-pu-form">
      <div className="sc-od-col">
        <RecordCard title={ar ? "تفاصيل الأمر" : "Order details"}>
          <div className="sc-pu-fields">
            <div className="sc-pu-with-link">
              <PurchaseSelect
                label={t("Supplier")}
                value={draft.supplierId}
                dir={nameDirection(suppliers.find((row) => row.id === draft.supplierId)?.name)}
                onChange={(event) => set({ supplierId: event.target.value })}
              >
                <option value="">{t("Select supplier")}</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </PurchaseSelect>
              {onAddSupplier ? (
                <button type="button" className="sc-link" onClick={onAddSupplier}>
                  <Plus aria-hidden="true" />
                  {t("New supplier")}
                </button>
              ) : null}
            </div>
            <PurchaseInput
              label={t("PO number")}
              value={draft.poNumber}
              placeholder={t("PO-2026-001")}
              dir="ltr"
              autoComplete="off"
              onChange={(event) => set({ poNumber: event.target.value })}
            />
            <PurchaseSelect
              label={t("Store / Warehouse")}
              value={draft.locationId}
              dir={nameDirection(locations.find((row) => row.id === draft.locationId)?.name)}
              onChange={(event) => set({ locationId: event.target.value })}
            >
              <option value="">{t("Select destination")}</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name} · {location.code}
                </option>
              ))}
            </PurchaseSelect>
            <PurchaseInput
              label={t("Expected delivery")}
              type="datetime-local"
              value={draft.expectedAt}
              onChange={(event) => set({ expectedAt: event.target.value })}
            />
          </div>
        </RecordCard>

        <RecordCard
          title={ar ? "الأصناف" : "Items"}
          aside={<span className="sc-muted">{draft.lines.length}</span>}
          flush
        >
          <div className="sc-pu-lines-head" aria-hidden="true">
            <span>{t("Product / Variant")}</span>
            <span>{words.paid}</span>
            <span>{words.free}</span>
            <span>{t("Unit cost")}</span>
            <span className="is-end">{words.total}</span>
          </div>
          <ul className="sc-pu-lines">
            {draft.lines.map((line, index) => {
              const hint = hintFor(line.optionKey);
              return (
                <li key={line.id}>
                  <PurchaseSelect
                    className="is-product"
                    label={t("Product / Variant")}
                    value={line.optionKey}
                    dir={nameDirection(
                      options.find((option) => option.key === line.optionKey)?.title,
                    )}
                    onChange={(event) => setLine(line.id, { optionKey: event.target.value })}
                    hint={
                      hint ? (
                        <span data-testid="po-line-supplier-hint" className="sc-pu-hint">
                          {hint.supplierSku
                            ? `${ar ? "كود المورّد" : "Supplier code"}: ${hint.supplierSku}`
                            : ar
                              ? "مربوط بهالمورّد"
                              : "Linked to this supplier"}
                          {hint.currencyMismatch
                            ? ar
                              ? " · السعر المحفوظ بعملة تانية"
                              : " · saved cost is in another currency"
                            : ""}
                        </span>
                      ) : null
                    }
                  >
                    {options.some((option) => option.key === line.optionKey) ? null : (
                      <option value={line.optionKey}>
                        {ar ? "اختار منتج" : "Choose a product"}
                      </option>
                    )}
                    {options.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.title} {option.sku ? `· ${option.sku}` : ""} {t("· stock")}{" "}
                        {option.currentStock}
                      </option>
                    ))}
                  </PurchaseSelect>
                  <PurchaseInput
                    label={words.paid}
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={line.expectedQuantity}
                    onChange={(event) => setLine(line.id, { expectedQuantity: event.target.value })}
                  />
                  <PurchaseInput
                    label={words.free}
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={line.freeQuantity}
                    onChange={(event) => setLine(line.id, { freeQuantity: event.target.value })}
                  />
                  <PurchaseInput
                    label={t("Unit cost")}
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={line.unitCost}
                    onChange={(event) => setLine(line.id, { unitCost: event.target.value })}
                  />
                  <span className="sc-pu-line-total">
                    <span className="sc-muted">{words.total}</span>
                    <bdi dir="ltr">{money(draftLineTotal(line))}</bdi>
                  </span>
                  <button
                    type="button"
                    className="sc-btn is-icon is-ghost"
                    aria-label={ar ? `حذف السطر ${index + 1}` : `Remove PO line ${index + 1}`}
                    title={ar ? "حذف السطر" : "Remove line"}
                    onClick={() =>
                      onChange((current) => ({
                        ...current,
                        lines: current.lines.filter((item) => item.id !== line.id),
                      }))
                    }
                  >
                    <X aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          {draft.lines.length ? null : (
            <p className="sc-pu-none">
              {ar
                ? "ما في أصناف بعد. زيد سطر لتختار منتج."
                : "No items yet. Add a line to pick a product."}
            </p>
          )}
          <div className="sc-pu-lines-foot">
            <button
              type="button"
              className="sc-btn"
              disabled={!options.length}
              onClick={() =>
                onChange((current) => ({
                  ...current,
                  lines: [...current.lines, newDraftLine(options[0].key)],
                }))
              }
            >
              <Plus aria-hidden="true" />
              {t("Add line")}
            </button>
            {linkedCount && onAddLinked ? (
              <button type="button" className="sc-btn is-ghost" onClick={onAddLinked}>
                <Link2 aria-hidden="true" />
                {ar
                  ? `زيد منتجات هالمورّد (${linkedCount})`
                  : `Add this supplier's products (${linkedCount})`}
              </button>
            ) : null}
          </div>
        </RecordCard>
      </div>

      <div className="sc-od-col">
        <RecordCard title={ar ? "الملخّص" : "Summary"}>
          <div className="sc-pu-sum">
            <div>
              <span>{t("Subtotal")}</span>
              <bdi dir="ltr">{money(subtotal)}</bdi>
            </div>
            {amount("discount", t("Discount"))}
            {amount("tax", t("VAT / Tax"))}
            {amount("shipping", t("Shipping"))}
            <div className="is-total">
              <span>{totalLabel}</span>
              <bdi dir="ltr">{money(total)}</bdi>
            </div>
          </div>
        </RecordCard>
        <RecordCard title={t("Currency")}>
          <div className="sc-pu-fields">
            <PurchaseSelect
              label={t("Currency")}
              value={draft.currency}
              onChange={(event) => set({ currency: event.target.value })}
            >
              <option value="USD">{t("USD")}</option>
              <option value="LBP">{t("LBP")}</option>
              <option value="EUR">{t("EUR")}</option>
            </PurchaseSelect>
            <PurchaseInput
              label={t("Exchange rate")}
              type="number"
              min="0.000001"
              step="0.000001"
              inputMode="decimal"
              value={draft.exchangeRate}
              onChange={(event) => set({ exchangeRate: event.target.value })}
            />
          </div>
        </RecordCard>
        <RecordCard title={t("Notes")}>
          <input
            className="sc-od-input"
            aria-label={t("Notes")}
            dir="auto"
            value={draft.notes}
            placeholder={t("Optional notes")}
            onChange={(event) => set({ notes: event.target.value })}
          />
        </RecordCard>
        {after}
      </div>
    </div>
  );
}
