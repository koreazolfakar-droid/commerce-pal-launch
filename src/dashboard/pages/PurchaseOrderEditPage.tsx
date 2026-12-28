import { nameDirection } from "@/dashboard/lib/orderLabels";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import "@/dashboard/styles/purchase-orders.css";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { orderLineUnits } from "@/dashboard/lib/receivingTerms";
import { useLanguage } from "@/dashboard/i18n";
import { ArrowLeft, Loader2, Plus, Save, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useSupplierLinePrefill } from "@/dashboard/hooks/useSupplierLinePrefill";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import {
  deletePurchaseOrderDraft,
  loadPurchaseOrderEditData,
  updatePurchaseOrderDraft,
  type ProcurementProductOption,
  type PurchaseOrderSummary,
  type PurchaseOrderEditData,
} from "@/dashboard/data/receiving";
import PurchaseOrderStatus from "@/dashboard/components/purchasing/PurchaseOrderStatus";
import { formatMoney } from "@/dashboard/lib/format";

const EMPTY_OPTIONS: ProcurementProductOption[] = [];

type DraftLine = {
  id: string;
  optionKey: string;
  /** Units paid for; free units are typed separately and added on save. */
  expectedQuantity: string;
  freeQuantity: string;
  unitCost: string;
};

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="sc-po-field-label">{children}</span>;
}

function money(value: number, currency = "USD") {
  return formatMoney(value, currency);
}

function lineTotal(line: DraftLine) {
  const qty = Number(line.expectedQuantity || 0); // paid units only
  const cost = Number(line.unitCost || 0);
  return (Number.isFinite(qty) ? qty : 0) * (Number.isFinite(cost) ? cost : 0);
}

function optionKeyForLine(
  line: PurchaseOrderSummary["items"][number],
  options: ProcurementProductOption[],
) {
  const preferred = line.variantId ?? line.productId;
  if (options.some((option) => option.key === preferred)) return preferred;
  return (
    options.find(
      (option) => option.productId === line.productId && option.variantId === line.variantId,
    )?.key ?? ""
  );
}

