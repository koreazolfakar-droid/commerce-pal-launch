import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import { useLanguage } from "@/dashboard/i18n";
import {
  PURCHASE_ORDER_STATUS,
  purchaseOrderStatusLabel,
  type PurchaseOrderTone,
} from "@/dashboard/lib/purchaseOrderStatus";

const PILL: Record<PurchaseOrderTone, PillTone> = {
  neutral: "neutral",
  info: "info",
  success: "good",
  warning: "warn",
  danger: "bad",
};

export default function PurchaseOrderStatus({ status }: { status: string }) {
  const { lang } = useLanguage();
  return (
    <Pill tone={PILL[PURCHASE_ORDER_STATUS[status]?.tone ?? "neutral"]}>
      {purchaseOrderStatusLabel(status, lang)}
    </Pill>
  );
}
