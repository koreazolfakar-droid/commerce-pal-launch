import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import RecordPage, { RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import PurchaseOrderForm from "@/dashboard/components/purchasing/PurchaseOrderForm";
import PurchaseOrderList from "@/dashboard/components/purchasing/PurchaseOrderList";
import SupplierDialog from "@/dashboard/components/purchasing/SupplierDialog";
import ReceiveOrderForm from "@/dashboard/components/receiving/ReceiveOrderForm";
import ReceivingList from "@/dashboard/components/receiving/ReceivingList";
import {
  approvePurchaseOrder,
  approveReceiving,
  createPurchaseOrder,
  loadReceivingWorkspace,
  submitPurchaseOrder,
  type ProcurementProductOption,
  type PurchaseOrderSummary,
  type ReceivingSummary,
  type ReceivingWorkspace,
} from "@/dashboard/data/receiving";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useSupplierLinePrefill } from "@/dashboard/hooks/useSupplierLinePrefill";
import { useLanguage } from "@/dashboard/i18n";
import {
  EMPTY_PURCHASE_ORDER,
  newDraftLine,
  purchaseOrderInput,
  type PurchaseOrderDraft,
} from "@/dashboard/lib/purchaseOrderDraft";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { optionsLinkedToSupplier } from "@/dashboard/lib/supplierMapping";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";

export type ProcurementPageMode = "purchase-orders" | "purchase-order-create" | "receiving";

const NO_OPTIONS: ProcurementProductOption[] = [];