export default function PurchaseOrderEditPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [editData, setEditData] = useState<PurchaseOrderEditData | null>(null);
  const [po, setPo] = useState<PurchaseOrderSummary | null>(null);
  useDashboardRecordLabel(po ? `${t("Edit")} ${po.poNumber}` : null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const requestVersion = useRef(0);
  const mutationLock = useRef(false);
  const activeId = useRef(id);
  activeId.current = id;

  const [supplierId, setSupplierId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [expectedAt, setExpectedAt] = useState("");
  const [discount, setDiscount] = useState("0");
  const [tax, setTax] = useState("0");
  const [shipping, setShipping] = useState("0");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  // Lines as saved: their cost and quantity are kept unless the product on the line changes.
  const savedLineProducts = useRef(new Map<string, string>());

  const supplierPrefill = useSupplierLinePrefill({
    enabled: Boolean(editData),
    supplierId,
    currency,
    lines,
    setLines,
    options: editData?.productOptions ?? EMPTY_OPTIONS,
    shouldPrefill: (line) => savedLineProducts.current.get(line.id) !== line.optionKey,
  });

  const load = useCallback(async () => {
    const request = ++requestVersion.current;
    setLoading(true);
    setError("");
    setPo((current) => (current?.id === id ? current : null));
    try {
      const next = await loadPurchaseOrderEditData(id);
      if (request !== requestVersion.current || activeId.current !== id) return;
      const found = next.purchaseOrder;
      if (!found) throw new Error("Purchase order was not found.");
      if (found.status !== "draft") throw new Error("Only draft purchase orders can be edited.");

      setEditData(next);
      setPo(found);
      setSupplierId(found.supplierId);
      setLocationId(
        found.locationId ?? next.locations.find((location) => location.isActive)?.id ?? "",
      );
      setPoNumber(found.poNumber);
      setCurrency(found.currency);
      setExpectedAt(found.expectedAt ? found.expectedAt.slice(0, 16) : "");
      setDiscount(String(found.discountAmount));
      setTax(String(found.taxAmount));
      setShipping(String(found.shippingAmount));
      setExchangeRate(String(found.exchangeRate));
      setNotes(found.notes ?? "");
      const loadedLines = found.items.map((line) => ({
        id: line.id,
        optionKey: optionKeyForLine(line, next.productOptions),
        expectedQuantity: String(line.expectedQuantity - line.freeQuantity),
        freeQuantity: String(line.freeQuantity),
        unitCost: String(line.unitCost),
      }));
      savedLineProducts.current = new Map(loadedLines.map((line) => [line.id, line.optionKey]));
      setLines(loadedLines);
      setError("");
    } catch (cause) {
      if (request !== requestVersion.current || activeId.current !== id) return;
      setError(cause instanceof Error ? cause.message : "Unable to load purchase order.");
    } finally {
      if (request === requestVersion.current && activeId.current === id) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    activeId.current = id;
    void load();
    return () => {
      requestVersion.current += 1;
      activeId.current = "";
    };
  }, [id, load]);

  const subtotal = useMemo(() => lines.reduce((sum, line) => sum + lineTotal(line), 0), [lines]);
  const total = useMemo(
    () => Math.max(0, subtotal - Number(discount || 0) + Number(tax || 0) + Number(shipping || 0)),
    [discount, shipping, subtotal, tax],
  );

  const save = async () => {
    if (!editData || !po || po.id !== id || loading || mutationLock.current) return;
    if (!supplierId) return toast.error("Select a supplier.");
    if (!locationId) return toast.error("Select a store / warehouse.");
    if (!poNumber.trim()) return toast.error("PO number is required.");
    if (!lines.length) return toast.error("Add at least one product.");

    mutationLock.current = true;
    setSaving(true);
    try {
      for (const [label, value] of [
        ["Discount", discount],
        ["Tax", tax],
        ["Shipping", shipping],
      ]) {
        if (!Number.isFinite(Number(value || 0)) || Number(value || 0) < 0) {
          throw new Error(`${label} must be zero or greater.`);
        }
      }
      if (
        !exchangeRate.trim() ||
        !Number.isFinite(Number(exchangeRate)) ||
        Number(exchangeRate) <= 0
      ) {
        throw new Error("Enter a positive exchange rate.");
      }
      const used = new Set<string>();
      const items = lines.map((line) => {
        const option = editData.productOptions.find((item) => item.key === line.optionKey);
        if (!option) throw new Error("Select a valid product.");
        if (used.has(option.key))
          throw new Error("The same product / variant cannot be added twice.");
        used.add(option.key);

        const units = orderLineUnits(line.expectedQuantity, line.freeQuantity);
        const unitCost = Number(line.unitCost);
        if (!units)
          throw new Error(
            lang === "ar"
              ? "اكتب كميات صحيحة: مدفوعة أو مجانية، بأعداد صحيحة."
              : "Enter whole paid or free quantities, at least one unit in total.",
          );
        if (!line.unitCost.trim() || !Number.isFinite(unitCost) || unitCost < 0)
          throw new Error("Unit cost must be zero or greater.");

        return {
          productId: option.productId,
          variantId: option.variantId,
          ...units,
          unitCost,
        };
      });

      await updatePurchaseOrderDraft({
        purchaseOrderId: po.id,
        expectedUpdatedAt: po.updatedAt,
        supplierId,
        locationId,
        poNumber,
        currency,
        expectedAt: expectedAt ? new Date(expectedAt).toISOString() : null,
        discountAmount: Number(discount || 0),
        taxAmount: Number(tax || 0),
        shippingAmount: Number(shipping || 0),
        exchangeRate: Number(exchangeRate || 1),
        notes,
        items,
      });
      if (activeId.current !== po.id) return;
      toast.success("Purchase order draft updated.");
      navigate(`/dashboard/purchase-orders/${po.id}`);
    } catch (cause) {
      if (activeId.current === po.id)
        toast.error(cause instanceof Error ? cause.message : "Purchase order update failed.");
    } finally {
      mutationLock.current = false;
      if (activeId.current) setSaving(false);
    }
  };

  const removeDraft = async () => {
    if (!po || po.id !== id || loading || mutationLock.current) return;
    if (!window.confirm(localizeMessage(`Delete draft ${po.poNumber}? This cannot be undone.`)))
      return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await deletePurchaseOrderDraft(po.id, po.updatedAt);
      if (activeId.current !== po.id) return;
      toast.success("Purchase order draft deleted.");
      navigate(dashboardListHref("/dashboard/purchase-orders"));
    } catch (cause) {
      if (activeId.current === po.id)
        toast.error(cause instanceof Error ? cause.message : "Delete failed.");
    } finally {
      mutationLock.current = false;
      if (activeId.current) setSaving(false);
    }
  };

  if (loading || (po && po.id !== id)) {
    return (
      <div className="sc-po-page" aria-busy="true">
        <div className="sc-po-state">
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
          <span>{lang === "ar" ? "جارٍ تحميل المسودة…" : "Loading draft…"}</span>
        </div>
      </div>
    );
  }

  if (error || !editData || !po) {
    return (
      <div className="sc-po-page">
        <div className="sc-po-state is-error" role="alert">
          <div className="sc-po-state-title">{t("Purchase order cannot be edited.")}</div>
          <p className="sc-po-state-text">{error}</p>
          <div className="sc-po-state-actions">
            <button type="button" onClick={() => void load()} className="sc-po-btn is-primary">
              {t("Retry")}
            </button>
            <button
              type="button"
              onClick={() => navigate(`/dashboard/purchase-orders/${id}`)}
              className="sc-po-btn"
            >
              {t("Back to PO")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const suppliers = editData.suppliers.filter((supplier) => supplier.isActive);
  const locations = editData.locations.filter((location) => location.isActive);
  const isAr = lang === "ar";

  return (
    <div className="sc-po-page">
      <header className="sc-po-header">
        <button
          type="button"
          disabled={saving}
          onClick={() => navigate(`/dashboard/purchase-orders/${po.id}`)}
          className="sc-po-back"
        >
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          {t("Back to")} {po.poNumber}
        </button>
        <div className="sc-po-heading">
          <div className="sc-po-titleline">
            <h1 className="sc-po-title">{t("Edit Purchase Order")}</h1>
            <PurchaseOrderStatus status="draft" />
          </div>
          <p className="sc-po-help">
            {t("Draft-only editing. Issued or received POs remain locked.")}
          </p>
        </div>
      </header>

      <fieldset disabled={saving} aria-busy={saving} className="sc-po-form">
        <div className="sc-po-layout">
          <div className="sc-po-main">
            <section className="sc-po-card" aria-labelledby="po-edit-details">
              <div className="sc-po-card-head">
                <h2 id="po-edit-details" className="sc-po-card-title">
                  {isAr ? "تفاصيل الطلب" : "Order details"}
                </h2>
              </div>
              <div className="sc-po-fields is-two">
                <label className="sc-po-field">
                  <FieldLabel>{t("Supplier")}</FieldLabel>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    dir={nameDirection(suppliers.find((row) => row.id === supplierId)?.name)}
                    className="sc-po-select"
                  >
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sc-po-field">
                  <FieldLabel>{t("Store / Warehouse")}</FieldLabel>
                  <select
                    value={locationId}
                    onChange={(e) => setLocationId(e.target.value)}
                    dir={nameDirection(locations.find((row) => row.id === locationId)?.name)}
                    className="sc-po-select"
                  >
                    {locations.map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.name} · {location.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sc-po-field">
                  <FieldLabel>{t("PO Number")}</FieldLabel>
                  <input
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    className="sc-po-input"
                  />
                </label>
                <label className="sc-po-field">
                  <FieldLabel>{t("Expected delivery")}</FieldLabel>
                  <input
                    type="datetime-local"
                    value={expectedAt}
                    onChange={(e) => setExpectedAt(e.target.value)}
                    className="sc-po-input"
                  />
                </label>
              </div>
            </section>

            <section className="sc-po-card" aria-labelledby="po-edit-lines">
              <div className="sc-po-card-head">
                <div>
                  <h2 id="po-edit-lines" className="sc-po-card-title">
                    {isAr ? "الأصناف" : "Items"}
                    <span className="sc-po-count">{lines.length}</span>
                  </h2>
                  <p className="sc-po-card-sub">
                    {isAr
                      ? "أدخل الكمية والتكلفة لكل سطر. تبقى المسودة قابلة للتعديل حتى إرسالها للموافقة."
                      : "Enter a quantity and cost for each line. The draft remains editable until submitted for approval."}
                  </p>
                </div>
              </div>

              <div className="sc-po-lines-head" aria-hidden="true">
                <span>{t("Product / Variant")}</span>
                <span className="is-num">{isAr ? "الكمية المدفوعة" : "Paid qty"}</span>
                <span className="is-num">{isAr ? "مجاني" : "Free qty"}</span>
                <span className="is-num">{t("Unit cost")}</span>
                <span className="is-num">{isAr ? "إجمالي السطر" : "Line total"}</span>
                <span />
              </div>

              {lines.map((line, index) => (
                <div key={line.id} className="sc-po-line">
                  <label className="sc-po-field is-product">
                    <FieldLabel>{t("Product / Variant")}</FieldLabel>
                    <select
                      dir={nameDirection(
                        editData.productOptions.find((option) => option.key === line.optionKey)
                          ?.title,
                      )}
                      value={line.optionKey}
                      onChange={(e) =>
                        setLines((current) =>
                          current.map((item) =>
                            item.id === line.id ? { ...item, optionKey: e.target.value } : item,
                          ),
                        )
                      }
                      className="sc-po-select"
                    >
                      {editData.productOptions.map((option) => (
                        <option key={option.key} value={option.key}>
                          {option.title} {option.sku ? `· ${option.sku}` : ""} {t("· stock")}{" "}
                          {option.currentStock}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const hint = supplierPrefill.hintFor(line.optionKey);
                      if (!hint) return null;
                      return (
                        <span data-testid="po-line-supplier-hint" className="sc-po-field-hint">
                          {hint.supplierSku
                            ? `${lang === "ar" ? "كود المورّد" : "Supplier code"}: ${hint.supplierSku}`
                            : lang === "ar"
                              ? "مربوط بهالمورّد"
                              : "Linked to this supplier"}
                          {hint.currencyMismatch
                            ? lang === "ar"
                              ? " · السعر المحفوظ بعملة تانية"
                              : " · saved cost is in another currency"
                            : ""}
                        </span>
                      );
                    })()}
                  </label>
                  <label className="sc-po-field">
                    <FieldLabel>{isAr ? "الكمية المدفوعة" : "Paid qty"}</FieldLabel>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={line.expectedQuantity}
                      onChange={(e) =>
                        setLines((current) =>
                          current.map((item) =>
                            item.id === line.id
                              ? { ...item, expectedQuantity: e.target.value }
                              : item,
                          ),
                        )
                      }
                      className="sc-po-input"
                    />
                  </label>
                  <label className="sc-po-field">
                    <FieldLabel>{isAr ? "مجاني" : "Free qty"}</FieldLabel>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={line.freeQuantity}
                      onChange={(e) =>
                        setLines((current) =>
                          current.map((item) =>
                            item.id === line.id ? { ...item, freeQuantity: e.target.value } : item,
                          ),
                        )
                      }
                      className="sc-po-input"
                    />
                  </label>
                  <label className="sc-po-field">
                    <FieldLabel>{t("Unit cost")}</FieldLabel>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={line.unitCost}
                      onChange={(e) =>
                        setLines((current) =>
                          current.map((item) =>
                            item.id === line.id ? { ...item, unitCost: e.target.value } : item,
                          ),
                        )
                      }
                      className="sc-po-input"
                    />
                  </label>
                  <div className="sc-po-line-total">
                    <span className="sc-po-line-total-label">
                      {isAr ? "إجمالي السطر" : "Line total"}
                    </span>
                    <span className="sc-po-num">{money(lineTotal(line), currency)}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={isAr ? `حذف السطر ${index + 1}` : `Remove line ${index + 1}`}
                    title={isAr ? "حذف السطر" : "Remove line"}
                    onClick={() =>
                      setLines((current) => current.filter((item) => item.id !== line.id))
                    }
                    className="sc-po-icon-btn"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              ))}

              {!lines.length ? (
                <p className="sc-po-empty">
                  {isAr
                    ? "لا توجد أصناف بعد. أضف سطراً لاختيار منتج."
                    : "No items yet. Add a line to pick a product."}
                </p>
              ) : null}

              <div className="sc-po-lines-foot">
                <button
                  type="button"
                  onClick={() => {
                    const option = editData.productOptions[0];
                    if (!option) return;
                    setLines((current) => [
                      ...current,
                      {
                        id: crypto.randomUUID(),
                        optionKey: option.key,
                        expectedQuantity: "1",
                        freeQuantity: "0",
                        unitCost: "0",
                      },
                    ]);
                  }}
                  className="sc-po-btn"
                >
                  <Plus className="size-4" aria-hidden="true" /> {t("Add line")}
                </button>
              </div>
            </section>

            <section className="sc-po-card" aria-labelledby="po-edit-notes">
              <div className="sc-po-card-head">
                <h2 id="po-edit-notes" className="sc-po-card-title">
                  {t("Notes")}
                </h2>
              </div>
              <div className="sc-po-fields">
                <label className="sc-po-field">
                  <span className="sr-only">{t("Notes")}</span>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="sc-po-input"
                  />
                </label>
              </div>
            </section>
          </div>

          <aside className="sc-po-side">
            <section className="sc-po-card" aria-labelledby="po-edit-currency">
              <div className="sc-po-card-head">
                <h2 id="po-edit-currency" className="sc-po-card-title">
                  {isAr ? "العملة" : "Currency"}
                </h2>
              </div>
              <div className="sc-po-fields is-two">
                <label className="sc-po-field">
                  <FieldLabel>{t("Currency")}</FieldLabel>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="sc-po-select"
                  >
                    <option value="USD">{t("USD")}</option>
                    <option value="LBP">{t("LBP")}</option>
                    <option value="EUR">{t("EUR")}</option>
                  </select>
                </label>
                <label className="sc-po-field">
                  <FieldLabel>{t("Exchange rate")}</FieldLabel>
                  <input
                    type="number"
                    min="0.000001"
                    step="0.000001"
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="sc-po-input"
                  />
                </label>
              </div>
            </section>

            <section className="sc-po-card" aria-labelledby="po-edit-summary">
              <div className="sc-po-card-head">
                <h2 id="po-edit-summary" className="sc-po-card-title">
                  {isAr ? "الملخّص" : "Summary"}
                </h2>
              </div>
              <div className="sc-po-fields">
                <div className="sc-po-sum-row">
                  <span>{t("Subtotal")}</span>
                  <span className="sc-po-num">{money(subtotal, currency)}</span>
                </div>
                <label className="sc-po-field">
                  <FieldLabel>{t("Discount")}</FieldLabel>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="sc-po-input"
                  />
                </label>
                <label className="sc-po-field">
                  <FieldLabel>{t("VAT / Tax")}</FieldLabel>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={tax}
                    onChange={(e) => setTax(e.target.value)}
                    className="sc-po-input"
                  />
                </label>
                <label className="sc-po-field">
                  <FieldLabel>{t("Shipping")}</FieldLabel>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={shipping}
                    onChange={(e) => setShipping(e.target.value)}
                    className="sc-po-input"
                  />
                </label>
                <div className="sc-po-sum-row is-total">
                  <span>{t("Final total")}</span>
                  <span className="sc-po-num">{money(total, currency)}</span>
                </div>
                <div className="sc-po-sum-hint">{t("Subtotal − discount + tax + shipping")}</div>
              </div>
            </section>
          </aside>
        </div>

        <div className="sc-po-savebar">
          <button
            type="button"
            onClick={() => void removeDraft()}
            disabled={saving}
            className="sc-po-btn is-quiet-danger"
          >
            {t("Delete draft")}
          </button>
          <div className="sc-po-savebar-actions">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="sc-po-btn is-primary"
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}{" "}
              {t("Save draft changes")}
            </button>
          </div>
        </div>
      </fieldset>
    </div>
  );
}
