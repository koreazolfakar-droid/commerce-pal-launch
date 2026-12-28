import "@/dashboard/styles/purchase-orders.css";
import { useLanguage } from "@/dashboard/i18n";
import {
  PURCHASE_ORDER_STATUS,
  purchaseOrderStatusLabel,
} from "@/dashboard/lib/purchaseOrderStatus";

export default function PurchaseOrderStatus({ status }: { status: string }) {
  const { lang } = useLanguage();
  return (
    <span className="sc-po-pill" data-tone={PURCHASE_ORDER_STATUS[status]?.tone ?? "neutral"}>
      {purchaseOrderStatusLabel(status, lang)}
    </span>
  );
}
