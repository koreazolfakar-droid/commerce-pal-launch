import "@/dashboard/styles/receiving.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import {
  ReadyToReceive,
  ReceiptStatus,
  ReceivedUnitsChart,
} from "@/dashboard/components/receiving/ReceivingOverview";
import { dashboardLocale, formatDateTime } from "@/dashboard/lib/format";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Loader2,
  PackageCheck,
  ScanLine,
  Plus,
  ReceiptText,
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
import { toast } from "sonner";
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

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "received" || status === "approved" || status === "closed"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
      : status === "partially_received"
        ? "bg-blue-50 text-blue-700 ring-blue-100"
        : status === "ordered"
          ? "bg-violet-50 text-violet-700 ring-violet-100"
          : status === "pending_approval"
            ? "bg-cyan-50 text-cyan-700 ring-cyan-100"
            : status === "rejected" || status === "cancelled" || status === "voided"
              ? "bg-rose-50 text-rose-700 ring-rose-100"
              : status === "draft"
                ? "bg-amber-50 text-amber-700 ring-amber-100"
                : "bg-slate-100 text-slate-600 ring-slate-200";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 ${tone}`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: typeof Boxes;
  label: string;
  value: number;
  detail: string;
}) {
  const { t } = useLanguage();
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_8px_24px_rgba(33,47,82,.04)]">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[11px] font-medium text-slate-400">{t(label)}</div>
          <div className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#14203a]">
            {value.toLocaleString()}
          </div>
        </div>
        <div className="grid size-10 place-items-center rounded-xl bg-indigo-50 text-indigo-600">
          <Icon className="size-5" />
        </div>
      </div>
      <div className="mt-2 text-[10px] text-slate-400">{t(detail)}</div>
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-1.5 text-[10px] font-bold uppercase tracking-[.08em] text-slate-400">
      {children}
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
  const selectedReceipt = receivings.find((receipt) => receipt.id === selectedReceiptId) ?? null;

  const filteredPurchaseOrders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return purchaseOrders.filter((po) => {
      const matchesSearch =
        !needle || `${po.poNumber} ${po.supplierName} ${po.status}`.toLowerCase().includes(needle);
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
  }, [poDeliveryFilter, poStatusFilter, poSupplierFilter, purchaseOrders, query]);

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
        `Submit PO ${po.poNumber} for approval? Draft lines will be locked until review.`,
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
        `Approve receipt #${receipt.receiptNumber} for PO ${receipt.poNumber}? This will add ${receipt.stockUnits} usable unit(s) to stock and record purchase movements.`,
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
        <Loader2 className="size-6 animate-spin text-indigo-600" />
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

      {purchaseOrdersMode ? (
        <div className="dashboard-summary-grid mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {purchaseOrdersMode ? (
            <>
              <StatCard
                icon={ClipboardList}
                label={t("Open purchase orders")}
                value={openPos}
                detail="Ordered or partially received"
              />
              <StatCard
                icon={Truck}
                label={t("Active suppliers")}
                value={suppliers.length}
                detail="Available for new POs"
              />
              <StatCard
                icon={Boxes}
                label={t("Expected units")}
                value={purchaseOrders.reduce((sum, po) => sum + po.expectedUnits, 0)}
                detail="Across loaded purchase orders"
              />
              <StatCard
                icon={ReceiptText}
                label={t("Draft POs")}
                value={purchaseOrders.filter((po) => po.status === "draft").length}
                detail="Waiting to be submitted"
              />
            </>
          ) : null}
        </div>
      ) : null}

      {panel &&
      ((purchaseOrdersMode && panel === "supplier") ||
        (purchaseOrderCreateMode && panel === "po")) ? (
        <div className="mb-5 rounded-2xl border border-indigo-100 bg-white p-4 shadow-[0_10px_28px_rgba(59,72,160,.07)] sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-[#14203a]">
                {panel === "supplier" ? t("New supplier") : t("New purchase order")}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                {panel === "po"
                  ? t(
                      "Set supplier, destination, delivery date and commercial terms before saving the draft.",
                    )
                  : t("Every record is saved as you go.")}
              </div>
            </div>
            <button
              onClick={closePanel}
              disabled={saving}
              className="grid size-8 place-items-center rounded-lg hover:bg-slate-100"
              aria-label={purchaseOrderCreateMode ? t("Back to purchase orders") : t("Close panel")}
            >
              <X className="size-4 text-slate-500" />
            </button>
          </div>

          <fieldset disabled={saving} className="min-w-0">
            {panel === "supplier" ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_220px_auto] sm:items-end">
                <label>
                  <FieldLabel>{t("Supplier")}</FieldLabel>
                  <input
                    value={supplierName}
                    onChange={(event) => setSupplierName(event.target.value)}
                    placeholder={t("Supplier name")}
                    className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <label>
                  <FieldLabel>{t("Code (optional)")}</FieldLabel>
                  <input
                    value={supplierCode}
                    onChange={(event) => setSupplierCode(event.target.value)}
                    placeholder={t("SUP-001")}
                    className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <button
                  onClick={() => void saveSupplier()}
                  disabled={saving}
                  className="h-10 rounded-xl bg-[#5968ea] px-5 text-[11px] font-bold text-white disabled:opacity-50"
                >
                  {t("Save supplier")}
                </button>
              </div>
            ) : null}

            {panel === "po" ? (
              <div className="space-y-4">
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <label>
                    <FieldLabel>{t("Supplier")}</FieldLabel>
                    <select
                      value={poSupplierId}
                      onChange={(event) => setPoSupplierId(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                    >
                      <option value="">{t("Select supplier")}</option>
                      {suppliers.map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <FieldLabel>{t("Store / Warehouse")}</FieldLabel>
                    <select
                      value={poLocationId}
                      onChange={(event) => setPoLocationId(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                    >
                      <option value="">{t("Select destination")}</option>
                      {locations.map((location) => (
                        <option key={location.id} value={location.id}>
                          {location.name} · {location.code}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <FieldLabel>{t("PO number")}</FieldLabel>
                    <input
                      value={poNumber}
                      onChange={(event) => setPoNumber(event.target.value)}
                      placeholder={t("PO-2026-001")}
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                    />
                  </label>
                  <label>
                    <FieldLabel>{t("Expected delivery")}</FieldLabel>
                    <input
                      type="datetime-local"
                      value={poExpectedAt}
                      onChange={(event) => setPoExpectedAt(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                    />
                  </label>
                  <label>
                    <FieldLabel>{t("Currency")}</FieldLabel>
                    <select
                      value={poCurrency}
                      onChange={(event) => setPoCurrency(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                    >
                      <option value="USD">{t("USD")}</option>
                      <option value="LBP">{t("LBP")}</option>
                      <option value="EUR">{t("EUR")}</option>
                    </select>
                  </label>
                  <label>
                    <FieldLabel>{t("Exchange rate")}</FieldLabel>
                    <input
                      type="number"
                      min="0.000001"
                      step="0.000001"
                      value={poExchangeRate}
                      onChange={(event) => setPoExchangeRate(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px]"
                    />
                  </label>
                  <label className="md:col-span-2">
                    <FieldLabel>{t("Notes")}</FieldLabel>
                    <input
                      value={poNotes}
                      onChange={(event) => setPoNotes(event.target.value)}
                      placeholder={t("Optional notes")}
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                    />
                  </label>
                </div>

                <div className="space-y-2">
                  {poLines.map((line, index) => (
                    <div
                      key={line.id}
                      className="grid gap-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3 md:grid-cols-[1fr_110px_90px_130px_38px] md:items-end"
                    >
                      <label>
                        <FieldLabel>{t("Product / Variant")}</FieldLabel>
                        <select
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
                          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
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
                            <span
                              data-testid="po-line-supplier-hint"
                              className="mt-1 block text-[9px] text-indigo-600"
                            >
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
                      <label>
                        <FieldLabel>{lang === "ar" ? "الكمية المدفوعة" : "Paid qty"}</FieldLabel>
                        <input
                          type="number"
                          min={0}
                          step={1}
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
                          className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px]"
                        />
                      </label>
                      <label>
                        <FieldLabel>{lang === "ar" ? "مجاني" : "Free qty"}</FieldLabel>
                        <input
                          type="number"
                          min={0}
                          step={1}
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
                          className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px]"
                        />
                      </label>
                      <label>
                        <FieldLabel>{t("Unit cost")}</FieldLabel>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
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
                          className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px]"
                        />
                      </label>
                      <button
                        aria-label={`Remove PO line ${index + 1}`}
                        onClick={() =>
                          setPoLines((current) => current.filter((item) => item.id !== line.id))
                        }
                        className="grid size-9 place-items-center rounded-lg text-rose-500 hover:bg-rose-50"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-5">
                  <label>
                    <FieldLabel>{t("Discount")}</FieldLabel>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={poDiscount}
                      onChange={(event) => setPoDiscount(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                    />
                  </label>
                  <label>
                    <FieldLabel>{t("VAT / Tax")}</FieldLabel>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={poTax}
                      onChange={(event) => setPoTax(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                    />
                  </label>
                  <label>
                    <FieldLabel>{t("Shipping")}</FieldLabel>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={poShipping}
                      onChange={(event) => setPoShipping(event.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                    />
                  </label>
                  <div className="rounded-xl bg-white p-3 sm:col-span-2">
                    <div className="text-[9px] font-bold uppercase tracking-[.08em] text-slate-400">
                      {t("Estimated total")}
                    </div>
                    <div className="mt-1 text-lg font-bold text-[#14203a]">
                      {money(
                        Math.max(
                          0,
                          poLines.reduce((sum, line) => {
                            const qty = Number(line.expectedQuantity || 0);
                            const cost = Number(line.unitCost || 0);
                            return (
                              sum +
                              (Number.isFinite(qty) ? qty : 0) * (Number.isFinite(cost) ? cost : 0)
                            );
                          }, 0) -
                            Number(poDiscount || 0) +
                            Number(poTax || 0) +
                            Number(poShipping || 0),
                        ),
                        poCurrency,
                      )}
                    </div>
                    <div className="mt-1 text-[9px] text-slate-400">
                      {t("Subtotal − discount + tax + shipping")}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <button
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
                      className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[11px] font-bold text-slate-600"
                    >
                      <Plus className="size-3.5" /> {t("Add line")}
                    </button>
                    {supplierLinkedOptions.length ? (
                      <button
                        type="button"
                        onClick={addSupplierLinkedLines}
                        className="flex h-9 items-center gap-2 rounded-xl border border-indigo-200 px-3 text-[11px] font-bold text-indigo-600"
                      >
                        <Link2 className="size-3.5" />{" "}
                        {lang === "ar"
                          ? `زيد منتجات هالمورّد (${supplierLinkedOptions.length})`
                          : `Add this supplier's products (${supplierLinkedOptions.length})`}
                      </button>
                    ) : null}
                  </div>
                  <button
                    onClick={() => void savePo()}
                    disabled={saving}
                    className="h-10 rounded-xl bg-[#5968ea] px-5 text-[11px] font-bold text-white disabled:opacity-50"
                  >
                    {t("Save PO draft")}
                  </button>
                </div>
              </div>
            ) : null}
          </fieldset>
        </div>
      ) : null}

      {purchaseOrdersMode ? (
        <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(33,47,82,.04)]">
          <div className="mb-3 flex flex-col gap-2 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-[12px] font-bold text-[#14203a]">
                {t("Purchase order filters")}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                {t("Filter the PO list before opening an order for receiving.")}
              </div>
            </div>
            <div className="text-[10px] font-semibold text-slate-400">
              {filteredPurchaseOrders.length} {t("of")} {purchaseOrders.length}{" "}
              {t("purchase orders")}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.4fr)_minmax(150px,.8fr)_minmax(180px,1fr)_minmax(160px,.8fr)_auto]">
            <label className="relative">
              <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Search PO number or supplier")}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white ps-9 pe-3 text-[11px] outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100/60"
              />
            </label>

            <select
              value={poStatusFilter}
              onChange={(event) => setPoStatusFilter(event.target.value)}
              className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600 outline-none focus:border-indigo-400"
              aria-label={t("Filter purchase orders by status")}
            >
              <option value="all">{t("All statuses")}</option>
              <option value="draft">{t("Draft")}</option>
              <option value="pending_approval">{t("Pending approval")}</option>
              <option value="approved">{t("Approved")}</option>
              <option value="ordered">{t("Issued")}</option>
              <option value="partially_received">{t("Partially received")}</option>
              <option value="received">{t("Received")}</option>
              <option value="closed">{t("Closed")}</option>
              <option value="rejected">{t("Rejected")}</option>
              <option value="cancelled">{t("Cancelled")}</option>
            </select>

            <select
              value={poSupplierFilter}
              onChange={(event) => setPoSupplierFilter(event.target.value)}
              className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600 outline-none focus:border-indigo-400"
              aria-label={t("Filter purchase orders by supplier")}
            >
              <option value="all">{t("All suppliers")}</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>

            <select
              value={poDeliveryFilter}
              onChange={(event) => setPoDeliveryFilter(event.target.value)}
              className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600 outline-none focus:border-indigo-400"
              aria-label={t("Filter purchase orders by expected delivery")}
            >
              <option value="all">{t("All delivery dates")}</option>
              <option value="overdue">{t("Overdue")}</option>
              <option value="today">{t("Due today")}</option>
              <option value="next7">{t("Next 7 days")}</option>
              <option value="unscheduled">{t("No delivery date")}</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setQuery("");
                setPoStatusFilter("all");
                setPoSupplierFilter("all");
                setPoDeliveryFilter("all");
              }}
              disabled={
                !query &&
                poStatusFilter === "all" &&
                poSupplierFilter === "all" &&
                poDeliveryFilter === "all"
              }
              className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-4 text-[11px] font-bold text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("Clear filters")}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[9px] font-semibold text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-violet-500" /> {t("Issued")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-blue-500" /> {t("Partially received")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-emerald-500" /> {t("Received")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-amber-500" /> {t("Draft")}
            </span>
          </div>
        </div>
      ) : null}

      {purchaseOrdersMode ? (
        <div className="mb-5 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_8px_24px_rgba(33,47,82,.04)]">
          <div className="flex items-center justify-between border-b border-slate-100 p-4">
            <div>
              <div className="text-[14px] font-bold text-[#14203a]">{t("Purchase orders")}</div>
              <div className="mt-1 text-[10px] text-slate-400">
                {t("Supplier, ordered quantity, cost, and remaining usable quantity")}
              </div>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-500">
              {filteredPurchaseOrders.length}
            </span>
          </div>
          <div className="divide-y divide-slate-100 lg:hidden">
            {filteredPurchaseOrders.map((po) => {
              const progress = purchaseOrderProgress(po);
              return (
                <article key={po.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/purchase-orders/${po.id}`)}
                        className="text-start text-[12px] font-bold text-indigo-600 hover:underline"
                      >
                        {po.poNumber}
                      </button>
                      <div className="mt-1 truncate text-[10px] font-semibold text-slate-600">
                        {po.supplierName}
                      </div>
                      <div className="mt-1 text-[9px] text-slate-400">
                        {po.locationName} {t("· Expected")}{" "}
                        {po.expectedAt
                          ? new Date(po.expectedAt).toLocaleDateString()
                          : t("not scheduled")}
                      </div>
                    </div>
                    <StatusBadge status={po.status} />
                  </div>

                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-[9px] font-semibold text-slate-400">
                      <span>{t("Receiving progress")}</span>
                      <span>{progress}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-[width]"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-slate-50 p-2">
                      <div className="text-[9px] text-slate-400">{t("Expected")}</div>
                      <div className="text-[12px] font-bold text-slate-700">{po.expectedUnits}</div>
                    </div>
                    <div className="rounded-lg bg-emerald-50 p-2">
                      <div className="text-[9px] text-emerald-500">{t("Received")}</div>
                      <div className="text-[12px] font-bold text-emerald-700">
                        {po.receivedUnits}
                      </div>
                    </div>
                    <div className="rounded-lg bg-indigo-50 p-2">
                      <div className="text-[9px] text-indigo-500">{t("Remaining")}</div>
                      <div className="text-[12px] font-bold text-indigo-700">
                        {po.remainingUnits}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[9px] text-slate-400">{t("Expected cost")}</div>
                      <div className="text-[11px] font-bold text-slate-700">
                        {money(po.expectedCost, po.currency)}
                      </div>
                    </div>
                    {po.status === "draft" ? (
                      <button
                        onClick={() => void submitPo(po)}
                        disabled={saving}
                        className="h-8 rounded-lg border border-indigo-100 bg-indigo-50 px-3 text-[10px] font-bold text-indigo-700 disabled:opacity-50"
                      >
                        {t("Submit PO")}
                      </button>
                    ) : po.status === "ordered" || po.status === "partially_received" ? (
                      <button
                        onClick={() => navigate(`/dashboard/receiving/${po.id}`)}
                        className="h-8 rounded-lg bg-[#5968ea] px-3 text-[10px] font-bold text-white"
                      >
                        {t("Receive PO")}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[1240px] text-start">
              <thead className="bg-[#fafbfe] text-[9px] uppercase tracking-[.1em] text-slate-400">
                <tr>
                  <th className="px-5 py-3">{t("PO number")}</th>
                  <th className="px-3 py-3">{t("Created date")}</th>
                  <th className="px-3 py-3">{t("Supplier")}</th>
                  <th className="px-3 py-3">{t("Expected delivery")}</th>
                  <th className="px-3 py-3">{t("Issued date")}</th>
                  <th className="px-3 py-3">{t("Status")}</th>
                  <th className="px-3 py-3">{t("Amount")}</th>
                  <th className="px-3 py-3">{t("Progress")}</th>
                  <th className="px-5 py-3 text-end">{t("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredPurchaseOrders.map((po) => (
                  <tr
                    key={po.id}
                    className="border-t border-slate-100 transition hover:bg-[#fbfcff]"
                  >
                    <td className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/purchase-orders/${po.id}`)}
                        className="text-start text-[11px] font-bold text-indigo-600 hover:underline"
                      >
                        {po.poNumber}
                      </button>
                      <div className="mt-0.5 text-[9px] text-slate-400">
                        {po.expectedUnits} {t("ordered units")}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-[10px] text-slate-500">
                      {new Date(po.createdAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-[11px] font-semibold text-slate-700">
                        {po.supplierName}
                      </div>
                      <div className="mt-0.5 text-[9px] text-slate-400">
                        {po.locationName} · {po.currency}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-[10px] text-slate-500">
                      {po.expectedAt ? (
                        <div>
                          <div>{new Date(po.expectedAt).toLocaleString()}</div>
                          {new Date(po.expectedAt).getTime() < Date.now() &&
                          !["received", "closed", "cancelled"].includes(po.status) ? (
                            <div className="mt-1 text-[9px] font-bold text-rose-600">
                              {t("Overdue")}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-3 text-[10px] text-slate-500">
                      {po.orderedAt ? new Date(po.orderedAt).toLocaleString() : "—"}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={po.status} />
                    </td>
                    <td className="px-3 py-3 text-[11px] font-bold text-slate-700">
                      {money(po.expectedCost, po.currency)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="min-w-32">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="text-[9px] font-bold text-slate-500">
                            {purchaseOrderProgress(po)}%
                          </span>
                          <span className="text-[9px] text-slate-400">
                            {po.receivedUnits} {t("received ·")} {po.remainingUnits} {t("left")}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${purchaseOrderProgress(po)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-end">
                      {po.status === "draft" ? (
                        <button
                          onClick={() => void submitPo(po)}
                          disabled={saving}
                          className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-1.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                        >
                          {t("Submit PO")}
                        </button>
                      ) : po.status === "ordered" || po.status === "partially_received" ? (
                        <button
                          onClick={() => navigate(`/dashboard/receiving/${po.id}`)}
                          className="rounded-lg bg-[#5968ea] px-3 py-1.5 text-[10px] font-bold text-white hover:bg-[#4f5edb]"
                        >
                          {t("Receive")}
                        </button>
                      ) : (
                        <span className="text-[9px] font-semibold text-slate-400">
                          {t("No action")}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!filteredPurchaseOrders.length ? (
            <div className="px-6 py-10 text-center text-[11px] text-slate-400">
              {t("No purchase orders yet.")}
            </div>
          ) : null}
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
                      <span>{receipt.supplierName}</span>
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
                      <div className="truncate font-medium">{receipt.supplierName}</div>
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
                {selectedReceipt.supplierName} {t("· PO")} {selectedReceipt.poNumber} ·{" "}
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
                        <div className="mt-1 text-[10px] font-semibold text-emerald-700">
                          {lang === "ar"
                            ? `منها ${line.freeQuantity} مجاني`
                            : `${line.freeQuantity} of these are free`}
                        </div>
                      ) : null}
                      {line.rejectedQuantity > 0 ? (
                        <div className="mt-1 text-[10px] font-semibold text-amber-600">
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
                      {line.difference}
                    </td>
                    <td className="is-num">{money(line.unitCost)}</td>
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
        <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-[11px] text-amber-700">
          {t("Last refresh warning:")} {error}
        </div>
      ) : null}
    </fieldset>
  );
}
