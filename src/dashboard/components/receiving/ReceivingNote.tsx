import type { ReceivingSummary } from "@/dashboard/data/receiving";
import type { ReceivingGift } from "@/dashboard/data/receivingTerms";
import { formatDateTime } from "@/dashboard/lib/billingFormat";
import "@/dashboard/components/billing/billing.css";

/** Printed goods received note (GRN): quantities and signatures, never prices. */
export function ReceivingNote({
  receipt,
  gifts,
  lang,
}: {
  receipt: ReceivingSummary;
  gifts: ReceivingGift[];
  lang: "en" | "ar";
}) {
  const L = (en: string, arabic: string) => (lang === "ar" ? arabic : en);
  const reasons = receipt.items.filter((line) => line.rejectionReason || line.overageReason);
  const facts: [string, string][] = [
    [L("Supplier", "المورّد"), receipt.supplierName],
    [L("Purchase order", "طلب الشراء"), receipt.poNumber],
    [L("Supplier invoice", "فاتورة المورّد"), receipt.invoiceNumber],
    [
      L("Received by", "المستلم"),
      receipt.employee === "Authenticated staff" ? "—" : receipt.employee,
    ],
    [L("Received at", "تاريخ الاستلام"), formatDateTime(receipt.receivedAt, lang)],
    [
      L("Approved at", "تاريخ الاعتماد"),
      receipt.approvedAt ? formatDateTime(receipt.approvedAt, lang) : "—",
    ],
  ];
  const columns = [
    L("Ordered", "المطلوب"),
    L("Received", "المستلم"),
    L("Of which free", "منها مجاني"),
    L("Damaged", "تالف"),
    L("Rejected", "مرفوض"),
  ];
  return (
    <article
      className="billing-doc billing-doc--a4"
      dir={lang === "ar" ? "rtl" : "ltr"}
      lang={lang}
      data-testid="receiving-note"
    >
      <header className="billing-doc__head">
        <div className="billing-doc__business">Space Call</div>
        <div className="billing-doc__title-block">
          <div className="billing-doc__title">{L("Goods received note", "سند استلام بضاعة")}</div>
          <div className="billing-doc__number" dir="ltr">
            #{receipt.receiptNumber}
          </div>
          {receipt.status !== "approved" ? (
            <div className="billing-doc__void">
              {receipt.status === "voided"
                ? L("Voided", "ملغى")
                : L("Draft, not in stock", "مسودة، لم تدخل المخزون")}
            </div>
          ) : null}
        </div>
      </header>
      <dl className="billing-doc__meta">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <table className="billing-doc__lines">
        <thead>
          <tr>
            <th>{L("Item", "الصنف")}</th>
            {columns.map((label) => (
              <th key={label} className="num">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {receipt.items.map((line) => (
            <tr key={line.id}>
              <td>
                <div className="billing-doc__item">{line.title}</div>
                {line.sku ? (
                  <div className="billing-doc__muted">
                    <bdi>{line.sku}</bdi>
                  </div>
                ) : null}
              </td>
              {[
                line.expectedQuantity,
                line.receivedQuantity,
                line.freeQuantity,
                line.damagedQuantity,
                line.rejectedQuantity,
              ].map((value, index) => (
                <td key={columns[index]} className="num">
                  {value}
                </td>
              ))}
            </tr>
          ))}
          {gifts.map((gift) => (
            <tr key={gift.id}>
              <td>
                <div className="billing-doc__item">{gift.title}</div>
                <div className="billing-doc__muted">
                  {L("Gift outside the order", "هدية خارج الطلب")}: {gift.reason}
                </div>
              </td>
              <td className="num">—</td>
              <td className="num">{gift.quantity}</td>
              <td className="num">{gift.quantity}</td>
              <td className="num">0</td>
              <td className="num">0</td>
            </tr>
          ))}
        </tbody>
      </table>
      {reasons.length || receipt.notes ? (
        <div className="receiving-note__remarks">
          {reasons.map((line) => (
            <div key={line.id}>
              <b>{line.title}:</b>{" "}
              {[
                line.rejectionReason && `${L("rejected", "مرفوض")}: ${line.rejectionReason}`,
                line.overageReason && `${L("excess", "زيادة")}: ${line.overageReason}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          ))}
          {receipt.notes ? (
            <div>
              <b>{L("Notes", "ملاحظات")}:</b> {receipt.notes}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="receiving-note__signatures">
        {[
          L("Delivered by", "سلّم البضاعة"),
          L("Received by", "استلم البضاعة"),
          L("Checked by", "راجع البضاعة"),
        ].map((label) => (
          <div key={label}>{label}</div>
        ))}
      </div>
    </article>
  );
}
