import { nameDirection } from "@/dashboard/lib/orderLabels";
import "@/dashboard/styles/receiving.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import {
  ReadyToReceive,
  ReceiptStatus,
  ReceivedUnitsChart,
} from "@/dashboard/components/receiving/ReceivingOverview";
import PurchaseOrderStatus from "@/dashboard/components/purchasing/PurchaseOrderStatus";
import { dashboardLocale, formatDate, formatDateTime } from "@/dashboard/lib/format";
import {
  PURCHASE_ORDER_STATUS,
  purchaseOrderStatusLabel,
} from "@/dashboard/lib/purchaseOrderStatus";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Loader2,
  PackageCheck,
  ScanLine,
  Plus,
  RefreshCw,
  Search,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useSupplierLinePrefill } from "@/dashboard/hooks/useSupplierLinePrefill";
import { orderLineUnits } from "@/dashboard/lib/receivingTerms";
import { optionsLinkedToSupplier } from "@/dashboard/lib/supplierMapping";
import { Link2 } from "lucide-react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import {
  approveReceiving,
  createPurchaseOrder,
  createReceiving,
  createReceivingSupplier,
  loadReceivingWorkspace,
  submitPurchaseOrder,
  type PurchaseOrderSummary,
  type ReceivingSummary,
  type ReceivingWorkspace,
} from "@/dashboard/data/receiving";
import { previewReceivingLine } from "@/dashboard/data/receivingRules";
import { integerOrZero, money, purchaseOrderProgress } from "@/dashboard/lib/receivingWorkspace";

type Panel = "supplier" | "po" | "receive" | null;

type PoDraftLine = {
  id: string;
  optionKey: string;
  /** Units paid for; free units are typed separately and added on save. */
  expectedQuantity: string;
  freeQuantity: string;
  unitCost: string;
};

type ReceivingDraftLine = {
  received: string;
  damaged: string;
  rejected: string;
  rejectionReason: string;
  unitCost: string;
  overageConfirmed: boolean;
  overageReason: string;
};

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="sc-po-field-label">{children}</span>;
}

/** Statuses with their own tab; the full list stays in the status filter. */
const PO_STATUS_TABS = [
  "draft",
  "pending_approval",
  "approved",
  "ordered",
  "partially_received",
  "received",
];

function draftLineTotal(line: PoDraftLine) {
  const quantity = Number(line.expectedQuantity || 0);
  const cost = Number(line.unitCost || 0);
  return (Number.isFinite(quantity) ? quantity : 0) * (Number.isFinite(cost) ? cost : 0);
}

function isOverdue(po: PurchaseOrderSummary) {
  return (
    po.expectedAt != null &&
    new Date(po.expectedAt).getTime() < Date.now() &&
    !["received", "closed", "cancelled"].includes(po.status)
  );
}

/** Units still owed only count while the supplier is expected to send them. */
function isAwaitingStock(po: PurchaseOrderSummary) {
  return !["received", "closed", "rejected", "cancelled"].includes(po.status);
}

