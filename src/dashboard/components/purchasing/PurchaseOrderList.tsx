import PurchaseOrderStatus from "@/dashboard/components/purchasing/PurchaseOrderStatus";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import FilterPanel from "@/dashboard/components/page/FilterPanel";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import StageStrip, { type Stage } from "@/dashboard/components/page/StageStrip";
import type { PurchaseOrderSummary, ReceivingWorkspace } from "@/dashboard/data/receiving";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime, formatDayMonth } from "@/dashboard/lib/format";
import { purchaseOrderStatusLabel } from "@/dashboard/lib/purchaseOrderStatus";
import {
  isPurchaseOrderOverdue,
  money,
  purchaseOrderProgress,
  usuallyLateSuppliers,
} from "@/dashboard/lib/receivingWorkspace";
import { localizeMessage } from "@/dashboard/lib/toast";
import { ClipboardList, Clock, Package, Plus, RefreshCw, Search, Users } from "lucide-react";
import { useMemo } from "react";
import "@/dashboard/styles/purchase-orders.css";

/** The way of an order, in order. */
const STAGES = [
  "draft",
  "pending_approval",
  "approved",
  "ordered",
  "partially_received",
  "received",
];
/** Where an order can end apart from "received"; shown once there is one. */
const ENDINGS = ["closed", "rejected", "cancelled"];
/** Before an order is issued nothing can arrive, so it has no progress. */
const NOT_ISSUED = ["draft", "pending_approval", "approved", "rejected", "cancelled"];

function matchesDelivery(po: PurchaseOrderSummary, filter: string) {
  if (filter === "all") return true;
  if (filter === "overdue") return isPurchaseOrderOverdue(po);
  if (filter === "unscheduled") return po.expectedAt === null;
  if (!po.expectedAt) return false;
  const now = new Date();
  const expected = new Date(po.expectedAt);
  if (filter === "today") return expected.toDateString() === now.toDateString();
  const nextSevenDays = new Date(now);
  nextSevenDays.setDate(nextSevenDays.getDate() + 7);
  return filter === "next7" ? expected >= now && expected <= nextSevenDays : false;
}