/** The purchase orders list, a new purchase order, and receiving: one workspace, three pages. */
export default function ReceivingPage({
  mode = "receiving",
  purchaseOrderId,
}: {
  mode?: ProcurementPageMode;
  purchaseOrderId?: string;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const purchaseOrderCreateMode = mode === "purchase-order-create";
  const [workspace, setWorkspace] = useState<ReceivingWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const mutationLock = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const [addingSupplier, setAddingSupplier] = useState(false);
  /** What waits for a yes before it runs. */
  const [approving, setApproving] = useState<
    { po: PurchaseOrderSummary } | { receipt: ReceivingSummary } | null
  >(null);
  /** The order being received by hand; "" when none is chosen yet. */
  const [receiving, setReceiving] = useState<string | null>(null);

  const load = useCallback(
    async (manual = false) => {
      if (!mounted.current) return;
      const request = ++requestVersion.current;
      if (manual) setRefreshing(true);
      else setLoading(true);
      try {
        const next = await loadReceivingWorkspace({
          includePurchaseOrders: !purchaseOrderCreateMode,
          includeReceivings: !purchaseOrderCreateMode,
          includeProductOptions: purchaseOrderCreateMode,
          includeAudit: false,
          includeSerials: false,
        });
        if (request !== requestVersion.current || !mounted.current) return;
        setWorkspace(next);
        setError("");
        if (manual) toast.success("Purchase orders and receiving refreshed.");
      } catch (cause) {
        if (request !== requestVersion.current || !mounted.current) return;
        const message =
          cause instanceof Error ? cause.message : "Unable to load receiving workspace.";
        setError(message);
        if (manual) toast.error(message);
      } finally {
        if (request === requestVersion.current && mounted.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [purchaseOrderCreateMode],
  );

  useEffect(() => {
    mounted.current = true;
    void load(false);
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
    };
  }, [load]);

  const submitPo = async (po: PurchaseOrderSummary) => {
    if (saving || mutationLock.current) return;
    if (
      !window.confirm(
        localizeMessage(
          `Submit PO ${po.poNumber} for approval? Draft lines will be locked until review.`,
        ),
      )
    )
      return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await submitPurchaseOrder(po.id, po.updatedAt);
      if (!mounted.current) return;
      toast.success(`PO ${po.poNumber} submitted for approval.`);
      await load(false);
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(cause instanceof Error ? cause.message : "PO submission failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const approve = async () => {
    if (!approving || saving || mutationLock.current) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      if ("po" in approving) {
        const { po } = approving;
        await approvePurchaseOrder(po.id, po.updatedAt);
        if (!mounted.current) return;
        toast.success(`PO ${po.poNumber} approved.`);
      } else {
        const { receipt } = approving;
        const result = await approveReceiving(receipt.id, receipt.updatedAt);
        if (!mounted.current) return;
        toast.success(
          `Receiving approved: +${result.stock_units_added} stock unit(s), ${result.damaged_units_recorded} damaged recorded.`,
        );
      }
      setApproving(null);
      await load(false);
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(
        cause instanceof Error
          ? cause.message
          : "po" in approving
            ? "Purchase order action failed."
            : "Receiving approval failed.",
      );
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const openOrders = useMemo(
    () =>
      (workspace?.purchaseOrders ?? []).filter(
        (po) => po.status === "ordered" || po.status === "partially_received",
      ),
    [workspace],
  );
  useDashboardRecordLabel(
    purchaseOrderCreateMode
      ? t("Create Purchase Order")
      : purchaseOrderId &&
          workspace?.purchaseOrders.find((po) => po.id === purchaseOrderId)?.poNumber,
  );

  // /receiving/<order> opens the form on that order, once, while it still waits for goods.
  const openedOrder = useRef("");
  useEffect(() => {
    if (!purchaseOrderId || openedOrder.current === purchaseOrderId || !workspace) return;
    if (!openOrders.some((po) => po.id === purchaseOrderId)) return;
    openedOrder.current = purchaseOrderId;
    setReceiving(purchaseOrderId);
  }, [openOrders, purchaseOrderId, workspace]);

  const supplierDialog = (onSaved: (supplierId: string) => void) =>
    addingSupplier ? (
      <SupplierDialog
        onClose={() => setAddingSupplier(false)}
        onSaved={(supplierId, isActive) => {
          setAddingSupplier(false);
          void load(false).then(() => isActive && onSaved(supplierId));
        }}
      />
    ) : null;

  if (purchaseOrderCreateMode)
    return (
      <CreateOrder
        workspace={workspace}
        loading={loading}
        error={error}
        onRetry={() => void load(false)}
        onAddSupplier={() => setAddingSupplier(true)}
        supplierDialog={supplierDialog}
      />
    );

  if (mode === "receiving" && receiving !== null)
    return (
      <ReceiveOrderForm
        orders={openOrders}
        initialOrderId={receiving}
        onClose={() => {
          setReceiving(null);
          if (purchaseOrderId) navigate("/dashboard/receiving");
        }}
        onScan={(id) => navigate(`/dashboard/receiving-scan/${id}`)}
        onCreated={(id) => navigate(`/dashboard/receivings/${id}`)}
      />
    );

  const po = approving && "po" in approving ? approving.po : null;
  const receipt = approving && "receipt" in approving ? approving.receipt : null;
  return (
    <>
      {mode === "purchase-orders" ? (
        <PurchaseOrderList
          workspace={workspace}
          busy={saving || (loading && Boolean(workspace))}
          refreshing={refreshing}
          error={error}
          onRefresh={() => void load(true)}
          onNavigate={navigate}
          onCreate={() => navigate("/dashboard/purchase-orders/new")}
          onAddSupplier={() => setAddingSupplier(true)}
          onSubmit={(order) => void submitPo(order)}
          onApprove={(order) => setApproving({ po: order })}
          onReceive={(po) => navigate(`/dashboard/receiving/${po.id}`)}
        />
      ) : (
        <ReceivingList
          workspace={workspace}
          busy={saving || (loading && Boolean(workspace))}
          refreshing={refreshing}
          error={error}
          onRefresh={() => void load(true)}
          onNavigate={navigate}
          onReceive={(id) => setReceiving(id ?? openOrders[0]?.id ?? "")}
          onApprove={(item) => setApproving({ receipt: item })}
        />
      )}
      {supplierDialog(() => undefined)}
      <DashboardConfirmDialog
        open={approving !== null}
        title={po ? "Approve PO" : "Approve receiving"}
        description={
          po
            ? ar
              ? `الموافقة على ${po.poNumber} من ${po.supplierName}؟ بعدها بتقدر تصدره للمورّد من صفحته.`
              : `Approve ${po.poNumber} from ${po.supplierName}? You can then issue it to the supplier from its page.`
            : receipt
              ? `Approve receipt #${receipt.receiptNumber} for PO ${receipt.poNumber}? This will add ${receipt.stockUnits} usable unit(s) to stock and record purchase movements.`
              : ""
        }
        confirmLabel="Approve"
        pending={saving}
        onClose={() => setApproving(null)}
        onConfirm={() => void approve()}
      />
    </>
  );
}

/** A new purchase order; `?supplier=`, `?variant=` and `?quantity=` fill it in from other pages. */
function CreateOrder({
  workspace,
  loading,
  error,
  onRetry,
  onAddSupplier,
  supplierDialog,
}: {
  workspace: ReceivingWorkspace | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onAddSupplier: () => void;
  supplierDialog: (onSaved: (supplierId: string) => void) => React.ReactNode;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const search = useSearch();
  const [draft, setDraft] = useState<PurchaseOrderDraft>(EMPTY_PURCHASE_ORDER);
  const [opening, setOpening] = useState("");
  const [touched, setTouched] = useState(false);
  /** What the link asked for and this form cannot offer. */
  const [missing, setMissing] = useState({ supplier: false, product: false });
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const suppliers = workspace?.suppliers.filter((supplier) => supplier.isActive) ?? [];
  const locations = workspace?.locations.filter((location) => location.isActive) ?? [];
  const options = workspace?.productOptions ?? NO_OPTIONS;

  // The form starts once, with the first data that arrives.
  useEffect(() => {
    if (!workspace || opening) return;
    const wanted = new URLSearchParams(search);
    const wantedSupplier = wanted.get("supplier");
    const wantedVariant = wanted.get("variant");
    const active = workspace.suppliers.filter((supplier) => supplier.isActive);
    // A link to something that cannot be ordered leaves the choice open, never another one.
    const supplier = wantedSupplier ? active.find((row) => row.id === wantedSupplier) : active[0];
    const option = wantedVariant
      ? workspace.productOptions.find((row) => row.key === wantedVariant)
      : workspace.productOptions[0];
    const line = option || wantedVariant ? newDraftLine(option?.key ?? "") : null;
    const wantedQuantity = wanted.get("quantity") ?? "";
    // 1 to 9999; anything else is not a quantity this app wrote.
    if (line && option && /^[1-9]\d{0,3}$/.test(wantedQuantity))
      line.expectedQuantity = wantedQuantity;
    setMissing({
      supplier: Boolean(wantedSupplier && !supplier),
      product: Boolean(wantedVariant && !option),
    });
    const next = {
      ...EMPTY_PURCHASE_ORDER,
      supplierId: supplier?.id ?? "",
      locationId: workspace.locations.find((location) => location.isActive)?.id ?? "",
      lines: line ? [line] : [],
    };
    setDraft(next);
    setOpening(JSON.stringify(next));
  }, [opening, search, workspace]);

  // What fills itself in (a supplier's cost, its minimum order) is not the user's work:
  // until the first change by hand the form as it stands is where it started.
  useEffect(() => {
    if (!touched) setOpening((current) => (current ? JSON.stringify(draft) : current));
  }, [draft, touched]);
  const change = (update: (current: PurchaseOrderDraft) => PurchaseOrderDraft) => {
    setTouched(true);
    setDraft(update);
  };

  const setLines = useCallback(
    (update: (current: PurchaseOrderDraft["lines"]) => PurchaseOrderDraft["lines"]) =>
      setDraft((current) => {
        const lines = update(current.lines);
        return lines === current.lines ? current : { ...current, lines };
      }),
    [],
  );
  const prefill = useSupplierLinePrefill({
    enabled: Boolean(opening),
    supplierId: draft.supplierId,
    currency: draft.currency,
    lines: draft.lines,
    setLines,
    options,
  });
  const linked = useMemo(
    () => optionsLinkedToSupplier(prefill.links, draft.supplierId, options),
    [draft.supplierId, options, prefill.links],
  );
  const addLinked = () => {
    setTouched(true);
    setLines((current) => {
      const used = new Set(current.map((line) => line.optionKey));
      const [first] = current;
      // A single untouched starter line is replaced, not kept as an extra row.
      const starter =
        current.length === 1 &&
        first.unitCost === "0" &&
        first.expectedQuantity === "1" &&
        !linked.some((option) => option.key === first.optionKey);
      return [
        ...(starter ? [] : current),
        ...linked.filter((option) => !used.has(option.key)).map((row) => newDraftLine(row.key)),
      ];
    });
  };

  const productGap =
    missing.product &&
    draft.lines.some((line) => !options.some((row) => row.key === line.optionKey));
  const supplierGap = missing.supplier && !draft.supplierId;
  const dirty = touched && Boolean(opening) && JSON.stringify(draft) !== opening;
  const markSaved = useDashboardUnsavedChanges(dirty);
  const leave = () => {
    if (lock.current || (dirty && !window.confirm(t("Discard unsaved changes?")))) return;
    markSaved();
    navigate("/dashboard/purchase-orders");
  };

  const save = async () => {
    if (lock.current || !workspace) return;
    lock.current = true;
    setSaving(true);
    try {
      await createPurchaseOrder(purchaseOrderInput(draft, options, lang));
      if (!mounted.current) return;
      toast.success("Purchase order draft created.");
      markSaved();
      navigate("/dashboard/purchase-orders");
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Purchase order creation failed.");
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <>
      <fieldset disabled={saving} className="min-w-0">
        <RecordPage
          title={t("Create Purchase Order")}
          onBack={leave}
          backLabel={t("Back to purchase orders")}
          busy={saving || loading}
          actions={
            <>
              <button type="button" className="sc-btn" onClick={leave}>
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="sc-btn is-primary"
                disabled={saving || !opening}
                onClick={() => void save()}
              >
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {t("Save PO draft")}
              </button>
            </>
          }
        >
          {error ? (
            <div className="sc-notice" data-tone={workspace ? undefined : "bad"} role="alert">
              <span className="grow break-words">{localizeMessage(error, lang)}</span>
              <button type="button" className="sc-link" disabled={loading} onClick={onRetry}>
                {t("Retry")}
              </button>
            </div>
          ) : null}
          {workspace && !suppliers.length ? (
            <div className="sc-notice" role="status">
              <span className="grow">
                {ar
                  ? "ما في مورّد نشط بعد. ضيف واحد لتقدر تحفظ الأمر."
                  : "There is no active supplier yet. Add one to save this order."}
              </span>
            </div>
          ) : null}
          {productGap ? (
            <div className="sc-notice" role="status" data-testid="po-product-gap">
              <span className="grow">
                {ar
                  ? "المنتج المطلوب ما بينضاف على أمر شراء: مخزونه مش متتبَّع، أو هو متوقّف أو محذوف. اختار منتج تاني."
                  : "The requested product cannot be added to a purchase order: its stock is not tracked, or it is turned off or deleted. Choose another product."}
              </span>
            </div>
          ) : null}
          {supplierGap ? (
            <div className="sc-notice" role="status" data-testid="po-supplier-gap">
              <span className="grow">
                {ar
                  ? "المورّد المطلوب غير نشط أو ما عاد موجود. اختار مورّد تاني."
                  : "The requested supplier is inactive or no longer exists. Choose another supplier."}
              </span>
            </div>
          ) : null}
          {opening ? (
            <PurchaseOrderForm
              draft={draft}
              onChange={change}
              suppliers={suppliers}
              locations={locations}
              options={options}
              hintFor={prefill.hintFor}
              totalLabel={t("Estimated total")}
              onAddSupplier={onAddSupplier}
              linkedCount={linked.length}
              onAddLinked={addLinked}
            />
          ) : error ? null : (
            <RecordSkeleton label={t("Loading…")} />
          )}
        </RecordPage>
      </fieldset>
      {supplierDialog((supplierId) => change((current) => ({ ...current, supplierId })))}
    </>
  );
}
