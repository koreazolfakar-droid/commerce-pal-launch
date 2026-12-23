import { Link2, PackageX } from "lucide-react";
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
    <ul className="divide-y divide-border">
      {items.map((item) => (
        <li key={item.scanId} className="flex flex-wrap items-center gap-3 py-3">
          <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
            {item.product?.imageUrl ? (
              <img
                src={item.product.imageUrl}
                alt=""
                className="size-full object-cover"
                loading="lazy"
              />
            ) : (
              <PackageX className="size-5 text-muted-foreground" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1 basis-44 text-sm">
            <p className="break-words font-semibold">
              {item.product?.title ?? <span dir="ltr">{item.code}</span>}
              {item.times > 1 ? (
                <span className="ms-2 text-xs font-normal text-muted-foreground" dir="ltr">
                  ×{item.times}
                </span>
              ) : null}
            </p>
            <p className="text-xs text-destructive">{OUTCOME_TEXT[item.result][ar ? 1 : 0]}</p>
            <p className="text-xs text-muted-foreground">
              {showOrder ? `${item.poNumber} · ${item.supplierName} · ` : ""}
              {formatDateTime(item.lastAt, lang)}
            </p>
          </div>
          <div className="flex gap-2">
            {onLink && item.result === "unknown_code" ? (
              <button type="button" className="dashboard-button" onClick={() => onLink(item)}>
                <Link2 className="size-4" aria-hidden="true" />
                {L("Link", "ربط")}
              </button>
            ) : null}
            {onOpenOrder ? (
              <button type="button" className="dashboard-button" onClick={() => onOpenOrder(item)}>
                {L("Open order", "فتح الطلب")}
              </button>
            ) : null}
            <button type="button" className="dashboard-button" onClick={() => onDismiss(item)}>
              {L("Close", "إغلاق")}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