/** The purchase orders: where each stands, what is late, and its next step. */
export default function PurchaseOrderList({
  workspace,
  busy,
  refreshing,
  error,
  onRefresh,
  onNavigate,
  onAddSupplier,
  onSubmit,
  onApprove,
  onReceive,
  onCreate,
}: {
  workspace: ReceivingWorkspace | null;
  busy: boolean;
  refreshing: boolean;
  error: string;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
  onAddSupplier: () => void;
  onSubmit: (po: PurchaseOrderSummary) => void;
  onApprove: (po: PurchaseOrderSummary) => void;
  onReceive: (po: PurchaseOrderSummary) => void;
  onCreate: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const phone = useMediaQuery("(max-width: 1023px)");
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [poStatusFilter, setPoStatusFilter] = useDashboardQueryState<string>("status", "all");
  const [poSupplierFilter, setPoSupplierFilter] = useDashboardQueryState<string>("supplier", "all");
  const [poDeliveryFilter, setPoDeliveryFilter] = useDashboardQueryState<string>("delivery", "all");

  const purchaseOrders = useMemo(() => workspace?.purchaseOrders ?? [], [workspace]);
  const suppliers = workspace?.suppliers.filter((supplier) => supplier.isActive) ?? [];
  const isAdmin = workspace?.role === "admin";
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return purchaseOrders.filter(
      (po) =>
        (poStatusFilter === "all" || po.status === poStatusFilter) &&
        (poSupplierFilter === "all" || po.supplierId === poSupplierFilter) &&
        matchesDelivery(po, poDeliveryFilter) &&
        `${po.poNumber} ${po.supplierName} ${po.status} ${purchaseOrderStatusLabel(po.status, lang)}`
          .toLowerCase()
          .includes(needle),
    );
  }, [lang, poDeliveryFilter, poStatusFilter, poSupplierFilter, purchaseOrders, query]);

  const filterCount = [poSupplierFilter, poDeliveryFilter].filter(
    (value) => value !== "all",
  ).length;
  const filtered = Boolean(query) || poStatusFilter !== "all" || filterCount > 0;
  const clearFilters = () => {
    setQuery("");
    setPoStatusFilter("all");
    setPoSupplierFilter("all");
    setPoDeliveryFilter("all");
  };
  const clear = filtered ? (
    <button type="button" className="sc-link" onClick={clearFilters}>
      {t("Clear filters")}
    </button>
  ) : null;

  const count = (status: string) => purchaseOrders.filter((po) => po.status === status).length;
  const stages: Stage<string>[] = [
    ...STAGES,
    ...ENDINGS.filter((status) => count(status) > 0 || poStatusFilter === status),
  ].map((status) => ({
    value: status,
    label: purchaseOrderStatusLabel(status, lang),
    count: workspace ? count(status) : null,
    end: ENDINGS.includes(status),
  }));

  const supplierOptions = [
    { value: "all", label: ar ? "كل الموردين" : t("All suppliers") },
    ...suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name })),
  ];
  const deliveryOptions = [
    { value: "all", label: ar ? "موعد الاستلام" : "Delivery date" },
    { value: "overdue", label: t("Overdue") },
    { value: "today", label: t("Due today") },
    { value: "next7", label: t("Next 7 days") },
    { value: "unscheduled", label: t("No delivery date") },
  ];
  const supplierFilterLabel = t("Filter purchase orders by supplier");
  const deliveryFilterLabel = t("Filter purchase orders by expected delivery");

  const overdue = purchaseOrders.filter((po) => isPurchaseOrderOverdue(po)).length;
  const late = useMemo(
    () => usuallyLateSuppliers(purchaseOrders, workspace?.receivings ?? []),
    [purchaseOrders, workspace],
  );
  const overdueText = ar
    ? `${overdue === 1 ? "أمر شراء واحد متأخر" : overdue === 2 ? "أمرين شراء متأخرين" : `${overdue} أوامر شراء متأخرة`} عن موعد الاستلام${late.length ? "، ومورّدين بيتأخروا عادة: " : ""}`
    : `${overdue} ${overdue === 1 ? "purchase order is" : "purchase orders are"} past the delivery date${late.length ? ", from suppliers that are usually late: " : ""}`;
  const showOverdue = () => setPoDeliveryFilter(poDeliveryFilter === "overdue" ? "all" : "overdue");

  const openPo = (po: PurchaseOrderSummary) => onNavigate(`/dashboard/purchase-orders/${po.id}`);
  /** The one next step an order allows from the list, if any. */
  const nextStep = (po: PurchaseOrderSummary) => {
    const step =
      po.status === "draft"
        ? { label: ar ? "إرسال" : "Submit", name: t("Submit PO"), run: onSubmit }
        : po.status === "pending_approval" && isAdmin
          ? { label: ar ? "موافقة" : "Approve", name: t("Approve PO"), run: onApprove }
          : po.status === "ordered" || po.status === "partially_received"
            ? { label: t("Receive"), name: t("Receive PO"), run: onReceive }
            : null;
    return step ? (
      <button
        type="button"
        className="sc-btn is-small"
        disabled={busy}
        aria-label={`${step.name} ${po.poNumber}`}
        onClick={(event) => {
          event.stopPropagation();
          step.run(po);
        }}
      >
        {step.label}
      </button>
    ) : null;
  };
  const delivery = (po: PurchaseOrderSummary) => (
    <span
      className={isPurchaseOrderOverdue(po) ? "sc-bad" : undefined}
      title={[
        po.expectedAt && `${t("Expected delivery")}: ${formatDateTime(po.expectedAt, lang)}`,
        po.orderedAt && `${t("Issued date")}: ${formatDateTime(po.orderedAt, lang)}`,
      ]
        .filter(Boolean)
        .join("\n")}
    >
      {po.expectedAt ? formatDayMonth(po.expectedAt, lang) : "—"}
      {isPurchaseOrderOverdue(po) ? ` · ${t("Overdue")}` : ""}
    </span>
  );
  const progress = (po: PurchaseOrderSummary) => (
    <span
      className="sc-pu-progress"
      title={`${t("Remaining")}: ${po.remainingUnits}`}
      role="progressbar"
      aria-label={`${t("Receiving progress")} · ${po.poNumber}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={purchaseOrderProgress(po)}
      aria-valuetext={
        ar
          ? `${po.receivedUnits} من ${po.expectedUnits}`
          : `${po.receivedUnits} of ${po.expectedUnits}`
      }
    >
      <span className="sc-bar">
        <i style={{ inlineSize: `${purchaseOrderProgress(po)}%` }} />
      </span>
      {phone ? (
        <bdi dir="ltr">
          {po.receivedUnits}/{po.expectedUnits}
        </bdi>
      ) : (
        <span>
          {po.receivedUnits} {t("of")} {po.expectedUnits}
        </span>
      )}
    </span>
  );
  const manyPlaces = new Set(purchaseOrders.map((po) => po.locationName)).size > 1;

  return (
    <div className="sc-page has-late-actions sc-purchases" aria-busy={busy || refreshing}>
      <PageHeader
        eyebrow="Commerce / Operations"
        title={ar ? "المشتريات" : "Purchase Orders"}
        description="Create, submit, filter and track supplier purchase orders before stock intake."
      >
        {phone ? null : (
          <>
            <button
              type="button"
              className="sc-btn is-ghost"
              onClick={() => onNavigate("/dashboard/suppliers")}
            >
              <Users aria-hidden="true" />
              {t("Suppliers")}
            </button>
            <button
              type="button"
              className="sc-btn"
              onClick={() => onNavigate("/dashboard/receiving")}
            >
              <Package aria-hidden="true" />
              {ar ? "استلام بضاعة" : "Receive goods"}
            </button>
            <button
              type="button"
              className="sc-btn is-primary"
              onClick={onCreate}
              disabled={!workspace || busy || refreshing || !suppliers.length}
            >
              <Plus aria-hidden="true" />
              {t("New PO")}
            </button>
          </>
        )}
      </PageHeader>

      <StageStrip
        label="Filter purchase orders by status"
        stages={stages}
        value={poStatusFilter}
        all={{
          value: "all",
          label: ar ? "الكل" : "All statuses",
          count: workspace ? purchaseOrders.length : null,
        }}
        onChange={setPoStatusFilter}
      />

      {overdue && phone ? (
        <button
          type="button"
          className="sc-notice sc-purchases-late"
          aria-pressed={poDeliveryFilter === "overdue"}
          onClick={showOverdue}
        >
          <Clock aria-hidden="true" />
          <span className="grow">
            {ar
              ? overdue === 1
                ? "أمر شراء متأخر"
                : overdue === 2
                  ? "أمرين شراء متأخرين"
                  : `${overdue} أوامر شراء متأخرة`
              : `${overdue} overdue ${overdue === 1 ? "order" : "orders"}`}
          </span>
        </button>
      ) : overdue ? (
        <div className="sc-notice sc-purchases-late">
          <Clock aria-hidden="true" />
          <span className="grow">
            {overdueText}
            <bdi>{late.join(ar ? "، " : ", ")}</bdi>
          </span>
          <button type="button" className="sc-link" onClick={showOverdue}>
            {poDeliveryFilter === "overdue" ? t("View all") : ar ? "عرض" : "View"}
          </button>
        </div>
      ) : null}

      {workspace && !suppliers.length ? (
        <div className="sc-notice" data-tone="neutral">
          <Users aria-hidden="true" />
          <span className="grow">
            {ar
              ? "ضيف مورّد أول لتقدر تعمل أمر شراء."
              : "Add a supplier first to create a purchase order."}
          </span>
          <button type="button" className="sc-link" disabled={busy} onClick={onAddSupplier}>
            {t("New supplier")}
          </button>
        </div>
      ) : null}

      <div className="sc-tools" role="group" aria-label={t("Purchase order filters")}>
        <label className="sc-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t("Search PO number or supplier")}
            placeholder={ar ? "رقم الأمر أو المورد" : "PO number or supplier"}
          />
        </label>
        {phone ? (
          <>
            <FilterPanel compact label={ar ? "فلترة" : "Filters"} count={filterCount}>
              {[
                {
                  label: t("Supplier"),
                  name: supplierFilterLabel,
                  value: poSupplierFilter,
                  options: supplierOptions,
                  set: setPoSupplierFilter,
                },
                {
                  label: t("Expected delivery"),
                  name: deliveryFilterLabel,
                  value: poDeliveryFilter,
                  options: [
                    { value: "all", label: t("All delivery dates") },
                    ...deliveryOptions.slice(1),
                  ],
                  set: setPoDeliveryFilter,
                },
              ].map((field) => (
                <label key={field.name} className="sc-field-line">
                  <span>{field.label}</span>
                  <select
                    aria-label={field.name}
                    value={field.value}
                    onChange={(event) => field.set(event.target.value)}
                  >
                    {field.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {clear}
            </FilterPanel>
            <button
              type="button"
              className="sc-btn is-icon is-primary"
              aria-label={t("New PO")}
              title={t("New PO")}
              onClick={onCreate}
              disabled={!workspace || busy || refreshing || !suppliers.length}
            >
              <Plus aria-hidden="true" />
            </button>
            <MoreMenu
              label={ar ? "إجراءات المشتريات" : "Purchasing actions"}
              items={[
                {
                  key: "receive",
                  icon: Package,
                  label: ar ? "استلام بضاعة" : "Receive goods",
                  onSelect: () => onNavigate("/dashboard/receiving"),
                },
                {
                  key: "suppliers",
                  icon: Users,
                  label: t("Suppliers"),
                  onSelect: () => onNavigate("/dashboard/suppliers"),
                },
              ]}
            />
          </>
        ) : (
          <>
            <FilterSelect
              label={supplierFilterLabel}
              value={poSupplierFilter}
              options={supplierOptions}
              onChange={setPoSupplierFilter}
            />
            <FilterSelect
              label={deliveryFilterLabel}
              value={poDeliveryFilter}
              options={deliveryOptions}
              onChange={setPoDeliveryFilter}
            />
            {clear}
          </>
        )}
      </div>

      {error ? (
        <div className="sc-notice" data-tone={workspace ? undefined : "bad"} role="alert">
          <span className="grow break-words">
            {t(workspace ? "Last refresh warning:" : "Purchase orders could not be loaded.")}{" "}
            {localizeMessage(error, lang)}
          </span>
          <button type="button" className="sc-link" disabled={refreshing} onClick={onRefresh}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      {!workspace && error ? null : phone && shown.length ? (
        <ul className="sc-cards">
          {shown.map((po) => (
            <li key={po.id}>
              <button type="button" className="sc-card" onClick={() => openPo(po)}>
                <span className="sc-card-row sc-pu-line-one">
                  <bdi dir="ltr" className="grow">
                    {po.poNumber}
                  </bdi>
                  <bdi dir="ltr">{money(po.expectedCost, po.currency)}</bdi>
                </span>
                <span className="sc-card-row sc-pu-line-two">
                  <span className="grow">
                    <bdi className="sc-one-line">{po.supplierName}</bdi>
                  </span>
                  {delivery(po)}
                </span>
                <span className="sc-card-row sc-pu-line-three">
                  <PurchaseOrderStatus status={po.status} />
                  {NOT_ISSUED.includes(po.status) ? null : progress(po)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="sc-box sc-table-box">
          {!workspace ? (
            <div role="status">
              <span className="sr-only">{t("Loading…")}</span>
              <div className="sc-pu-skeleton animate-pulse" aria-hidden="true">
                {Array.from({ length: 5 }, (_, index) => (
                  <div key={index}>
                    <span />
                    <span />
                    <span />
                  </div>
                ))}
              </div>
            </div>
          ) : shown.length ? (
            <div className="relative overflow-x-auto">
              <table className="sc-table">
                <thead>
                  <tr>
                    <th aria-label={t("PO number")}>{ar ? "الأمر" : t("PO number")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Receiving")}</th>
                    <th>{ar ? "موعد الاستلام" : t("Expected delivery")}</th>
                    <th className="is-end">{t("Amount")}</th>
                    <th>
                      <span className="sr-only">{t("Actions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((po) => (
                    <tr key={po.id} data-open onClick={() => openPo(po)}>
                      <td>
                        <button
                          type="button"
                          className="sc-row-button"
                          title={`${t("Created date")}: ${formatDateTime(po.createdAt, lang)}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            openPo(po);
                          }}
                        >
                          <bdi dir="ltr">{po.poNumber}</bdi>
                        </button>
                        <span className="sc-sub-line">
                          <bdi>{po.supplierName}</bdi>
                          {manyPlaces ? (
                            <>
                              {" · "}
                              <bdi>{po.locationName}</bdi>
                            </>
                          ) : null}
                        </span>
                      </td>
                      <td>
                        <PurchaseOrderStatus status={po.status} />
                      </td>
                      <td>
                        {NOT_ISSUED.includes(po.status) ? (
                          <span className="sc-pu-dash">—</span>
                        ) : (
                          progress(po)
                        )}
                      </td>
                      <td className="sc-ink2 whitespace-nowrap">{delivery(po)}</td>
                      <td className="is-end sc-strong whitespace-nowrap">
                        <bdi dir="ltr">{money(po.expectedCost, po.currency)}</bdi>
                      </td>
                      <td className="sc-pu-step">{nextStep(po)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="sc-empty">
              <ClipboardList className="size-8" aria-hidden="true" />
              <p className="sc-strong text-foreground">
                {purchaseOrders.length
                  ? ar
                    ? "ما في أوامر شراء بتطابق هالفلاتر."
                    : "No purchase orders match these filters."
                  : t("No purchase orders yet.")}
              </p>
              {purchaseOrders.length ? (
                <button type="button" className="sc-btn" onClick={clearFilters}>
                  {t("Clear filters")}
                </button>
              ) : null}
            </div>
          )}
        </div>
      )}

      {workspace ? (
        <div className="sc-foot">
          <span>
            {shown.length} {t("of")} {purchaseOrders.length} {t("purchase orders")}
          </span>
          <button
            type="button"
            className="sc-btn is-ghost"
            disabled={busy || refreshing}
            onClick={onRefresh}
          >
            <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
            {refreshing ? t("Refreshing…") : t("Refresh")}
          </button>
          <span className="sc-foot-end">
            {t("Open purchase orders")}: {count("ordered") + count("partially_received")} ·{" "}
            {t("Expected units")}: {purchaseOrders.reduce((sum, po) => sum + po.expectedUnits, 0)} ·{" "}
            {t("Active suppliers")}: {suppliers.length}
          </span>
        </div>
      ) : null}
    </div>
  );
}