function POProgress({ po }: { po: PurchaseOrderSummary }) {
  const { t } = useLanguage();
  const progress = purchaseOrderProgress(po);
  return (
    <div className="sc-po-list-progress">
      <div
        className="sc-po-list-bar"
        role="progressbar"
        aria-label={`${t("Receiving progress")} · ${po.poNumber}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <span style={{ inlineSize: `${progress}%` }} />
      </div>
      <span className="sc-po-num">{progress}%</span>
    </div>
  );
}

const RECEIPT_STATUS_FILTERS: readonly string[] = ["all", "draft", "approved", "voided"];

export type ProcurementPageMode = "purchase-orders" | "purchase-order-create" | "receiving";

export default function ReceivingPage({
  mode = "receiving",
  purchaseOrderId,
}: {
  mode?: ProcurementPageMode;
  purchaseOrderId?: string;
}) {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const purchaseOrdersMode = mode === "purchase-orders";
  const purchaseOrderCreateMode = mode === "purchase-order-create";
  const receivingMode = mode === "receiving";
  const [workspace, setWorkspace] = useState<ReceivingWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const mutationLock = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<Panel>(() => (purchaseOrderCreateMode ? "po" : null));
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [poStatusFilter, setPoStatusFilter] = useDashboardQueryState<string>("status", "all");
  const [poSupplierFilter, setPoSupplierFilter] = useDashboardQueryState<string>("supplier", "all");
  const [poDeliveryFilter, setPoDeliveryFilter] = useDashboardQueryState<string>("delivery", "all");
  const [receiptStatusFilter, setReceiptStatusFilter] = useDashboardQueryState<string>(
    "receipt",
    "all",
    RECEIPT_STATUS_FILTERS,
  );
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);
  const receivePanelRef = useRef<HTMLElement | null>(null);

  const [supplierName, setSupplierName] = useState("");
  const [supplierCode, setSupplierCode] = useState("");

  const [poSupplierId, setPoSupplierId] = useState("");
  const [poLocationId, setPoLocationId] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [poCurrency, setPoCurrency] = useState("USD");
  const [poExpectedAt, setPoExpectedAt] = useState("");
  const [poDiscount, setPoDiscount] = useState("0");
  const [poTax, setPoTax] = useState("0");
  const [poShipping, setPoShipping] = useState("0");
  const [poExchangeRate, setPoExchangeRate] = useState("1");
  const [poNotes, setPoNotes] = useState("");
  const [poLines, setPoLines] = useState<PoDraftLine[]>([]);

  const [receivingPoId, setReceivingPoId] = useState("");
  const initializedReceivingPo = useRef("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [employeeLabel, setEmployeeLabel] = useState("");
  const [receivingNotes, setReceivingNotes] = useState("");
  const [receivingLines, setReceivingLines] = useState<Record<string, ReceivingDraftLine>>({});

  const poDirty = Boolean(
    poNumber ||
    poExpectedAt ||
    poNotes ||
    poDiscount !== "0" ||
    poTax !== "0" ||
    poShipping !== "0" ||
    poExchangeRate !== "1" ||
    poCurrency !== "USD" ||
    poLines.length > 1 ||
    poLines.some(
      (line) =>
        line.expectedQuantity !== "1" ||
        line.freeQuantity !== "0" ||
        line.unitCost !== "0" ||
        line.optionKey !== workspace?.productOptions[0]?.key,
    ) ||
    (poSupplierId && poSupplierId !== workspace?.suppliers.find((item) => item.isActive)?.id) ||
    (poLocationId && poLocationId !== workspace?.locations.find((item) => item.isActive)?.id),
  );
  const receivingDirty = Boolean(
    invoiceNumber ||
    employeeLabel ||
    receivingNotes ||
    Object.entries(receivingLines).some(
      ([id, line]) =>
        line.received ||
        line.damaged !== "0" ||
        line.rejected !== "0" ||
        line.overageReason ||
        line.overageConfirmed ||
        line.unitCost !==
          String(
            workspace?.purchaseOrders
              .find((po) => po.id === receivingPoId)
              ?.items.find((item) => item.id === id)?.unitCost ?? 0,
          ),
    ),
  );
  const panelDirty =
    panel === "po"
      ? poDirty
      : panel === "receive"
        ? receivingDirty
        : panel === "supplier"
          ? Boolean(supplierName || supplierCode)
          : false;
  const markPanelSaved = useDashboardUnsavedChanges(panelDirty);
  const closePanel = () => {
    if (
      saving ||
      mutationLock.current ||
      (panelDirty && !window.confirm(t("Discard unsaved changes?")))
    )
      return;
    markPanelSaved();
    if (purchaseOrderCreateMode) navigate("/dashboard/purchase-orders");
    else setPanel(null);
  };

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

  const suppliers = workspace?.suppliers.filter((supplier) => supplier.isActive) ?? [];
  const locations = workspace?.locations.filter((location) => location.isActive) ?? [];
  const purchaseOrders = useMemo(() => workspace?.purchaseOrders ?? [], [workspace]);
  const receivings = useMemo(() => workspace?.receivings ?? [], [workspace]);
  const productOptions = useMemo(() => workspace?.productOptions ?? [], [workspace]);
  const supplierPrefill = useSupplierLinePrefill({
    enabled: panel === "po",
    supplierId: poSupplierId,
    currency: poCurrency,
    lines: poLines,
    setLines: setPoLines,
    options: productOptions,
  });
  const supplierLinkedOptions = useMemo(
    () => optionsLinkedToSupplier(supplierPrefill.links, poSupplierId, productOptions),
    [poSupplierId, productOptions, supplierPrefill.links],
  );
  const addSupplierLinkedLines = () => {
    const used = new Set(poLines.map((line) => line.optionKey));
    const fresh = supplierLinkedOptions.filter((option) => !used.has(option.key));
    setPoLines((current) => [
      // A single untouched starter line is replaced, not kept as an extra row.
      ...(current.length === 1 &&
      current[0].unitCost === "0" &&
      current[0].expectedQuantity === "1" &&
      !supplierLinkedOptions.some((option) => option.key === current[0].optionKey)
        ? []
        : current),
      ...fresh.map((option) => ({
        id: crypto.randomUUID(),
        optionKey: option.key,
        expectedQuantity: "1",
        freeQuantity: "0",
        unitCost: "0",
      })),
    ]);
  };
  const openPurchaseOrders = purchaseOrders.filter(
    (po) => po.status === "ordered" || po.status === "partially_received",
  );
  const selectedReceivingPo = purchaseOrders.find((po) => po.id === receivingPoId) ?? null;
  useDashboardRecordLabel(
    purchaseOrderCreateMode
      ? t("Create Purchase Order")
      : purchaseOrderId && purchaseOrders.find((po) => po.id === purchaseOrderId)?.poNumber,
  );
  const selectedReceipt = receivings.find((receipt) => receipt.id === selectedReceiptId) ?? null;
  // Costs on a receipt are in its order's currency, not always dollars.
  const selectedReceiptCurrency =
    purchaseOrders.find((po) => po.id === selectedReceipt?.purchaseOrderId)?.currency ?? "USD";

  const filteredPurchaseOrders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return purchaseOrders.filter((po) => {
      const matchesSearch =
        !needle ||
        `${po.poNumber} ${po.supplierName} ${po.status} ${purchaseOrderStatusLabel(po.status, lang)}`
          .toLowerCase()
          .includes(needle);
      const matchesStatus = poStatusFilter === "all" || po.status === poStatusFilter;
      const matchesSupplier = poSupplierFilter === "all" || po.supplierId === poSupplierFilter;
      const now = new Date();
      const expected = po.expectedAt ? new Date(po.expectedAt) : null;
      const endOfToday = new Date(now);
      endOfToday.setHours(23, 59, 59, 999);
      const nextSevenDays = new Date(now);
      nextSevenDays.setDate(nextSevenDays.getDate() + 7);
      const matchesDelivery =
        poDeliveryFilter === "all" ||
        (poDeliveryFilter === "overdue" &&
          expected != null &&
          expected < now &&
          !["received", "closed", "cancelled"].includes(po.status)) ||
        (poDeliveryFilter === "today" &&
          expected != null &&
          expected >= new Date(now.getFullYear(), now.getMonth(), now.getDate()) &&
          expected <= endOfToday) ||
        (poDeliveryFilter === "next7" &&
          expected != null &&
          expected >= now &&
          expected <= nextSevenDays) ||
        (poDeliveryFilter === "unscheduled" && expected == null);
      return matchesSearch && matchesStatus && matchesSupplier && matchesDelivery;
    });
  }, [lang, poDeliveryFilter, poStatusFilter, poSupplierFilter, purchaseOrders, query]);

  const filteredReceivings = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const byStatus =
      receiptStatusFilter === "all"
        ? receivings
        : receivings.filter((receipt) => receipt.status === receiptStatusFilter);
    if (!needle) return byStatus;
    return byStatus.filter((receipt) =>
      `${receipt.receiptNumber} ${receipt.poNumber} ${receipt.supplierName} ${receipt.invoiceNumber} ${receipt.employee}`
        .toLowerCase()
        .includes(needle),
    );
  }, [receivings, query, receiptStatusFilter]);

  const resetPo = () => {
    setPoSupplierId(suppliers[0]?.id ?? "");
    setPoLocationId(locations[0]?.id ?? "");
    setPoNumber("");
    setPoCurrency("USD");
    setPoExpectedAt("");
    setPoDiscount("0");
    setPoTax("0");
    setPoShipping("0");
    setPoExchangeRate("1");
    setPoNotes("");
    setPoLines(
      productOptions[0]
        ? [
            {
              id: crypto.randomUUID(),
              optionKey: productOptions[0].key,
              expectedQuantity: "1",
              freeQuantity: "0",
              unitCost: "0",
            },
          ]
        : [],
    );
  };

  useEffect(() => {
    if (!purchaseOrderCreateMode || !workspace) return;

    const firstSupplier = workspace.suppliers.find((supplier) => supplier.isActive);
    if (!poSupplierId && firstSupplier) setPoSupplierId(firstSupplier.id);

    const firstLocation = workspace.locations.find((location) => location.isActive);
    if (!poLocationId && firstLocation) setPoLocationId(firstLocation.id);

    const firstProduct = workspace.productOptions[0];
    if (!poLines.length && firstProduct) {
      setPoLines([
        {
          id: crypto.randomUUID(),
          optionKey: firstProduct.key,
          expectedQuantity: "1",
          freeQuantity: "0",
          unitCost: "0",
        },
      ]);
    }
  }, [poLines.length, poLocationId, poSupplierId, purchaseOrderCreateMode, workspace]);

  const openPanel = (next: Exclude<Panel, null>) => {
    if (
      saving ||
      mutationLock.current ||
      (panelDirty && !window.confirm(t("Discard unsaved changes?")))
    )
      return;
    markPanelSaved();
    setPanel(next);
    if (next === "po") resetPo();
    if (next === "receive") {
      const po = openPurchaseOrders[0];
      selectReceivingPo(po?.id ?? "", true);
      setInvoiceNumber("");
      setEmployeeLabel("");
      setReceivingNotes("");
    }
  };

  const selectReceivingPo = (poId: string, discardExisting = false) => {
    if (
      saving ||
      mutationLock.current ||
      (!discardExisting && receivingDirty && !window.confirm(t("Discard unsaved changes?")))
    )
      return;
    setReceivingPoId(poId);
    const po = purchaseOrders.find((item) => item.id === poId);
    const next: Record<string, ReceivingDraftLine> = {};
    for (const item of po?.items ?? []) {
      if (item.remainingQuantity <= 0) continue;
      next[item.id] = {
        received: "",
        damaged: "0",
        rejected: "0",
        rejectionReason: "",
        unitCost: String(item.unitCost),
        overageConfirmed: false,
        overageReason: "",
      };
    }
    setReceivingLines(next);
  };

  // Receive one PO from the "Ready to receive" list: same checks as the header button.
  const receivePo = (poId: string) => {
    if (
      saving ||
      mutationLock.current ||
      (panelDirty && !window.confirm(t("Discard unsaved changes?")))
    )
      return;
    markPanelSaved();
    setPanel("receive");
    selectReceivingPo(poId, true);
    setInvoiceNumber("");
    setEmployeeLabel("");
    setReceivingNotes("");
    window.requestAnimationFrame(() =>
      receivePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  useEffect(() => {
    if (
      !receivingMode ||
      !purchaseOrderId ||
      !workspace ||
      initializedReceivingPo.current === purchaseOrderId
    )
      return;
    const po = workspace.purchaseOrders.find(
      (item) =>
        item.id === purchaseOrderId &&
        (item.status === "ordered" || item.status === "partially_received"),
    );
    if (!po) return;
    initializedReceivingPo.current = purchaseOrderId;

    const next: Record<string, ReceivingDraftLine> = {};
    for (const item of po.items) {
      if (item.remainingQuantity <= 0) continue;
      next[item.id] = {
        received: "",
        damaged: "0",
        rejected: "0",
        rejectionReason: "",
        unitCost: String(item.unitCost),
        overageConfirmed: false,
        overageReason: "",
      };
    }

    setReceivingPoId(po.id);
    setReceivingLines(next);
    setPanel("receive");
  }, [purchaseOrderId, receivingMode, workspace]);

  const saveSupplier = async () => {
    if (saving || mutationLock.current) return;
    if (!supplierName.trim()) return toast.error("Supplier name is required.");
    mutationLock.current = true;
    setSaving(true);
    try {
      await createReceivingSupplier({ name: supplierName, code: supplierCode });
      if (!mounted.current) return;
      toast.success("Supplier created.");
      setSupplierName("");
      setSupplierCode("");
      markPanelSaved();
      setPanel(null);
      await load(false);
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(cause instanceof Error ? cause.message : "Supplier creation failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const savePo = async () => {
    if (saving || mutationLock.current) return;
    if (!poSupplierId) return toast.error("Select a supplier.");
    if (!poNumber.trim()) return toast.error("PO number is required.");
    if (!poLocationId) return toast.error("Select a store / warehouse.");
    if (!poLines.length) return toast.error("Add at least one product.");

    mutationLock.current = true;
    setSaving(true);
    try {
      const used = new Set<string>();
      const items = poLines.map((line) => {
        const option = productOptions.find((item) => item.key === line.optionKey);
        const units = orderLineUnits(line.expectedQuantity, line.freeQuantity);
        const unitCost = Number(line.unitCost);
        if (!option) throw new Error("Select a valid product.");
        if (used.has(option.key))
          throw new Error("The same product/variant cannot be added twice.");
        used.add(option.key);
        if (!units)
          throw new Error(
            lang === "ar"
              ? "اكتب كميات صحيحة: مدفوعة أو مجانية، بأعداد صحيحة."
              : "Enter whole paid or free quantities, at least one unit in total.",
          );
        if (!line.unitCost.trim() || !Number.isFinite(unitCost) || unitCost < 0)
          throw new Error("Cost must be zero or greater.");
        return {
          productId: option.productId,
          variantId: option.variantId,
          ...units,
          unitCost,
        };
      });

      await createPurchaseOrder({
        supplierId: poSupplierId,
        locationId: poLocationId,
        poNumber,
        currency: poCurrency,
        expectedAt: poExpectedAt ? new Date(poExpectedAt).toISOString() : null,
        discountAmount: Number(poDiscount || 0),
        taxAmount: Number(poTax || 0),
        shippingAmount: Number(poShipping || 0),
        exchangeRate: Number(poExchangeRate || 1),
        notes: poNotes,
        items,
      });
      if (!mounted.current) return;
      toast.success("Purchase order draft created.");
      markPanelSaved();
      if (purchaseOrderCreateMode) {
        navigate("/dashboard/purchase-orders");
        return;
      }
      setPanel(null);
      await load(false);
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(cause instanceof Error ? cause.message : "Purchase order creation failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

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

  const saveReceiving = async () => {
    if (saving || mutationLock.current) return;
    if (!selectedReceivingPo) return toast.error("Select an open purchase order.");
    if (!invoiceNumber.trim()) return toast.error("Invoice number is required.");

    try {
      const lines = selectedReceivingPo.items.flatMap((item) => {
        const draft = receivingLines[item.id];
        if (!draft) return [];
        const receivedQuantity = integerOrZero(draft.received);
        const damagedQuantity = integerOrZero(draft.damaged);
        const rejectedQuantity = integerOrZero(draft.rejected);
        const unitCost = Number(draft.unitCost);
        if (![receivedQuantity, damagedQuantity, rejectedQuantity].every(Number.isInteger)) {
          throw new Error(`${item.title}: quantities must be non-negative whole numbers.`);
        }
        if (!draft.unitCost.trim() || !Number.isFinite(unitCost) || unitCost < 0) {
          throw new Error(`${item.title}: cost must be zero or greater.`);
        }
        if (receivedQuantity + damagedQuantity + rejectedQuantity === 0) return [];
        if (rejectedQuantity > 0 && !draft.rejectionReason.trim()) {
          throw new Error(
            lang === "ar"
              ? `${item.title}: اكتب سبب الرفض.`
              : `${item.title}: write why the units were rejected.`,
          );
        }

        const preview =
          receivedQuantity + damagedQuantity === 0
            ? null
            : previewReceivingLine({
                remainingQuantity: item.remainingQuantity,
                receivedQuantity,
                damagedQuantity,
                overageConfirmed: draft.overageConfirmed,
                overageReason: draft.overageReason,
              });
        if (preview && !preview.canSubmit) throw new Error(`${item.title}: ${preview.errors[0]}`);

        return [
          {
            purchaseOrderItemId: item.id,
            receivedQuantity,
            damagedQuantity,
            rejectedQuantity,
            rejectionReason: draft.rejectionReason,
            unitCost,
            overageConfirmed: draft.overageConfirmed,
            overageReason: draft.overageReason,
          },
        ];
      });

      if (!lines.length)
        throw new Error("Enter at least one received, damaged or rejected quantity.");

      mutationLock.current = true;
      setSaving(true);
      const receivingId = await createReceiving({
        purchaseOrderId: selectedReceivingPo.id,
        invoiceNumber,
        employeeLabel,
        notes: receivingNotes,
        lines,
      });
      if (!mounted.current) return;
      toast.success("Receiving draft created. Review serials, invoice matching, then approve.");
      markPanelSaved();
      setPanel(null);
      setInvoiceNumber("");
      setEmployeeLabel("");
      setReceivingNotes("");
      setReceivingPoId("");
      setReceivingLines({});
      navigate(`/dashboard/receivings/${receivingId}`);
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(cause instanceof Error ? cause.message : "Receiving draft creation failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const approve = async (receipt: ReceivingSummary) => {
    if (saving || mutationLock.current) return;
    if (
      !window.confirm(
        localizeMessage(
          `Approve receipt #${receipt.receiptNumber} for PO ${receipt.poNumber}? This will add ${receipt.stockUnits} usable unit(s) to stock and record purchase movements.`,
        ),
      )
    ) {
      return;
    }
    mutationLock.current = true;
    setSaving(true);
    try {
      const result = await approveReceiving(receipt.id, receipt.updatedAt);
      if (!mounted.current) return;
      toast.success(
        `Receiving approved: +${result.stock_units_added} stock unit(s), ${result.damaged_units_recorded} damaged recorded.`,
      );
      await load(false);
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(cause instanceof Error ? cause.message : "Receiving approval failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  if (loading && !workspace && receivingMode) {
    return (
      <div role="status" aria-label={t("Loading…")} className="rc-skeleton">
        <div className="rc-skeleton-bar h-14 max-w-md" />
        <div className="rc-overview">
          <div className="rc-skeleton-bar h-56" />
          <div className="rc-skeleton-bar h-56" />
        </div>
        <div className="rc-skeleton-bar h-80" />
      </div>
    );
  }

  if (error && !workspace && receivingMode) {
    return (
      <div role="alert" className="rc-alert">
        <div className="rc-alert-title">{t("Receiving could not be loaded.")}</div>
        <div className="rc-alert-text">{error}</div>
        <div className="rc-form-actions">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="dashboard-button dashboard-button-primary"
          >
            {refreshing ? t("Loading…") : t("Retry")}
          </button>
        </div>
      </div>
    );
  }

  if (loading && !workspace) {
    return (
      <div
        role="status"
        aria-label={t("Loading…")}
        className="grid min-h-[440px] place-items-center rounded-2xl border border-border bg-card"
      >
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  if (error && !workspace) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-100 bg-rose-50 p-6 dark:border-rose-900 dark:bg-rose-950/30"
      >
        <div className="text-sm font-bold text-rose-700">{t("Receiving could not be loaded.")}</div>
        <div className="mt-1 text-xs text-rose-600">{error}</div>
        <button
          onClick={() => void load(true)}
          disabled={refreshing}
          className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-[11px] font-bold text-white"
        >
          {refreshing ? t("Loading…") : t("Retry")}
        </button>
      </div>
    );
  }

  const receiptCount = (status: string) =>
    receivings.filter((receipt) => receipt.status === status).length;
  const receiptStatusTabs = [
    { value: "all", label: lang === "ar" ? "الكل" : "All", count: receivings.length },
    {
      value: "draft",
      label: lang === "ar" ? "بانتظار الاعتماد" : "Awaiting approval",
      count: receiptCount("draft"),
    },
    {
      value: "approved",
      label: lang === "ar" ? "معتمد" : "Approved",
      count: receiptCount("approved"),
    },
    {
      value: "voided",
      label: lang === "ar" ? "ملغى" : "Voided",
      count: receiptCount("voided"),
    },
  ];
  const openPos = openPurchaseOrders.length;
  const poSubtotal = poLines.reduce((sum, line) => sum + draftLineTotal(line), 0);
  const poFiltersActive =
    Boolean(query) ||
    poStatusFilter !== "all" ||
    poSupplierFilter !== "all" ||
    poDeliveryFilter !== "all";
  const clearPoFilters = () => {
    setQuery("");
    setPoStatusFilter("all");
    setPoSupplierFilter("all");
    setPoDeliveryFilter("all");
  };
  /** The one next step a purchase order allows from the list, if any. */
  const poAction = (po: PurchaseOrderSummary, className: string) => {
    if (po.status === "draft") {
      return (
        <button
          type="button"
          onClick={() => void submitPo(po)}
          disabled={saving}
          aria-label={`${t("Submit PO")} ${po.poNumber}`}
          className={className}
        >
          {t("Submit PO")}
        </button>
      );
    }
    if (po.status === "ordered" || po.status === "partially_received") {
      return (
        <button
          type="button"
          onClick={() => navigate(`/dashboard/receiving/${po.id}`)}
          aria-label={`${t("Receive PO")} ${po.poNumber}`}
          className={`${className} is-primary`}
        >
          {t("Receive")}
        </button>
      );
    }
    return null;
  };
  const receivedUnits = receivings
    .filter((receipt) => receipt.status === "approved")
    .reduce((sum, receipt) => sum + receipt.stockUnits, 0);

  return (
    <fieldset
      disabled={saving || loading || refreshing}
      aria-busy={saving || loading || refreshing}
      className={receivingMode ? "rc-page sc-list-page min-w-0" : "min-w-0"}
    >
      {saving ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          {lang === "ar"
            ? "جارٍ الحفظ… انتظر اكتمال العملية."
            : "Saving… Wait for the operation to complete."}
        </p>
      ) : null}
      <PageHeader
        eyebrow="Commerce / Operations"
        title={
          purchaseOrderCreateMode
            ? "Create Purchase Order"
            : purchaseOrdersMode
              ? "Purchase Orders"
              : "Receiving"
        }
        description={
          purchaseOrderCreateMode
            ? "Create a supplier purchase order with products, ordered quantities and unit costs."
            : purchaseOrdersMode
              ? "Create, submit, filter and track supplier purchase orders before stock intake."
              : "Receive supplier invoices against issued POs. Stock changes only after explicit approval."
        }
      >
        {!purchaseOrderCreateMode ? (
          <button
            onClick={() => void load(true)}
            disabled={refreshing}
            className="dashboard-button"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {t("Refresh")}
          </button>
        ) : null}

        {purchaseOrderCreateMode ? (
          <button
            onClick={() => navigate("/dashboard/purchase-orders")}
            className="dashboard-button"
          >
            {t("Back to Purchase Orders")}
          </button>
        ) : purchaseOrdersMode ? (
          <>
            <button onClick={() => openPanel("supplier")} className="dashboard-button">
              <Truck className="size-3.5" />
              {t("Supplier")}
            </button>
            <button
              onClick={() => navigate("/dashboard/purchase-orders/new")}
              disabled={loading || refreshing || saving || !suppliers.length}
              className="dashboard-button dashboard-button-primary"
            >
              <ClipboardList className="size-3.5" />
              {t("New PO")}
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => navigate("/dashboard/receiving-scan")}
              className="dashboard-button"
            >
              <ScanLine className="size-3.5" />
              {lang === "ar" ? "امسح واستلم" : "Scan & receive"}
            </button>
            <button
              onClick={() => openPanel("receive")}
              disabled={!openPurchaseOrders.length}
              className="dashboard-button dashboard-button-primary"
            >
              <PackageCheck className="size-3.5" />
              {t("Receive PO")}
            </button>
          </>
        )}
      </PageHeader>

      {purchaseOrdersMode && panel === "supplier" ? (
        <div className="sc-po-page mb-4">
          <section className="sc-po-card" aria-labelledby="po-new-supplier">
            <div className="sc-po-card-head">
              <div>
                <h2 id="po-new-supplier" className="sc-po-card-title">
                  {t("New supplier")}
                </h2>
                <p className="sc-po-card-sub">{t("Every record is saved as you go.")}</p>
              </div>
              <button
                type="button"
                onClick={closePanel}
                disabled={saving}
                className="sc-po-icon-btn"
                aria-label={t("Close panel")}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <fieldset disabled={saving} className="sc-po-form">
              <div className="sc-po-fields is-two">
                <label className="sc-po-field">
                  <FieldLabel>{t("Supplier")}</FieldLabel>
                  <input
                    value={supplierName}
                    onChange={(event) => setSupplierName(event.target.value)}
                    placeholder={t("Supplier name")}
                    className="sc-po-input"
                  />
                </label>
                <label className="sc-po-field">
                  <FieldLabel>{t("Code (optional)")}</FieldLabel>
                  <input
                    value={supplierCode}
                    onChange={(event) => setSupplierCode(event.target.value)}
                    placeholder={t("SUP-001")}
                    className="sc-po-input"
                  />
                </label>
              </div>
              <div className="sc-po-lines-foot flex justify-end">
                <button
                  type="button"
                  onClick={() => void saveSupplier()}
                  disabled={saving}
                  className="sc-po-btn is-primary"
                >
                  {t("Save supplier")}
                </button>
              </div>
            </fieldset>
          </section>
        </div>
      ) : null}

      {purchaseOrderCreateMode && panel === "po" ? (
        <div className="sc-po-page">
          <p className="sc-po-help">
            {t(
              "Set supplier, destination, delivery date and commercial terms before saving the draft.",
            )}
          </p>
          <fieldset disabled={saving} className="sc-po-form">
            <div className="sc-po-layout">
              <div className="sc-po-main">
                <section className="sc-po-card" aria-labelledby="po-new-details">
                  <div className="sc-po-card-head has-close">
                    <h2 id="po-new-details" className="sc-po-card-title">
                      {lang === "ar" ? "تفاصيل الطلب" : "Order details"}
                    </h2>
                    <button
                      type="button"
                      onClick={closePanel}
                      className="sc-po-icon-btn"
                      aria-label={t("Back to purchase orders")}
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                  <div className="sc-po-fields is-two">
                    <label className="sc-po-field">
                      <FieldLabel>{t("Supplier")}</FieldLabel>
                      <select
                        value={poSupplierId}
                        onChange={(event) => setPoSupplierId(event.target.value)}
                        dir={nameDirection(suppliers.find((row) => row.id === poSupplierId)?.name)}
                        className="sc-po-select"
                      >
                        <option value="">{t("Select supplier")}</option>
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
                        value={poLocationId}
                        onChange={(event) => setPoLocationId(event.target.value)}
                        dir={nameDirection(locations.find((row) => row.id === poLocationId)?.name)}
                        className="sc-po-select"
                      >
                        <option value="">{t("Select destination")}</option>
                        {locations.map((location) => (
                          <option key={location.id} value={location.id}>
                            {location.name} · {location.code}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="sc-po-field">
                      <FieldLabel>{t("PO number")}</FieldLabel>
                      <input
                        value={poNumber}
                        onChange={(event) => setPoNumber(event.target.value)}
                        placeholder={t("PO-2026-001")}
                        className="sc-po-input"
                      />
                    </label>
                    <label className="sc-po-field">
                      <FieldLabel>{t("Expected delivery")}</FieldLabel>
                      <input
                        type="datetime-local"
                        value={poExpectedAt}
                        onChange={(event) => setPoExpectedAt(event.target.value)}
                        className="sc-po-input"
                      />
                    </label>
                  </div>
                </section>

                <section className="sc-po-card" aria-labelledby="po-new-lines">
                  <div className="sc-po-card-head">
                    <h2 id="po-new-lines" className="sc-po-card-title">
                      {lang === "ar" ? "الأصناف" : "Items"}
                      <span className="sc-po-count">{poLines.length}</span>
                    </h2>
                  </div>

                  <div className="sc-po-lines-head" aria-hidden="true">
                    <span>{t("Product / Variant")}</span>
                    <span className="is-num">{lang === "ar" ? "الكمية المدفوعة" : "Paid qty"}</span>
                    <span className="is-num">{lang === "ar" ? "مجاني" : "Free qty"}</span>
                    <span className="is-num">{t("Unit cost")}</span>
                    <span className="is-num">{lang === "ar" ? "إجمالي السطر" : "Line total"}</span>
                    <span />
                  </div>

                  {poLines.map((line, index) => (
                    <div key={line.id} className="sc-po-line">
                      <label className="sc-po-field is-product">
                        <FieldLabel>{t("Product / Variant")}</FieldLabel>
                        <select
                          dir={nameDirection(
                            productOptions.find((option) => option.key === line.optionKey)?.title,
                          )}
                          value={line.optionKey}
                          onChange={(event) =>
                            setPoLines((current) =>
                              current.map((item) =>
                                item.id === line.id
                                  ? { ...item, optionKey: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          className="sc-po-select"
                        >
                          {productOptions.map((option) => (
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
                        <FieldLabel>{lang === "ar" ? "الكمية المدفوعة" : "Paid qty"}</FieldLabel>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={line.expectedQuantity}
                          onChange={(event) =>
                            setPoLines((current) =>
                              current.map((item) =>
                                item.id === line.id
                                  ? { ...item, expectedQuantity: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          className="sc-po-input"
                        />
                      </label>
                      <label className="sc-po-field">
                        <FieldLabel>{lang === "ar" ? "مجاني" : "Free qty"}</FieldLabel>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={line.freeQuantity}
                          onChange={(event) =>
                            setPoLines((current) =>
                              current.map((item) =>
                                item.id === line.id
                                  ? { ...item, freeQuantity: event.target.value }
                                  : item,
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
                          inputMode="decimal"
                          value={line.unitCost}
                          onChange={(event) =>
                            setPoLines((current) =>
                              current.map((item) =>
                                item.id === line.id
                                  ? { ...item, unitCost: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          className="sc-po-input"
                        />
                      </label>
                      <div className="sc-po-line-total">
                        <span className="sc-po-line-total-label">
                          {lang === "ar" ? "إجمالي السطر" : "Line total"}
                        </span>
                        <span className="sc-po-num">{money(draftLineTotal(line), poCurrency)}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={
                          lang === "ar" ? `حذف السطر ${index + 1}` : `Remove PO line ${index + 1}`
                        }
                        title={lang === "ar" ? "حذف السطر" : "Remove line"}
                        onClick={() =>
                          setPoLines((current) => current.filter((item) => item.id !== line.id))
                        }
                        className="sc-po-icon-btn"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}

                  {!poLines.length ? (
                    <p className="sc-po-empty">
                      {lang === "ar"
                        ? "لا توجد أصناف بعد. أضف سطراً لاختيار منتج."
                        : "No items yet. Add a line to pick a product."}
                    </p>
                  ) : null}

                  <div className="sc-po-lines-foot flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const option = productOptions[0];
                        if (!option) return;
                        setPoLines((current) => [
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
                    {supplierLinkedOptions.length ? (
                      <button type="button" onClick={addSupplierLinkedLines} className="sc-po-btn">
                        <Link2 className="size-4" aria-hidden="true" />{" "}
                        {lang === "ar"
                          ? `زيد منتجات هالمورّد (${supplierLinkedOptions.length})`
                          : `Add this supplier's products (${supplierLinkedOptions.length})`}
                      </button>
                    ) : null}
                  </div>
                </section>

                <section className="sc-po-card" aria-labelledby="po-new-notes">
                  <div className="sc-po-card-head">
                    <h2 id="po-new-notes" className="sc-po-card-title">
                      {t("Notes")}
                    </h2>
                  </div>
                  <div className="sc-po-fields">
                    <label className="sc-po-field">
                      <span className="sr-only">{t("Notes")}</span>
                      <input
                        value={poNotes}
                        onChange={(event) => setPoNotes(event.target.value)}
                        placeholder={t("Optional notes")}
                        className="sc-po-input"
                      />
                    </label>
                  </div>
                </section>
              </div>

              <aside className="sc-po-side">
                <section className="sc-po-card" aria-labelledby="po-new-currency">
                  <div className="sc-po-card-head">
                    <h2 id="po-new-currency" className="sc-po-card-title">
                      {t("Currency")}
                    </h2>
                  </div>
                  <div className="sc-po-fields is-two">
                    <label className="sc-po-field">
                      <FieldLabel>{t("Currency")}</FieldLabel>
                      <select
                        value={poCurrency}
                        onChange={(event) => setPoCurrency(event.target.value)}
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
                        value={poExchangeRate}
                        onChange={(event) => setPoExchangeRate(event.target.value)}
                        className="sc-po-input"
                      />
                    </label>
                  </div>
                </section>

                <section className="sc-po-card" aria-labelledby="po-new-summary">
                  <div className="sc-po-card-head">
                    <h2 id="po-new-summary" className="sc-po-card-title">
                      {lang === "ar" ? "الملخّص" : "Summary"}
                    </h2>
                  </div>
                  <div className="sc-po-fields">
                    <div className="sc-po-sum-row">
                      <span>{t("Subtotal")}</span>
                      <span className="sc-po-num">{money(poSubtotal, poCurrency)}</span>
                    </div>
                    <label className="sc-po-field">
                      <FieldLabel>{t("Discount")}</FieldLabel>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={poDiscount}
                        onChange={(event) => setPoDiscount(event.target.value)}
                        className="sc-po-input"
                      />
                    </label>
                    <label className="sc-po-field">
                      <FieldLabel>{t("VAT / Tax")}</FieldLabel>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={poTax}
                        onChange={(event) => setPoTax(event.target.value)}
                        className="sc-po-input"
                      />
                    </label>
                    <label className="sc-po-field">
                      <FieldLabel>{t("Shipping")}</FieldLabel>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={poShipping}
                        onChange={(event) => setPoShipping(event.target.value)}
                        className="sc-po-input"
                      />
                    </label>
                    <div className="sc-po-sum-row is-total">
                      <span>{t("Estimated total")}</span>
                      <span className="sc-po-num">
                        {money(
                          Math.max(
                            0,
                            poSubtotal -
                              Number(poDiscount || 0) +
                              Number(poTax || 0) +
                              Number(poShipping || 0),
                          ),
                          poCurrency,
                        )}
                      </span>
                    </div>
                    <div className="sc-po-sum-hint">
                      {t("Subtotal − discount + tax + shipping")}
                    </div>
                  </div>
                </section>
              </aside>
            </div>

            <div className="sc-po-savebar">
              <div className="sc-po-savebar-actions">
                <button type="button" onClick={closePanel} disabled={saving} className="sc-po-btn">
                  {lang === "ar" ? "إلغاء" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => void savePo()}
                  disabled={saving}
                  className="sc-po-btn is-primary"
                >
                  {t("Save PO draft")}
                </button>
              </div>
            </div>
          </fieldset>
        </div>
      ) : null}

      {purchaseOrdersMode ? (
        <div className="sc-po-page">
          <section className="sc-list-panel" aria-label={t("Purchase orders")}>
            <dl className="sc-po-metrics">
              {[
                {
                  label: "Open purchase orders",
                  value: openPos,
                  detail: "Ordered or partially received",
                },
                {
                  label: "Expected units",
                  value: purchaseOrders.reduce((sum, po) => sum + po.expectedUnits, 0),
                  detail: "Across loaded purchase orders",
                },
                {
                  label: "Draft POs",
                  value: purchaseOrders.filter((po) => po.status === "draft").length,
                  detail: "Waiting to be submitted",
                },
                {
                  label: "Active suppliers",
                  value: suppliers.length,
                  detail: "Available for new POs",
                },
              ].map((metric) => (
                <div key={metric.label} className="sc-po-metric">
                  <dt>{t(metric.label)}</dt>
                  <dd>
                    <b className="sc-po-num">{metric.value.toLocaleString("en-US")}</b>
                    <span>{t(metric.detail)}</span>
                  </dd>
                </div>
              ))}
            </dl>

            <ListStatusTabs
              label="Filter purchase orders by status"
              value={poStatusFilter}
              onChange={setPoStatusFilter}
              tabs={[
                {
                  value: "all",
                  label: lang === "ar" ? "الكل" : "All",
                  count: purchaseOrders.length,
                },
                ...PO_STATUS_TABS.map((status) => ({
                  value: status,
                  label: purchaseOrderStatusLabel(status, lang),
                  count: purchaseOrders.filter((po) => po.status === status).length,
                })),
              ]}
            />

            <div className="sc-list-toolbar" role="group" aria-label={t("Purchase order filters")}>
              <div className="sc-list-search">
                <Search aria-hidden="true" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label={t("Search PO number or supplier")}
                  placeholder={t("Search PO number or supplier")}
                  className="sc-list-control"
                />
              </div>
              <div className="sc-list-filters">
                <div className="sc-list-select is-plain">
                  <select
                    value={poStatusFilter}
                    onChange={(event) => setPoStatusFilter(event.target.value)}
                    className="sc-list-control"
                    aria-label={t("Filter purchase orders by status")}
                  >
                    <option value="all">{t("All statuses")}</option>
                    {Object.keys(PURCHASE_ORDER_STATUS).map((status) => (
                      <option key={status} value={status}>
                        {purchaseOrderStatusLabel(status, lang)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sc-list-select is-plain">
                  <select
                    value={poSupplierFilter}
                    onChange={(event) => setPoSupplierFilter(event.target.value)}
                    className="sc-list-control"
                    aria-label={t("Filter purchase orders by supplier")}
                  >
                    <option value="all">{t("All suppliers")}</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sc-list-select is-plain">
                  <select
                    value={poDeliveryFilter}
                    onChange={(event) => setPoDeliveryFilter(event.target.value)}
                    className="sc-list-control"
                    aria-label={t("Filter purchase orders by expected delivery")}
                  >
                    <option value="all">{t("All delivery dates")}</option>
                    <option value="overdue">{t("Overdue")}</option>
                    <option value="today">{t("Due today")}</option>
                    <option value="next7">{t("Next 7 days")}</option>
                    <option value="unscheduled">{t("No delivery date")}</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={clearPoFilters}
                  disabled={!poFiltersActive}
                  className="sc-list-text-button"
                >
                  {t("Clear filters")}
                </button>
              </div>
            </div>

            {refreshing ? (
              <div className="sc-list-updating" role="status">
                <Loader2 aria-hidden="true" />
                {lang === "ar" ? "جارٍ التحديث…" : "Updating…"}
              </div>
            ) : null}

            <ul className="sc-po-cards">
              {filteredPurchaseOrders.map((po) => (
                <li key={po.id}>
                  <div className="sc-po-card-row">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/purchase-orders/${po.id}`)}
                        className="sc-po-list-link"
                      >
                        <bdi>{po.poNumber}</bdi>
                      </button>
                      <div className="sc-po-list-supplier">
                        <bdi>{po.supplierName}</bdi>
                      </div>
                      <div className="sc-po-list-sub">
                        <bdi>{po.locationName}</bdi> · {po.currency}
                      </div>
                    </div>
                    <PurchaseOrderStatus status={po.status} />
                  </div>

                  <dl className="sc-po-list-units">
                    <div>
                      <dt>{t("Ordered")}</dt>
                      <dd>{po.expectedUnits}</dd>
                    </div>
                    <div>
                      <dt>{t("Received")}</dt>
                      <dd className={po.receivedUnits > 0 ? "is-received" : ""}>
                        {po.receivedUnits}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Remaining")}</dt>
                      <dd
                        className={
                          po.remainingUnits > 0 && isAwaitingStock(po) ? "is-remaining" : ""
                        }
                      >
                        {po.remainingUnits}
                      </dd>
                    </div>
                  </dl>
                  <POProgress po={po} />

                  <dl className="sc-po-list-facts">
                    <div>
                      <dt>{t("Created date")}</dt>
                      <dd>{formatDate(po.createdAt, lang)}</dd>
                    </div>
                    <div>
                      <dt>{t("Issued date")}</dt>
                      <dd>{po.orderedAt ? formatDate(po.orderedAt, lang) : "—"}</dd>
                    </div>
                    <div>
                      <dt>{t("Expected delivery")}</dt>
                      <dd className={isOverdue(po) ? "is-overdue" : ""}>
                        {po.expectedAt ? formatDate(po.expectedAt, lang) : t("not scheduled")}
                        {isOverdue(po) ? ` · ${t("Overdue")}` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Expected cost")}</dt>
                      <dd className="is-strong">{money(po.expectedCost, po.currency)}</dd>
                    </div>
                  </dl>

                  {poAction(po, "sc-po-btn w-full")}
                </li>
              ))}
            </ul>

            <div className="sc-po-list-table-wrap">
              <table className="sc-po-list-table">
                <thead>
                  <tr className="sc-list-thead-row">
                    <th>
                      {t("PO number")}
                      <span>{t("Created date")}</span>
                    </th>
                    <th>{t("Supplier")}</th>
                    <th>
                      {t("Expected delivery")}
                      <span>{t("Issued date")}</span>
                    </th>
                    <th>
                      {t("Status")}
                      <span>{t("Receiving progress")}</span>
                    </th>
                    <th className="is-num">{t("Ordered")}</th>
                    <th className="is-num">{t("Received")}</th>
                    <th className="is-num">{t("Remaining")}</th>
                    <th className="is-num">{t("Amount")}</th>
                    <th className="is-num">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPurchaseOrders.map((po) => (
                    <tr key={po.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => navigate(`/dashboard/purchase-orders/${po.id}`)}
                          className="sc-po-list-link"
                        >
                          <bdi>{po.poNumber}</bdi>
                        </button>
                        <span className="sc-po-list-sub" title={formatDateTime(po.createdAt, lang)}>
                          {formatDate(po.createdAt, lang)}
                        </span>
                      </td>
                      <td>
                        <div className="sc-po-list-supplier">
                          <bdi>{po.supplierName}</bdi>
                        </div>
                        <span className="sc-po-list-sub">
                          <bdi>{po.locationName}</bdi> · {po.currency}
                        </span>
                      </td>
                      <td>
                        {po.expectedAt ? (
                          <span
                            className={isOverdue(po) ? "is-overdue" : ""}
                            title={formatDateTime(po.expectedAt, lang)}
                          >
                            {formatDate(po.expectedAt, lang)}
                            {isOverdue(po) ? ` · ${t("Overdue")}` : ""}
                          </span>
                        ) : (
                          "—"
                        )}
                        <span
                          className="sc-po-list-sub"
                          title={po.orderedAt ? formatDateTime(po.orderedAt, lang) : undefined}
                        >
                          {po.orderedAt ? formatDate(po.orderedAt, lang) : "—"}
                        </span>
                      </td>
                      <td>
                        <PurchaseOrderStatus status={po.status} />
                        <POProgress po={po} />
                      </td>
                      <td className="is-num">{po.expectedUnits}</td>
                      <td className={`is-num ${po.receivedUnits > 0 ? "is-received" : ""}`}>
                        {po.receivedUnits}
                      </td>
                      <td
                        className={`is-num ${po.remainingUnits > 0 && isAwaitingStock(po) ? "is-remaining" : ""}`}
                      >
                        {po.remainingUnits}
                      </td>
                      <td className="is-num is-strong">{money(po.expectedCost, po.currency)}</td>
                      <td className="is-num">
                        {poAction(po, "sc-po-btn is-compact") ?? (
                          <span className="sc-po-list-sub">{t("No action")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!filteredPurchaseOrders.length ? (
              <div className="sc-po-empty">
                <p>
                  {purchaseOrders.length
                    ? lang === "ar"
                      ? "ما في أوامر شراء بتطابق هالفلاتر."
                      : "No purchase orders match these filters."
                    : t("No purchase orders yet.")}
                </p>
                {purchaseOrders.length && poFiltersActive ? (
                  <button type="button" onClick={clearPoFilters} className="sc-po-btn mt-3">
                    {t("Clear filters")}
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="sc-list-statusbar">
              <span className="sc-po-num">
                {filteredPurchaseOrders.length} {t("of")} {purchaseOrders.length}{" "}
                {t("purchase orders")}
              </span>
            </div>
          </section>
        </div>
      ) : null}

      {receivingMode && panel === "receive" ? (
        <section
          ref={receivePanelRef}
          className="rc-card rc-form"
          aria-labelledby="rc-receive-title"
        >
          <div className="rc-card-head">
            <div>
              <h2 id="rc-receive-title" className="rc-card-title">
                {t("Receive purchase order")}
              </h2>
              <div className="rc-card-sub">
                {t(
                  "Create a draft first. Stock changes only when the draft is explicitly approved.",
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={closePanel}
              disabled={saving}
              className="rc-icon-button"
              aria-label={t("Close panel")}
            >
              <X className="size-4" />
            </button>
          </div>

          <fieldset disabled={saving} className="rc-card-body grid min-w-0 gap-4">
            <div className="rc-fields">
              <label className="rc-field">
                <span className="rc-label">{t("Purchase order")}</span>
                <select
                  value={receivingPoId}
                  onChange={(event) => selectReceivingPo(event.target.value)}
                  dir={receivingPoId ? "ltr" : undefined}
                  className="rc-input"
                >
                  <option value="">{t("Select open PO")}</option>
                  {openPurchaseOrders.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} · {po.supplierName} · {po.remainingUnits} {t("remaining")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="rc-field">
                <span className="rc-label">{t("Invoice number")}</span>
                <input
                  value={invoiceNumber}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  placeholder={t("INV-001")}
                  className="rc-input"
                />
              </label>
              <label className="rc-field">
                <span className="rc-label">{t("Receiving employee")}</span>
                <span className="rc-input-icon">
                  <UserRound aria-hidden="true" />
                  <input
                    value={employeeLabel}
                    onChange={(event) => setEmployeeLabel(event.target.value)}
                    placeholder={t("Optional display name")}
                    className="rc-input"
                  />
                </span>
              </label>
            </div>

            {selectedReceivingPo ? (
              <div className="rc-lines">
                <table className="rc-table">
                  <thead>
                    <tr className="sc-list-thead-row">
                      <th>{t("Item")}</th>
                      <th className="is-num">{t("Expected")}</th>
                      <th className="is-num">{t("Remaining")}</th>
                      <th>{t("Received")}</th>
                      <th>{t("Damaged")}</th>
                      <th>{lang === "ar" ? "مرفوض" : "Rejected"}</th>
                      <th>{t("Cost")}</th>
                      <th className="is-num">{t("Difference")}</th>
                      <th className="is-num">{t("Missing")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedReceivingPo.items
                      .filter((item) => item.remainingQuantity > 0)
                      .map((item) => {
                        const draft = receivingLines[item.id];
                        if (!draft) return null;
                        const received = integerOrZero(draft.received);
                        const damaged = integerOrZero(draft.damaged);
                        let preview: ReturnType<typeof previewReceivingLine> | null = null;
                        if (
                          Number.isInteger(received) &&
                          Number.isInteger(damaged) &&
                          received + damaged > 0
                        ) {
                          try {
                            preview = previewReceivingLine({
                              remainingQuantity: item.remainingQuantity,
                              receivedQuantity: received,
                              damagedQuantity: damaged,
                              overageConfirmed: draft.overageConfirmed,
                              overageReason: draft.overageReason,
                            });
                          } catch {
                            preview = null;
                          }
                        }
                        const overage = Boolean(preview?.requiresOverageConfirmation);
                        return (
                          <tr key={item.id}>
                            <td className="is-item">
                              <div className="font-medium">{item.title}</div>
                              <span className="rc-sub rc-num">{item.sku || "—"}</span>
                              {item.freeQuantity > 0 ? (
                                <span className="rc-free">
                                  {lang === "ar"
                                    ? `منها ${item.freeQuantity} مجاني`
                                    : `${item.freeQuantity} of these are free`}
                                </span>
                              ) : null}
                              {overage ? (
                                <div className="rc-overage">
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={draft.overageConfirmed}
                                      onChange={(event) =>
                                        setReceivingLines((current) => ({
                                          ...current,
                                          [item.id]: {
                                            ...draft,
                                            overageConfirmed: event.target.checked,
                                          },
                                        }))
                                      }
                                    />
                                    {t("Confirm excess delivery")}
                                  </label>
                                  <input
                                    value={draft.overageReason}
                                    maxLength={500}
                                    aria-label={t("Reason required")}
                                    onChange={(event) =>
                                      setReceivingLines((current) => ({
                                        ...current,
                                        [item.id]: {
                                          ...draft,
                                          overageReason: event.target.value,
                                        },
                                      }))
                                    }
                                    placeholder={t("Reason required")}
                                    className="rc-input"
                                  />
                                </div>
                              ) : null}
                            </td>
                            <td className="is-num" data-label={t("Expected")}>
                              {item.expectedQuantity}
                            </td>
                            <td className="is-num" data-label={t("Remaining")}>
                              <span className="font-medium">{item.remainingQuantity}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReceivingLines((current) => ({
                                    ...current,
                                    [item.id]: {
                                      ...draft,
                                      received: String(item.remainingQuantity),
                                      damaged: "0",
                                      overageConfirmed: false,
                                      overageReason: "",
                                    },
                                  }))
                                }
                                className="rc-text-button"
                              >
                                {t("Fill remaining")}
                              </button>
                            </td>
                            <td data-label={t("Received")}>
                              <input
                                type="number"
                                min={0}
                                step={1}
                                inputMode="numeric"
                                aria-label={`${t("Received")} · ${item.title}`}
                                value={draft.received}
                                onChange={(event) =>
                                  setReceivingLines((current) => ({
                                    ...current,
                                    [item.id]: { ...draft, received: event.target.value },
                                  }))
                                }
                                className="rc-input"
                              />
                            </td>
                            <td data-label={t("Damaged")}>
                              <input
                                type="number"
                                min={0}
                                step={1}
                                inputMode="numeric"
                                aria-label={`${t("Damaged")} · ${item.title}`}
                                value={draft.damaged}
                                onChange={(event) =>
                                  setReceivingLines((current) => ({
                                    ...current,
                                    [item.id]: { ...draft, damaged: event.target.value },
                                  }))
                                }
                                className="rc-input"
                              />
                            </td>
                            <td data-label={lang === "ar" ? "مرفوض" : "Rejected"}>
                              <input
                                type="number"
                                min={0}
                                step={1}
                                inputMode="numeric"
                                aria-label={`${lang === "ar" ? "مرفوض" : "Rejected"}: ${item.title}`}
                                value={draft.rejected}
                                onChange={(event) =>
                                  setReceivingLines((current) => ({
                                    ...current,
                                    [item.id]: { ...draft, rejected: event.target.value },
                                  }))
                                }
                                className="rc-input"
                              />
                              {Number(draft.rejected) > 0 ? (
                                <input
                                  value={draft.rejectionReason}
                                  maxLength={500}
                                  aria-label={`${lang === "ar" ? "سبب الرفض" : "Rejection reason"}: ${item.title}`}
                                  placeholder={t("Reason required")}
                                  onChange={(event) =>
                                    setReceivingLines((current) => ({
                                      ...current,
                                      [item.id]: {
                                        ...draft,
                                        rejectionReason: event.target.value,
                                      },
                                    }))
                                  }
                                  className="rc-input rc-reject-reason"
                                />
                              ) : null}
                            </td>
                            <td data-label={t("Cost")}>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                inputMode="decimal"
                                aria-label={`${t("Cost")} · ${item.title}`}
                                value={draft.unitCost}
                                onChange={(event) =>
                                  setReceivingLines((current) => ({
                                    ...current,
                                    [item.id]: { ...draft, unitCost: event.target.value },
                                  }))
                                }
                                className="rc-input"
                              />
                            </td>
                            <td
                              className={`is-num ${(preview?.difference ?? 0) > 0 ? "rc-variance is-off" : ""}`}
                              data-label={t("Difference")}
                            >
                              {preview?.difference ?? "—"}
                            </td>
                            <td
                              className={`is-num ${(preview?.missingQuantity ?? 0) > 0 ? "rc-loss" : ""}`}
                              data-label={t("Missing")}
                            >
                              {preview?.missingQuantity ?? "—"}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rc-note">
                {t("Select an open PO to load expected and remaining quantities.")}
              </div>
            )}

            <label className="rc-field">
              <span className="rc-label">{t("Receiving notes")}</span>
              <input
                value={receivingNotes}
                onChange={(event) => setReceivingNotes(event.target.value)}
                placeholder={t("Optional notes")}
                className="rc-input"
              />
            </label>

            <div className="rc-note">
              <AlertTriangle aria-hidden="true" />
              <span>
                {lang === "ar"
                  ? "الكمية المستلمة تعني الوحدات الصالحة فقط. الوحدات التالفة تُسجَّل لحالها وما بتزيد المخزون. أي كمية زيادة عن أمر الشراء بدها تأشير المربّع وسبب، والسيرفر بيتحقق منها مرة تانية عند الاعتماد."
                  : t(
                      "Received quantity means usable units only. Damaged units are recorded separately and do not increase stock. Any physical overdelivery requires the checkbox and a reason, and the server validates it again during approval.",
                    )}
              </span>
            </div>

            <div className="rc-form-actions">
              <button
                type="button"
                onClick={closePanel}
                disabled={saving}
                className="dashboard-button"
              >
                {lang === "ar" ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={() => void saveReceiving()}
                disabled={saving || !selectedReceivingPo}
                className="dashboard-button dashboard-button-primary"
              >
                {t("Create receiving draft")}
              </button>
            </div>
          </fieldset>
        </section>
      ) : null}

      {receivingMode ? (
        <div className="rc-overview">
          <ReadyToReceive
            purchaseOrders={openPurchaseOrders}
            onReceive={(po) => receivePo(po.id)}
            onScan={(po) => navigate(`/dashboard/receiving-scan/${po.id}`)}
            onOpenPo={(po) => navigate(`/dashboard/purchase-orders/${po.id}`)}
            onAllPos={() => navigate("/dashboard/purchase-orders")}
          />
          <ReceivedUnitsChart receivings={receivings} />
        </div>
      ) : null}

      {receivingMode ? (
        <section className="sc-list-panel" aria-label={t("Receiving / invoice history")}>
          <ListStatusTabs
            label={lang === "ar" ? "حالة الاستلام" : "Receipt status"}
            value={receiptStatusFilter}
            tabs={receiptStatusTabs}
            onChange={setReceiptStatusFilter}
          />

          <div className="sc-list-toolbar">
            <div className="sc-list-search">
              <Search aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={t("Search supplier, PO, invoice, receipt, or employee")}
                placeholder={t("Search supplier, PO, invoice, receipt, or employee")}
                className="sc-list-control"
              />
            </div>
            {query || receiptStatusFilter !== "all" ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setReceiptStatusFilter("all");
                }}
                className="sc-list-text-button"
              >
                {t("Clear filters")}
              </button>
            ) : null}
          </div>

          {refreshing ? (
            <div className="sc-list-updating" role="status">
              <Loader2 aria-hidden="true" />
              {lang === "ar" ? "جارٍ التحديث…" : "Updating…"}
            </div>
          ) : null}

          <ul className="rc-cards lg:hidden">
            {filteredReceivings.map((receipt) => (
              <li key={receipt.id}>
                <div className="rc-card-row">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => navigate(`/dashboard/receivings/${receipt.id}`)}
                      className="rc-link rc-num"
                    >
                      {t("Receipt #")} {receipt.receiptNumber}
                    </button>
                    <div className="rc-queue-meta">
                      <bdi>{receipt.supplierName}</bdi>
                      <span>
                        {lang === "ar" ? "أمر الشراء" : t("PO")} <bdi>{receipt.poNumber}</bdi>
                      </span>
                    </div>
                  </div>
                  <ReceiptStatus status={receipt.status} />
                </div>
                <dl className="rc-facts">
                  <div>
                    <dt>{t("Received")}</dt>
                    <dd className={receipt.stockUnits > 0 ? "rc-gain" : ""}>
                      <bdi dir="ltr">
                        {receipt.stockUnits > 0 ? `+${receipt.stockUnits}` : receipt.stockUnits}
                      </bdi>
                    </dd>
                  </div>
                  <div>
                    <dt>{t("Damaged")}</dt>
                    <dd className={receipt.damagedUnits > 0 ? "rc-loss" : ""}>
                      {receipt.damagedUnits}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("Invoice")}</dt>
                    <dd>{receipt.invoiceNumber || "—"}</dd>
                  </div>
                </dl>
                <div className="rc-queue-meta mt-2">
                  <bdi>{receipt.employee}</bdi>
                  <span>{formatDateTime(receipt.receivedAt, lang)}</span>
                </div>
                <div className="rc-card-actions">
                  <button
                    type="button"
                    onClick={() => navigate(`/dashboard/receivings/${receipt.id}`)}
                    className="dashboard-button"
                  >
                    {t("Open receiving")}
                  </button>
                  {receipt.status === "draft" ? (
                    <button
                      type="button"
                      onClick={() => void approve(receipt)}
                      disabled={saving}
                      className="dashboard-button dashboard-button-primary"
                    >
                      <CheckCircle2 className="size-3.5" /> {t("Approve")}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto lg:block">
            <table className="rc-table min-w-[960px]">
              <thead>
                <tr className="sc-list-thead-row">
                  <th>{t("Receipt")}</th>
                  <th>{t("Supplier / PO")}</th>
                  <th>{t("Invoice")}</th>
                  <th className="is-num">{t("Received")}</th>
                  <th className="is-num">{t("Damaged")}</th>
                  <th>{t("Employee")}</th>
                  <th>{t("Date / time")}</th>
                  <th>{t("Status")}</th>
                  <th className="text-end">{t("Action")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredReceivings.map((receipt) => (
                  <tr key={receipt.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/receivings/${receipt.id}`)}
                        className="rc-link rc-num"
                        aria-label={`${t("Receipt #")} ${receipt.receiptNumber}`}
                      >
                        #{receipt.receiptNumber}
                      </button>
                    </td>
                    <td className="max-w-[16rem]">
                      <div className="truncate font-medium">
                        <bdi>{receipt.supplierName}</bdi>
                      </div>
                      <span className="rc-sub truncate">
                        {lang === "ar" ? "أمر الشراء" : t("PO")} <bdi>{receipt.poNumber}</bdi>
                      </span>
                    </td>
                    <td className="rc-num">{receipt.invoiceNumber || "—"}</td>
                    <td className={`is-num ${receipt.stockUnits > 0 ? "rc-gain" : ""}`}>
                      <bdi dir="ltr">
                        {receipt.stockUnits > 0 ? `+${receipt.stockUnits}` : receipt.stockUnits}
                      </bdi>
                    </td>
                    <td className={`is-num ${receipt.damagedUnits > 0 ? "rc-loss" : ""}`}>
                      {receipt.damagedUnits}
                    </td>
                    <td className="max-w-[12rem] truncate">
                      <bdi>{receipt.employee}</bdi>
                    </td>
                    <td className="whitespace-nowrap rc-muted rc-num">
                      {formatDateTime(receipt.receivedAt, lang)}
                    </td>
                    <td>
                      <ReceiptStatus status={receipt.status} />
                    </td>
                    <td>
                      <div className="rc-row-actions">
                        <button
                          type="button"
                          onClick={() => navigate(`/dashboard/receivings/${receipt.id}`)}
                          className="rc-text-button"
                        >
                          {t("Open")}
                        </button>
                        {receipt.status === "draft" ? (
                          <button
                            type="button"
                            onClick={() => void approve(receipt)}
                            disabled={saving}
                            className="rc-text-button"
                          >
                            {t("Approve")}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!filteredReceivings.length ? (
            <div className="rc-empty">
              <div className="rc-empty-title">
                {receivings.length
                  ? lang === "ar"
                    ? "ما في استلام بيطابق هالفلاتر"
                    : "No receipts match these filters"
                  : t("No receiving history yet.")}
              </div>
              <div className="rc-empty-text">
                {receivings.length
                  ? lang === "ar"
                    ? "امسح الفلاتر أو جرّب بحث تاني."
                    : "Clear the filters or try another search."
                  : lang === "ar"
                    ? "استلم أمر شراء صادر لتبدأ. كل إيصال بيطلع هون مع الفاتورة والموظف والكميات."
                    : "Receive an issued purchase order to start. Every receipt lands here with its invoice, employee and quantities."}
              </div>
              {receivings.length ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setReceiptStatusFilter("all");
                  }}
                  className="dashboard-button"
                >
                  {t("Clear filters")}
                </button>
              ) : openPurchaseOrders.length ? (
                <button
                  type="button"
                  onClick={() => openPanel("receive")}
                  className="dashboard-button dashboard-button-primary"
                >
                  {t("Receive PO")}
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="sc-list-statusbar">
            <span className="rc-num">
              {lang === "ar"
                ? `معروض ${filteredReceivings.length} من ${receivings.length} إيصال`
                : `Showing ${filteredReceivings.length} of ${receivings.length} receipts`}
            </span>
            <span className="rc-num">
              {lang === "ar"
                ? `${receivedUnits.toLocaleString(dashboardLocale(lang))} وحدة معتمدة بالمخزون · ${suppliers.length} مورّد نشط`
                : `${receivedUnits.toLocaleString(dashboardLocale(lang))} usable units approved · ${suppliers.length} active suppliers`}
            </span>
          </div>
        </section>
      ) : null}

      {receivingMode && selectedReceipt ? (
        <section className="rc-card mt-4" aria-labelledby="rc-selected-title">
          <div className="rc-card-head">
            <div className="min-w-0">
              <h2 id="rc-selected-title" className="rc-card-title rc-num">
                {t("Receipt #")} {selectedReceipt.receiptNumber} {t("· Invoice")}{" "}
                {selectedReceipt.invoiceNumber}
              </h2>
              <div className="rc-card-sub">
                <bdi>{selectedReceipt.supplierName}</bdi> {t("· PO")} {selectedReceipt.poNumber} ·{" "}
                {formatDateTime(selectedReceipt.receivedAt, lang)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedReceiptId(null)}
              className="rc-icon-button"
              aria-label={t("Close panel")}
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="rc-table min-w-[900px]">
              <thead>
                <tr className="sc-list-thead-row">
                  <th>{t("Item")}</th>
                  <th className="is-num">{t("Expected")}</th>
                  <th className="is-num">{t("Remaining before")}</th>
                  <th className="is-num">{t("Received")}</th>
                  <th className="is-num">{t("Damaged")}</th>
                  <th className="is-num">{t("Missing")}</th>
                  <th className="is-num">{t("Difference")}</th>
                  <th className="is-num">{t("Cost")}</th>
                </tr>
              </thead>
              <tbody>
                {selectedReceipt.items.map((line) => (
                  <tr key={line.id}>
                    <td>
                      <div className="font-medium">{line.title}</div>
                      <span className="rc-sub rc-num">{line.sku || "—"}</span>
                      {line.overageQuantity > 0 ? (
                        <span className="rc-sub rc-variance is-off">
                          {t("Excess +")} {line.overageQuantity}: {line.overageReason}
                        </span>
                      ) : null}
                      {line.freeQuantity > 0 ? (
                        <div className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          {lang === "ar"
                            ? `منها ${line.freeQuantity} مجاني`
                            : `${line.freeQuantity} of these are free`}
                        </div>
                      ) : null}
                      {line.rejectedQuantity > 0 ? (
                        <div className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                          {lang === "ar" ? "مرفوض" : "Rejected"} {line.rejectedQuantity}:{" "}
                          {line.rejectionReason}
                        </div>
                      ) : null}
                    </td>
                    <td className="is-num">{line.expectedQuantity}</td>
                    <td className="is-num">{line.remainingQuantityBefore}</td>
                    <td className="is-num rc-gain">{line.receivedQuantity}</td>
                    <td className={`is-num ${line.damagedQuantity > 0 ? "rc-loss" : ""}`}>
                      {line.damagedQuantity}
                    </td>
                    <td className={`is-num ${line.missingQuantity > 0 ? "rc-loss" : ""}`}>
                      {line.missingQuantity}
                    </td>
                    <td className={`is-num ${line.difference > 0 ? "rc-variance is-off" : ""}`}>
                      <bdi dir="ltr">{line.difference}</bdi>
                    </td>
                    <td className="is-num">{money(line.unitCost, selectedReceiptCurrency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rc-card-foot">
            <span className="rc-num">
              {t("Approved stock:")} <b className="rc-gain">{selectedReceipt.stockUnits}</b>{" "}
              {t("· Damaged:")} <b className="rc-loss">{selectedReceipt.damagedUnits}</b>
            </span>
            {selectedReceipt.status === "approved" ? (
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-600" />
                {t("Stock and inventory movement recorded atomically")}
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      {error ? (
        <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {t("Last refresh warning:")} {error}
        </div>
      ) : null}
    </fieldset>
  );
}
