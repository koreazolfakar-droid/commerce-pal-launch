import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, RefreshCw, ScanLine } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import RecordPage, { RecordCard, RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import PurchaseOrderStatus from "@/dashboard/components/purchasing/PurchaseOrderStatus";
import { ExceptionList } from "@/dashboard/components/receiving/ExceptionList";
import { DismissExceptionDialog } from "@/dashboard/components/receiving/ScanDialogs";
import { ScanSession } from "@/dashboard/components/receiving/ScanSession";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import {
  loadOpenOrders,
  loadPendingBarcodes,
  loadScanExceptions,
  reviewProductBarcode,
  type OpenOrder,
  type PendingBarcode,
  type ScanException,
} from "@/dashboard/data/receivingScan";
import { useLanguage } from "@/dashboard/i18n";
import { formatDayMonth } from "@/dashboard/lib/format";
import { scanErrorMessage } from "@/dashboard/lib/receivingScan";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";
import "@/dashboard/styles/receiving.css";

export default function ReceivingScanPage({ purchaseOrderId }: { purchaseOrderId?: string }) {
  return purchaseOrderId ? (
    <ScanSession key={purchaseOrderId} poId={purchaseOrderId} />
  ) : (
    <ReceivingScanHome />
  );
}

function ReceivingScanHome() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  useDashboardRecordLabel(L("Scan & Receive", "امسح واستلم"));
  const [, navigate] = useLocation();
  const { role } = useDashboardIdentity();
  const isAdmin = role === "admin";
  const [orders, setOrders] = useState<OpenOrder[] | null>(null);
  const [exceptions, setExceptions] = useState<ScanException[]>([]);
  const [barcodes, setBarcodes] = useState<PendingBarcode[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reviewing, setReviewing] = useState("");
  const [closing, setClosing] = useState<ScanException | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextOrders, nextExceptions, nextBarcodes] = await Promise.all([
        loadOpenOrders(),
        loadScanExceptions(),
        loadPendingBarcodes(),
      ]);
      setOrders(nextOrders);
      setExceptions(nextExceptions);
      setBarcodes(nextBarcodes);
    } catch (failure) {
      setError(scanErrorMessage(failure, ar));
    } finally {
      setLoading(false);
    }
  }, [ar]);

  useEffect(() => {
    void load();
  }, [load]);

  async function review(barcode: PendingBarcode, decision: "approved" | "rejected") {
    setReviewing(barcode.id);
    try {
      await reviewProductBarcode(barcode.id, decision);
      toast.success(
        decision === "approved"
          ? L("Code approved.", "تمت الموافقة على الكود.")
          : L("Code refused.", "تم رفض الكود."),
      );
      await load();
    } catch (failure) {
      toast.error(scanErrorMessage(failure, ar));
    } finally {
      setReviewing("");
    }
  }

  return (
    <>
      <RecordPage
        title={L("Scan & Receive", "امسح واستلم")}
        onBack={() => navigate("/dashboard/receiving")}
        backLabel={L("Back to receiving", "العودة للاستلام")}
        busy={loading}
        meta={L(
          "Choose the order that arrived, then scan each item.",
          "اختار الطلب اللي وصل، وامسح كل قطعة.",
        )}
        menuLabel={L("More", "المزيد")}
        menu={[
          {
            key: "refresh",
            label: L("Refresh", "تحديث"),
            icon: RefreshCw,
            disabled: loading,
            onSelect: () => void load(),
          },
        ]}
      >
        {error ? (
          <div className="sc-notice" data-tone={orders ? undefined : "bad"} role="alert">
            <span className="grow">{error}</span>
            <button
              type="button"
              className="sc-link"
              disabled={loading}
              onClick={() => void load()}
            >
              {L("Retry", "إعادة المحاولة")}
            </button>
          </div>
        ) : null}

        {orders === null ? (
          error ? null : (
            <RecordSkeleton label={L("Loading open orders", "جارٍ تحميل الطلبات المفتوحة")} />
          )
        ) : (
          <div className="sc-od-grid rc-scan-home">
            <RecordCard
              title={L("Open orders", "الطلبات المفتوحة")}
              aside={<span className="sc-muted">{orders.length}</span>}
              flush
            >
              {orders.length ? (
                <ul className="rc-open">
                  {orders.map((order) => (
                    <li key={order.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/receiving-scan/${order.id}`)}
                      >
                        <ScanLine aria-hidden="true" />
                        <span className="grow">
                          <bdi className="sc-strong">{order.supplierName}</bdi>
                          <span className="sc-sub-line">
                            <bdi dir="ltr">{order.poNumber}</bdi>
                            {order.expectedAt
                              ? ` · ${L("expected", "متوقع")} ${formatDayMonth(order.expectedAt, lang)}`
                              : ""}
                          </span>
                        </span>
                        {order.status === "partially_received" ? (
                          <PurchaseOrderStatus status={order.status} />
                        ) : null}
                        <ChevronRight className="dashboard-directional" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="sc-empty">
                  <ScanLine className="size-8" aria-hidden="true" />
                  <p>
                    {L(
                      "No order is waiting for delivery. Issue a purchase order first.",
                      "ما في طلب ناطر توصيل. أصدر أمر شراء أول.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="sc-btn"
                    onClick={() => navigate("/dashboard/purchase-orders")}
                  >
                    {L("Open purchase orders", "افتح أوامر الشراء")}
                  </button>
                </div>
              )}
            </RecordCard>

            {barcodes.length || exceptions.length ? (
              <div className="sc-od-col">
                {barcodes.length ? (
                  <RecordCard
                    title={L("Codes waiting for approval", "أكواد بانتظار الموافقة")}
                    flush
                  >
                    <ul className="rc-items">
                      {barcodes.map((barcode) => (
                        <li key={barcode.id}>
                          <div className="rc-item-top">
                            <div className="grow">
                              <bdi dir="ltr" className="sc-strong">
                                {barcode.code}
                              </bdi>
                              <span className="sc-od-line-title" dir="auto">
                                {barcode.title}
                              </span>
                              <span className="sc-sub-line">
                                {L(
                                  `${barcode.unitsPerScan} per scan`,
                                  `${barcode.unitsPerScan} بالمسحة`,
                                )}
                                {barcode.packageLabel ? ` · ${barcode.packageLabel}` : ""}
                                {` · ${barcode.supplierName ?? L("all suppliers", "كل المورّدين")}`}
                              </span>
                            </div>
                            {isAdmin ? (
                              <div className="rc-item-actions">
                                <button
                                  type="button"
                                  className="sc-btn"
                                  disabled={reviewing !== ""}
                                  onClick={() => void review(barcode, "approved")}
                                >
                                  {L("Approve", "موافقة")}
                                </button>
                                <button
                                  type="button"
                                  className="sc-btn is-ghost"
                                  disabled={reviewing !== ""}
                                  onClick={() => void review(barcode, "rejected")}
                                >
                                  {L("Refuse", "رفض")}
                                </button>
                              </div>
                            ) : (
                              <span className="sc-muted">
                                {L("Waiting for an admin", "بانتظار المدير")}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </RecordCard>
                ) : null}
                {exceptions.length ? (
                  <RecordCard
                    title={L("Refused items to follow up", "عناصر مرفوضة للمتابعة")}
                    flush
                  >
                    <ExceptionList
                      items={exceptions}
                      showOrder
                      onDismiss={setClosing}
                      onOpenOrder={(item) => navigate(`/dashboard/receiving-scan/${item.poId}`)}
                    />
                  </RecordCard>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </RecordPage>
      {closing ? (
        <DismissExceptionDialog
          exception={closing}
          onClose={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            void load();
          }}
        />
      ) : null}
    </>
  );
}
