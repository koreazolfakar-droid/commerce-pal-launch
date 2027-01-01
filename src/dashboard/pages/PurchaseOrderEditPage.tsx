import RecordPage, { RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import PurchaseOrderForm from "@/dashboard/components/purchasing/PurchaseOrderForm";
import PurchaseOrderStatus from "@/dashboard/components/purchasing/PurchaseOrderStatus";
import {
  deletePurchaseOrderDraft,
  loadPurchaseOrderEditData,
  updatePurchaseOrderDraft,
  type ProcurementProductOption,
  type PurchaseOrderEditData,
  type PurchaseOrderSummary,
} from "@/dashboard/data/receiving";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useSupplierLinePrefill } from "@/dashboard/hooks/useSupplierLinePrefill";
import { useLanguage } from "@/dashboard/i18n";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import {
  EMPTY_PURCHASE_ORDER,
  purchaseOrderInput,
  toLocalDateTime,
  type PurchaseOrderDraft,
} from "@/dashboard/lib/purchaseOrderDraft";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { CircleSlash, Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";

const EMPTY_OPTIONS: ProcurementProductOption[] = [];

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

/** A draft order as the form holds it. */
function draftOf(
  po: PurchaseOrderSummary,
  { locations, productOptions }: PurchaseOrderEditData,
): PurchaseOrderDraft {
  return {
    supplierId: po.supplierId,
    locationId: po.locationId ?? locations.find((location) => location.isActive)?.id ?? "",
    poNumber: po.poNumber,
    currency: po.currency,
    expectedAt: toLocalDateTime(po.expectedAt),
    discount: String(po.discountAmount),
    tax: String(po.taxAmount),
    shipping: String(po.shippingAmount),
    exchangeRate: String(po.exchangeRate),
    notes: po.notes ?? "",
    lines: po.items.map((line) => ({
      id: line.id,
      optionKey: optionKeyForLine(line, productOptions),
      expectedQuantity: String(line.expectedQuantity - line.freeQuantity),
      freeQuantity: String(line.freeQuantity),
      unitCost: String(line.unitCost),
    })),
  };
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
  const [draft, setDraft] = useState<PurchaseOrderDraft>(EMPTY_PURCHASE_ORDER);
  const [opening, setOpening] = useState("");
  const requestVersion = useRef(0);
  const mutationLock = useRef(false);
  const activeId = useRef(id);
  activeId.current = id;
  // Lines as saved: their cost and quantity are kept unless the product on the line changes.
  const savedLineProducts = useRef(new Map<string, string>());

  const setLines = useCallback(
    (update: (current: PurchaseOrderDraft["lines"]) => PurchaseOrderDraft["lines"]) =>
      setDraft((current) => {
        const lines = update(current.lines);
        return lines === current.lines ? current : { ...current, lines };
      }),
    [],
  );
  const supplierPrefill = useSupplierLinePrefill({
    enabled: Boolean(editData),
    supplierId: draft.supplierId,
    currency: draft.currency,
    lines: draft.lines,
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
      const loaded = draftOf(found, next);
      savedLineProducts.current = new Map(loaded.lines.map((line) => [line.id, line.optionKey]));
      setEditData(next);
      setPo(found);
      setDraft(loaded);
      setOpening(JSON.stringify(loaded));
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

  const dirty = Boolean(opening) && !loading && JSON.stringify(draft) !== opening;
  const markSaved = useDashboardUnsavedChanges(dirty);
  const leave = () => {
    if (mutationLock.current || (dirty && !window.confirm(t("Discard unsaved changes?")))) return;
    markSaved();
    navigate(`/dashboard/purchase-orders/${id}`);
  };

  const save = async () => {
    if (!editData || !po || po.id !== id || loading || mutationLock.current) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await updatePurchaseOrderDraft({
        ...purchaseOrderInput(draft, editData.productOptions, lang),
        purchaseOrderId: po.id,
        expectedUpdatedAt: po.updatedAt,
      });
      if (activeId.current !== po.id) return;
      toast.success("Purchase order draft updated.");
      markSaved();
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
      markSaved();
      navigate(dashboardListHref("/dashboard/purchase-orders"));
    } catch (cause) {
      if (activeId.current === po.id)
        toast.error(cause instanceof Error ? cause.message : "Delete failed.");
    } finally {
      mutationLock.current = false;
      if (activeId.current) setSaving(false);
    }
  };

  const waiting = loading || Boolean(po && po.id !== id);
  const ready = !waiting && !error && editData && po;
  return (
    <fieldset disabled={saving} className="min-w-0">
      <RecordPage
        title={error && !waiting ? t("Purchase order cannot be edited.") : t("Edit Purchase Order")}
        onBack={leave}
        backLabel={po ? `${t("Back to")} ${po.poNumber}` : t("Back to PO")}
        busy={saving || waiting}
        pills={ready ? <PurchaseOrderStatus status="draft" /> : null}
        meta={ready ? <bdi dir="ltr">{po.poNumber}</bdi> : null}
        menu={
          ready
            ? [
                {
                  key: "delete",
                  label: t("Delete draft"),
                  icon: Trash2,
                  danger: true,
                  disabled: saving,
                  onSelect: () => void removeDraft(),
                },
              ]
            : []
        }
        actions={
          ready ? (
            <>
              <button type="button" className="sc-btn" onClick={leave}>
                {t("Cancel")}
              </button>
              <button type="button" className="sc-btn is-primary" onClick={() => void save()}>
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {t("Save draft changes")}
              </button>
            </>
          ) : null
        }
      >
        {waiting ? (
          <RecordSkeleton label={lang === "ar" ? "جارٍ تحميل المسودة…" : "Loading draft…"} />
        ) : ready ? (
          <PurchaseOrderForm
            draft={draft}
            onChange={setDraft}
            suppliers={editData.suppliers.filter(
              (supplier) => supplier.isActive || supplier.id === po.supplierId,
            )}
            locations={editData.locations.filter(
              (location) => location.isActive || location.id === po.locationId,
            )}
            options={editData.productOptions}
            hintFor={supplierPrefill.hintFor}
            totalLabel={t("Final total")}
          />
        ) : (
          <div className="sc-box sc-empty" role="alert">
            <CircleSlash className="size-8" aria-hidden="true" />
            <p className="sc-strong text-foreground">{localizeMessage(error, lang)}</p>
            <div className="sc-pu-row">
              <button type="button" className="sc-btn is-primary" onClick={() => void load()}>
                {t("Retry")}
              </button>
              <button
                type="button"
                className="sc-btn"
                onClick={() => navigate(`/dashboard/purchase-orders/${id}`)}
              >
                {t("Back to PO")}
              </button>
            </div>
          </div>
        )}
      </RecordPage>
    </fieldset>
  );
}
