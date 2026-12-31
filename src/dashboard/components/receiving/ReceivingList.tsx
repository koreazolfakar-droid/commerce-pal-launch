import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import {
  ReadyToReceive,
  ReceiptStatus,
  ReceivedUnitsChart,
} from "@/dashboard/components/receiving/ReceivingOverview";
import type { ReceivingSummary, ReceivingWorkspace } from "@/dashboard/data/receiving";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useLanguage } from "@/dashboard/i18n";
import { dashboardLocale, formatDateTime, formatDayMonth } from "@/dashboard/lib/format";
import { receiptStatusLabel } from "@/dashboard/lib/receivingWorkspace";
import { localizeMessage } from "@/dashboard/lib/toast";
import { PackageCheck, RefreshCw, ScanLine, Search } from "lucide-react";
import { useMemo } from "react";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";
import "@/dashboard/styles/receiving.css";

const RECEIPT_STATUS_FILTERS: readonly string[] = ["all", "draft", "approved", "voided"];

/** What waits for goods, and every receipt with the approval it still needs. */
export default function ReceivingList({
  workspace,
  busy,
  refreshing,
  error,
  onRefresh,
  onNavigate,
  onReceive,
  onApprove,
}: {
  workspace: ReceivingWorkspace | null;
  busy: boolean;
  refreshing: boolean;
  error: string;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
  /** Opens the form for this order, or for the first open one. */
  onReceive: (purchaseOrderId?: string) => void;
  onApprove: (receipt: ReceivingSummary) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const phone = useMediaQuery("(max-width: 1023px)");
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [receiptStatusFilter, setReceiptStatusFilter] = useDashboardQueryState<string>(
    "receipt",
    "all",
    RECEIPT_STATUS_FILTERS,
  );
  const receivings = useMemo(() => workspace?.receivings ?? [], [workspace]);
  const openOrders = (workspace?.purchaseOrders ?? []).filter(
    (po) => po.status === "ordered" || po.status === "partially_received",
  );
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return receivings.filter(
      (receipt) =>
        (receiptStatusFilter === "all" || receipt.status === receiptStatusFilter) &&
        `${receipt.receiptNumber} ${receipt.poNumber} ${receipt.supplierName} ${receipt.invoiceNumber} ${receipt.employee}`
          .toLowerCase()
          .includes(needle),
    );
  }, [receivings, query, receiptStatusFilter]);
  const filtered = Boolean(query) || receiptStatusFilter !== "all";
  const clearFilters = () => {
    setQuery("");
    setReceiptStatusFilter("all");
  };
  const approvedUnits = receivings
    .filter((receipt) => receipt.status === "approved")
    .reduce((sum, receipt) => sum + receipt.stockUnits, 0);
  const openReceipt = (receipt: ReceivingSummary) =>
    onNavigate(`/dashboard/receivings/${receipt.id}`);
  const searchName = t("Search supplier, PO, invoice, receipt, or employee");
  const units = (receipt: ReceivingSummary) => (
    <bdi dir="ltr" className={receipt.stockUnits > 0 ? "sc-good" : undefined}>
      {receipt.stockUnits > 0 ? `+${receipt.stockUnits}` : receipt.stockUnits}
    </bdi>
  );

  return (
    <div className="sc-page has-late-actions rc-list" aria-busy={busy || refreshing}>
      <PageHeader
        eyebrow="Commerce / Operations"
        title="Receiving"
        description="Receive supplier invoices against issued POs. Stock changes only after explicit approval."
      >
        <button
          type="button"
          onClick={() => onNavigate("/dashboard/receiving-scan")}
          className="sc-btn"
        >
          <ScanLine aria-hidden="true" />
          {ar ? "امسح واستلم" : "Scan & receive"}
        </button>
        <button
          type="button"
          onClick={() => onReceive()}
          disabled={busy || !openOrders.length}
          className="sc-btn is-primary"
        >
          <PackageCheck aria-hidden="true" />
          {t("Receive PO")}
        </button>
      </PageHeader>

      {error ? (
        <div className="sc-notice" data-tone={workspace ? undefined : "bad"} role="alert">
          <span className="grow break-words">
            {t(workspace ? "Last refresh warning:" : "Receiving could not be loaded.")}{" "}
            {localizeMessage(error, lang)}
          </span>
          <button type="button" className="sc-link" disabled={refreshing} onClick={onRefresh}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      {workspace ? (
        <div className="rc-overview">
          <ReadyToReceive
            purchaseOrders={openOrders}
            busy={busy}
            onReceive={(po) => onReceive(po.id)}
            onScan={(po) => onNavigate(`/dashboard/receiving-scan/${po.id}`)}
            onOpenPo={(po) => onNavigate(`/dashboard/purchase-orders/${po.id}`)}
            onAllPos={() => onNavigate("/dashboard/purchase-orders")}
          />
          <ReceivedUnitsChart receivings={receivings} />
        </div>
      ) : error ? null : (
        <div role="status">
          <span className="sr-only">{t("Loading…")}</span>
          <div className="rc-overview animate-pulse" aria-hidden="true">
            <div className="sc-od-skel h-56" />
            <div className="sc-od-skel h-56" />
          </div>
          <div className="sc-od-skel mt-4 h-72 animate-pulse" aria-hidden="true" />
        </div>
      )}

      {workspace ? (
        <section className="rc-receipts" aria-label={t("Receiving / invoice history")}>
          <div className="sc-tabs-row">
            <ListStatusTabs
              label={ar ? "حالة الاستلام" : "Receipt status"}
              value={receiptStatusFilter}
              tabs={RECEIPT_STATUS_FILTERS.map((status) => ({
                value: status,
                label: status === "all" ? (ar ? "الكل" : "All") : receiptStatusLabel(status, lang),
                count: receivings.filter((receipt) => status === "all" || receipt.status === status)
                  .length,
              }))}
              onChange={setReceiptStatusFilter}
            />
          </div>
          <div className="sc-tools">
            <label className="sc-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={searchName}
                placeholder={
                  ar
                    ? phone
                      ? "المورد، الأمر أو الفاتورة"
                      : "المورد، رقم الأمر، الفاتورة، الإيصال أو الموظف"
                    : phone
                      ? "Supplier, PO or invoice"
                      : searchName
                }
              />
            </label>
            {filtered ? (
              <button type="button" onClick={clearFilters} className="sc-link">
                {t("Clear filters")}
              </button>
            ) : null}
          </div>

          {phone && shown.length ? (
            <ul className="sc-cards">
              {shown.map((receipt) => (
                <li key={receipt.id} className="rc-receipt-card">
                  <button type="button" className="sc-card" onClick={() => openReceipt(receipt)}>
                    <span className="sc-card-row sc-pu-line-one">
                      <span className="grow">
                        {t("Receipt #")} {receipt.receiptNumber}
                      </span>
                      {units(receipt)}
                    </span>
                    <span className="sc-card-row sc-pu-line-two">
                      <span className="grow">
                        <bdi className="sc-one-line">{receipt.supplierName}</bdi>
                      </span>
                      <span>{formatDayMonth(receipt.receivedAt, lang)}</span>
                    </span>
                    <span className="sc-card-row sc-pu-line-two">
                      <span className="grow">
                        <bdi dir="ltr">
                          {receipt.poNumber} · {receipt.invoiceNumber || "—"}
                        </bdi>
                      </span>
                      {receipt.damagedUnits > 0 ? (
                        <span className="sc-bad">
                          {receipt.damagedUnits} {ar ? "تالف" : "damaged"}
                        </span>
                      ) : null}
                    </span>
                    <span className="sc-card-row sc-pu-line-three">
                      <ReceiptStatus status={receipt.status} />
                    </span>
                  </button>
                  {receipt.status === "draft" ? (
                    <button
                      type="button"
                      className="sc-btn"
                      disabled={busy}
                      aria-label={`${t("Approve")} · ${t("Receipt #")} ${receipt.receiptNumber}`}
                      onClick={() => onApprove(receipt)}
                    >
                      {t("Approve")}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <div className="sc-box sc-table-box">
              {shown.length ? (
                <div className="relative overflow-x-auto">
                  <table className="sc-table">
                    <thead>
                      <tr>
                        <th>{t("Receipt")}</th>
                        <th>{t("Supplier / PO")}</th>
                        <th>{t("Invoice")}</th>
                        <th className="is-end">{t("Received")}</th>
                        <th className="is-end">{t("Damaged")}</th>
                        <th className="rc-extra">{t("Employee")}</th>
                        <th>{t("Date / time")}</th>
                        <th>{t("Status")}</th>
                        <th>
                          <span className="sr-only">{t("Action")}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((receipt) => (
                        <tr key={receipt.id} data-open onClick={() => openReceipt(receipt)}>
                          <td>
                            <button
                              type="button"
                              className="sc-row-button"
                              aria-label={`${t("Receipt #")} ${receipt.receiptNumber}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                openReceipt(receipt);
                              }}
                            >
                              <bdi dir="ltr">#{receipt.receiptNumber}</bdi>
                            </button>
                          </td>
                          <td>
                            <bdi className="sc-one-line">{receipt.supplierName}</bdi>
                            <span className="sc-sub-line">
                              <bdi dir="ltr">{receipt.poNumber}</bdi>
                            </span>
                          </td>
                          <td className="sc-ink2 whitespace-nowrap">
                            <bdi dir="ltr">{receipt.invoiceNumber || "—"}</bdi>
                          </td>
                          <td className="is-end sc-strong">{units(receipt)}</td>
                          <td className={`is-end${receipt.damagedUnits > 0 ? " sc-bad" : ""}`}>
                            {receipt.damagedUnits}
                          </td>
                          <td className="sc-ink2 rc-extra">
                            <bdi>{receipt.employee}</bdi>
                          </td>
                          <td
                            className="sc-ink2 whitespace-nowrap"
                            title={formatDateTime(receipt.receivedAt, lang)}
                          >
                            {formatDayMonth(receipt.receivedAt, lang)}
                          </td>
                          <td>
                            <ReceiptStatus status={receipt.status} />
                          </td>
                          <td className="sc-pu-step">
                            {receipt.status === "draft" ? (
                              <button
                                type="button"
                                className="sc-btn is-small"
                                disabled={busy}
                                aria-label={`${t("Approve")} · ${t("Receipt #")} ${receipt.receiptNumber}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onApprove(receipt);
                                }}
                              >
                                {t("Approve")}
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="sc-empty">
                  <PackageCheck className="size-8" aria-hidden="true" />
                  <div>
                    <p className="sc-strong text-foreground">
                      {receivings.length
                        ? ar
                          ? "ما في استلام بيطابق هالفلاتر"
                          : "No receipts match these filters"
                        : t("No receiving history yet.")}
                    </p>
                    {receivings.length ? null : (
                      <p className="sc-muted">
                        {ar
                          ? "استلم أمر شراء صادر لتبدأ. كل إيصال بيطلع هون مع الفاتورة والموظف والكميات."
                          : "Receive an issued purchase order to start. Every receipt lands here with its invoice, employee and quantities."}
                      </p>
                    )}
                  </div>
                  {receivings.length ? (
                    <button type="button" className="sc-btn" onClick={clearFilters}>
                      {t("Clear filters")}
                    </button>
                  ) : openOrders.length ? (
                    <button type="button" className="sc-btn" onClick={() => onReceive()}>
                      {t("Receive PO")}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          )}

          <div className="sc-foot">
            <span>
              {ar
                ? `معروض ${shown.length} من ${receivings.length} إيصال`
                : `Showing ${shown.length} of ${receivings.length} receipts`}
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
              {ar
                ? `${approvedUnits.toLocaleString(dashboardLocale(lang))} قطعة معتمدة بالمخزون`
                : `${approvedUnits.toLocaleString(dashboardLocale(lang))} usable units approved`}
              {" · "}
              {t("Active suppliers")}:{" "}
              {workspace.suppliers.filter((supplier) => supplier.isActive).length}
            </span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
