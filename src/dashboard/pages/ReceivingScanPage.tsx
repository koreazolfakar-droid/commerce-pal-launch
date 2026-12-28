import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Check, RefreshCw, ScanLine, X } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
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
import { dashboardLocale } from "@/dashboard/lib/format";
import { scanErrorMessage } from "@/dashboard/lib/receivingScan";

const panel = "rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-5";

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
    <div>
      <PageHeader
        eyebrow="Commerce / Receiving"
        title={L("Scan & Receive", "امسح واستلم")}
        description={L(
          "Choose the order that arrived, then scan each item.",
          "اختر الطلب الذي وصل، ثم امسح كل قطعة.",
        )}
      >
        <button
          type="button"
          className="dashboard-button"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          {L("Refresh", "تحديث")}
        </button>
      </PageHeader>

      {error ? (
        <div className="mb-4">
          <DashboardLoadError message={error} onRetry={() => void load()} busy={loading} />
        </div>
      ) : null}

      <div className="grid gap-4">
        <section className={panel} aria-label={L("Open orders", "الطلبات المفتوحة")}>
          <h2 className="text-base font-semibold">{L("Open orders", "الطلبات المفتوحة")}</h2>
          {orders === null && !error ? (
            <div className="mt-3 h-24 animate-pulse rounded-lg bg-muted" aria-busy="true" />
          ) : orders?.length ? (
            <ul className="mt-2 divide-y divide-border">
              {orders.map((order) => (
                <li key={order.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/dashboard/receiving-scan/${order.id}`)}
                    className="flex min-h-16 w-full items-center gap-3 py-3 text-start hover:bg-muted/60"
                  >
                    <ScanLine className="size-5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold">
                        <bdi>{order.supplierName}</bdi>
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        <bdi>{order.poNumber}</bdi>
                        {order.expectedAt
                          ? ` · ${L("expected", "متوقع")} ${new Date(order.expectedAt).toLocaleDateString(dashboardLocale(lang), { day: "numeric", month: "short" })}`
                          : ""}
                        {order.status === "partially_received"
                          ? ` · ${L("partly received", "مستلم جزئياً")}`
                          : ""}
                      </span>
                    </span>
                    <ArrowRight className="size-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : orders ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {L(
                "No order is waiting for delivery. Issue a purchase order first.",
                "لا يوجد طلب بانتظار التسليم. أصدر طلب شراء أولاً.",
              )}
            </p>
          ) : null}
        </section>

        {barcodes.length ? (
          <section className={panel}>
            <h2 className="text-base font-semibold">
              {L("Codes waiting for approval", "أكواد بانتظار الموافقة")}
            </h2>
            <ul className="mt-2 divide-y divide-border">
              {barcodes.map((barcode) => (
                <li key={barcode.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1 basis-52 text-sm">
                    <p className="font-mono font-semibold">
                      <bdi>{barcode.code}</bdi>
                    </p>
                    <p className="break-words">{barcode.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {L(`${barcode.unitsPerScan} per scan`, `${barcode.unitsPerScan} بالمسحة`)}
                      {barcode.packageLabel ? ` · ${barcode.packageLabel}` : ""}
                      {` · ${barcode.supplierName ?? L("all suppliers", "كل المورّدين")}`}
                    </p>
                  </div>
                  {isAdmin ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="dashboard-button dashboard-button-primary"
                        disabled={reviewing !== ""}
                        onClick={() => void review(barcode, "approved")}
                      >
                        <Check className="size-4" aria-hidden="true" />
                        {L("Approve", "موافقة")}
                      </button>
                      <button
                        type="button"
                        className="dashboard-button"
                        disabled={reviewing !== ""}
                        onClick={() => void review(barcode, "rejected")}
                      >
                        <X className="size-4" aria-hidden="true" />
                        {L("Refuse", "رفض")}
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {L("Waiting for an admin", "بانتظار المدير")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {exceptions.length ? (
          <section className={panel}>
            <h2 className="text-base font-semibold">
              {L("Refused items to follow up", "عناصر مرفوضة للمتابعة")}
            </h2>
            <ExceptionList
              items={exceptions}
              showOrder
              onDismiss={setClosing}
              onOpenOrder={(item) => navigate(`/dashboard/receiving-scan/${item.poId}`)}
            />
          </section>
        ) : null}
      </div>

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
    </div>
  );
}
