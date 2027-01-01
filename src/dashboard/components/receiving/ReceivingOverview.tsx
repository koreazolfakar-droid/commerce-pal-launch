import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PackageCheck, ScanLine } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { dashboardLocale, formatDayMonth } from "@/dashboard/lib/format";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import type { PurchaseOrderSummary, ReceivingSummary } from "@/dashboard/data/receiving";
import {
  isPurchaseOrderOverdue,
  purchaseOrderProgress,
  receiptStatusLabel,
} from "@/dashboard/lib/receivingWorkspace";

const RECEIPT_TONES: Record<string, PillTone> = {
  draft: "warn",
  approved: "good",
  voided: "neutral",
};

/** Receipt state, the same on the receiving list and on the receipt. */
export function ReceiptStatus({ status }: { status: string }) {
  const { lang } = useLanguage();
  return <Pill tone={RECEIPT_TONES[status] ?? "neutral"}>{receiptStatusLabel(status, lang)}</Pill>;
}

const DAY = 86_400_000;

function startOfDay(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function dayKey(value: Date) {
  return `${value.getFullYear()}-${value.getMonth() + 1}-${value.getDate()}`;
}

/**
 * Units that entered stock per day over the last 30 days. Stock changes when a
 * receipt is approved, so approved receipts count on their approval date.
 */
export function ReceivedUnitsChart({ receivings }: { receivings: ReceivingSummary[] }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const locale = dashboardLocale(lang);

  const data = useMemo(() => {
    const today = startOfDay(new Date());
    const first = new Date(today.getTime() - 29 * DAY);
    const previousFirst = new Date(first.getTime() - 30 * DAY);
    const days = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + index);
      return { key: dayKey(date), date: date.getTime(), units: 0, damaged: 0, receipts: 0 };
    });
    const byKey = new Map(days.map((day) => [day.key, day]));
    let previous = 0;
    for (const receipt of receivings) {
      if (receipt.status !== "approved") continue;
      const when = new Date(receipt.approvedAt ?? receipt.receivedAt);
      if (Number.isNaN(when.getTime())) continue;
      const day = byKey.get(dayKey(when));
      if (day) {
        day.units += receipt.stockUnits;
        day.damaged += receipt.damagedUnits;
        day.receipts += 1;
      } else if (when >= previousFirst && when < first) {
        previous += receipt.stockUnits;
      }
    }
    const total = days.reduce((sum, day) => sum + day.units, 0);
    const damaged = days.reduce((sum, day) => sum + day.damaged, 0);
    return { days, total, damaged, previous };
  }, [receivings]);

  const integer = (value: number) => value.toLocaleString(locale);
  const shortDate = (value: number) =>
    new Date(value).toLocaleDateString(locale, { month: "short", day: "numeric" });
  const longDate = (value: number) =>
    new Date(value).toLocaleDateString(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  const change =
    data.previous > 0 ? Math.round(((data.total - data.previous) / data.previous) * 100) : null;
  const title = ar ? "وحدات دخلت المخزون، آخر 30 يوم" : "Units added to stock, last 30 days";

  return (
    <section className="sc-box sc-od-card rc-chart-card" aria-labelledby="rc-intake-title">
      <div className="sc-od-card-head">
        <h2 id="rc-intake-title">{title}</h2>
      </div>
      <div className="rc-chart-figure">
        <span
          className="rc-chart-value"
          title={ar ? "حسب تاريخ الاعتماد، بلا التالف" : "By approval date, without damaged units"}
        >
          {integer(data.total)}
        </span>
        <span className="rc-chart-change">
          {change == null ? (
            ar ? (
              "لا استلام معتمد بالـ 30 يوم اللي قبل"
            ) : (
              "No approved intake in the previous 30 days"
            )
          ) : (
            <>
              <b>
                <bdi dir="ltr">
                  {change > 0 ? "+" : ""}
                  {change}%
                </bdi>
              </b>{" "}
              {ar
                ? `مقابل ${integer(data.previous)} بالـ 30 يوم اللي قبل`
                : `vs ${integer(data.previous)} in the previous 30 days`}
            </>
          )}
          {data.damaged > 0
            ? ar
              ? ` · ${integer(data.damaged)} تالف`
              : ` · ${integer(data.damaged)} damaged`
            : ""}
        </span>
      </div>
      <div
        className="rc-chart"
        dir="ltr"
        role="img"
        aria-label={`${title}: ${integer(data.total)}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data.days}
            margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
            barCategoryGap={2}
          >
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeOpacity={0.7} />
            <XAxis
              dataKey="date"
              tickFormatter={(value) => shortDate(Number(value))}
              tickLine={false}
              axisLine={{ stroke: "var(--color-border)" }}
              interval="preserveStartEnd"
              minTickGap={28}
              tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              width={44}
              tickFormatter={(value) =>
                new Intl.NumberFormat(locale, { notation: "compact" }).format(Number(value))
              }
              tick={data.total ? { fontSize: 12, fill: "var(--color-muted-foreground)" } : false}
            />
            <Tooltip
              cursor={{ fill: "var(--color-muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                const point = active ? payload?.[0]?.payload : null;
                if (!point) return null;
                return (
                  <div className="rc-chart-tooltip" dir={ar ? "rtl" : "ltr"}>
                    <strong>{longDate(point.date)}</strong>
                    <span>
                      {ar ? "دخلت المخزون" : "Added to stock"}
                      <b>{integer(point.units)}</b>
                    </span>
                    <span>
                      {ar ? "تالف" : "Damaged"}
                      <b>{integer(point.damaged)}</b>
                    </span>
                    <span>
                      {ar ? "إيصالات معتمدة" : "Approved receipts"}
                      <b>{integer(point.receipts)}</b>
                    </span>
                  </div>
                );
              }}
            />
            <Bar
              dataKey="units"
              fill="var(--color-primary)"
              radius={[4, 4, 0, 0]}
              maxBarSize={14}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
        {data.total === 0 ? (
          <div className="rc-chart-empty" dir={ar ? "rtl" : "ltr"}>
            <span>
              {ar
                ? "ما في استلام معتمد بآخر 30 يوم. اعتمد مسودة استلام لتبين هون."
                : "No receipts approved in the last 30 days. Approve a receiving draft to see it here."}
            </span>
          </div>
        ) : null}
      </div>
      {data.total > 0 ? (
        <div className="sr-only">
          <table>
            <caption>{title}</caption>
            <thead>
              <tr>
                <th scope="col">{ar ? "التاريخ" : "Date"}</th>
                <th scope="col">{ar ? "دخلت المخزون" : "Added to stock"}</th>
                <th scope="col">{ar ? "تالف" : "Damaged"}</th>
                <th scope="col">{ar ? "إيصالات معتمدة" : "Approved receipts"}</th>
              </tr>
            </thead>
            <tbody>
              {data.days
                .filter((day) => day.receipts > 0)
                .map((day) => (
                  <tr key={day.key}>
                    <th scope="row">{longDate(day.date)}</th>
                    <td>{integer(day.units)}</td>
                    <td>{integer(day.damaged)}</td>
                    <td>{integer(day.receipts)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

/** Issued purchase orders still waiting for goods, oldest due date first. */
export function ReadyToReceive({
  purchaseOrders,
  busy,
  onReceive,
  onScan,
  onOpenPo,
  onAllPos,
}: {
  purchaseOrders: PurchaseOrderSummary[];
  busy: boolean;
  onReceive: (po: PurchaseOrderSummary) => void;
  onScan: (po: PurchaseOrderSummary) => void;
  onOpenPo: (po: PurchaseOrderSummary) => void;
  onAllPos: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const sorted = useMemo(
    () =>
      [...purchaseOrders].sort((a, b) => {
        const left = a.expectedAt ? new Date(a.expectedAt).getTime() : Number.POSITIVE_INFINITY;
        const right = b.expectedAt ? new Date(b.expectedAt).getTime() : Number.POSITIVE_INFINITY;
        return left - right;
      }),
    [purchaseOrders],
  );
  const shown = sorted.slice(0, 5);

  return (
    <section className="sc-box sc-od-card" aria-labelledby="rc-ready-title">
      <div className="sc-od-card-head">
        <h2 id="rc-ready-title">
          {ar ? "جاهز للاستلام" : "Ready to receive"}{" "}
          <span className="sc-muted">{purchaseOrders.length}</span>
        </h2>
        {sorted.length > shown.length ? (
          <button type="button" onClick={onAllPos} className="sc-link">
            {ar ? "كل أوامر الشراء" : "All purchase orders"}
          </button>
        ) : null}
      </div>
      {shown.length ? (
        <ul className="rc-queue">
          {shown.map((po) => {
            const progress = purchaseOrderProgress(po);
            const overdue = isPurchaseOrderOverdue(po);
            return (
              <li key={po.id}>
                <div className="rc-queue-name">
                  <button type="button" onClick={() => onOpenPo(po)} className="sc-row-button">
                    <bdi dir="ltr">{po.poNumber}</bdi>
                  </button>
                  <span className="sc-sub-line">
                    <bdi>{po.supplierName}</bdi>
                    {" · "}
                    <span className={overdue ? "sc-bad" : undefined}>
                      {po.expectedAt
                        ? formatDayMonth(po.expectedAt, lang)
                        : ar
                          ? "بلا موعد"
                          : "No delivery date"}
                      {overdue ? ` · ${t("Overdue")}` : ""}
                    </span>
                  </span>
                </div>
                <span
                  className="sc-pu-progress"
                  role="progressbar"
                  aria-label={`${t("Receiving progress")} · ${po.poNumber}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress}
                  title={`${t("Remaining")}: ${po.remainingUnits}`}
                >
                  <span className="sc-bar">
                    <i style={{ inlineSize: `${progress}%` }} />
                  </span>
                  <span>
                    {po.receivedUnits} {t("of")} {po.expectedUnits}
                  </span>
                </span>
                <span className="rc-queue-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onScan(po)}
                    className="sc-btn is-icon is-ghost"
                    aria-label={`${ar ? "امسح واستلم" : "Scan & receive"} ${po.poNumber}`}
                    title={ar ? "امسح واستلم" : "Scan & receive"}
                  >
                    <ScanLine aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onReceive(po)}
                    className="sc-btn is-small"
                    aria-label={`${t("Receive PO")} ${po.poNumber}`}
                  >
                    {t("Receive")}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="sc-empty">
          <PackageCheck className="size-8" aria-hidden="true" />
          <div>
            <p className="sc-strong text-foreground">
              {ar ? "ما في أوامر شراء بانتظار البضاعة" : "No purchase orders waiting for goods"}
            </p>
            <p className="sc-muted">
              {ar
                ? "لما يصدر أمر شراء للمورّد، بيطلع هون لتستلمه."
                : "When a purchase order is issued to a supplier, it shows up here to receive."}
            </p>
          </div>
          <button type="button" onClick={onAllPos} className="sc-btn">
            {ar ? "افتح أوامر الشراء" : "Open purchase orders"}
          </button>
        </div>
      )}
    </section>
  );
}
