import Thumb from "@/dashboard/components/page/Thumb";
import { Link2 } from "lucide-react";
import type { ScanException } from "@/dashboard/data/receivingScan";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime } from "@/dashboard/lib/format";
import { OUTCOME_TEXT } from "./scanText";

export function ExceptionList({
  items,
  showOrder = false,
  onLink,
  onDismiss,
  onOpenOrder,
}: {
  items: ScanException[];
  showOrder?: boolean;
  onLink?: (item: ScanException) => void;
  onDismiss: (item: ScanException) => void;
  onOpenOrder?: (item: ScanException) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  return (
    <ul className="rc-items">
      {items.map((item) => (
        <li key={item.scanId}>
          <div className="rc-item-top">
            <Thumb src={item.product?.imageUrl} size={44} />
            <div className="grow">
              <span className="sc-strong">
                <bdi>{item.product?.title ?? item.code}</bdi>
                {item.times > 1 ? (
                  <bdi dir="ltr" className="sc-muted ms-2">
                    ×{item.times}
                  </bdi>
                ) : null}
              </span>
              <span className="sc-bad rc-item-note">{OUTCOME_TEXT[item.result][ar ? 1 : 0]}</span>
              <span className="sc-sub-line">
                {showOrder ? (
                  <>
                    <bdi dir="ltr">{item.poNumber}</bdi> · <bdi>{item.supplierName}</bdi> ·{" "}
                  </>
                ) : null}
                {formatDateTime(item.lastAt, lang)}
              </span>
            </div>
            <div className="rc-item-actions">
              {onLink && item.result === "unknown_code" ? (
                <button type="button" className="sc-btn" onClick={() => onLink(item)}>
                  <Link2 aria-hidden="true" />
                  {L("Link", "ربط")}
                </button>
              ) : null}
              {onOpenOrder ? (
                <button type="button" className="sc-btn" onClick={() => onOpenOrder(item)}>
                  {L("Open order", "فتح الطلب")}
                </button>
              ) : null}
              <button type="button" className="sc-btn is-ghost" onClick={() => onDismiss(item)}>
                {L("Close", "إغلاق")}
              </button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
