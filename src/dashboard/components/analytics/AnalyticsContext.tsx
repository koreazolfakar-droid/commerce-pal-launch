import { Link } from "wouter";
import { useLanguage } from "@/dashboard/i18n";
import {
  orderStatusLabel,
  paymentStatusLabel,
  type DashboardOrderStatus,
  type DashboardPaymentStatus,
} from "@/dashboard/data/orders";
import type { AnalyticsSnapshot } from "@/dashboard/data/analytics";
import { AnalyticsEmpty, AnalyticsPanel } from "./AnalyticsPrimitives";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";

/** Preserve the original Analytics page's recent-order and brand drill-down context. */
export default function AnalyticsContext({ snapshot }: { snapshot: AnalyticsSnapshot }) {
  const { t, lang } = useLanguage();
  const locale = dashboardLocale(lang);
  const money = (n: number, currency = snapshot.currency) =>
    new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(n);
  return (
    <div className="analytics-chart-grid">
      <AnalyticsPanel title="Recent orders" description="Latest real orders">
        {snapshot.recentOrders.length ? (
          <div className="analytics-recent-orders">
            {snapshot.recentOrders.map((order) => (
              <Link key={order.id} href={`/dashboard/orders/${order.id}`}>
                <div>
                  <strong>
                    <bdi dir="ltr">#{order.orderNumber}</bdi> · <bdi>{order.customer}</bdi>
                  </strong>
                  <small>
                    {new Date(order.createdAt).toLocaleString(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}{" "}
                    · {t(orderStatusLabel(order.status as DashboardOrderStatus))} ·{" "}
                    {t(paymentStatusLabel(order.paymentStatus as DashboardPaymentStatus))}
                  </small>
                </div>
                <b dir="ltr">{money(order.total, order.currency)}</b>
              </Link>
            ))}
          </div>
        ) : (
          <AnalyticsEmpty
            title="No orders exist yet. New orders will appear here."
            description="Latest real orders"
          />
        )}
      </AnalyticsPanel>
      <AnalyticsPanel title="Top brands" description="By completed sale value">
        {snapshot.topBrands.length ? (
          <div className="analytics-brand-list">
            {snapshot.topBrands.map((brand) => (
              <div key={brand.brandId}>
                <div>
                  <Link href="/dashboard/brands">{brand.name}</Link>
                  <span>
                    <bdi dir="ltr">{money(brand.revenue)}</bdi>
                    <b>
                      {(brand.share ?? 0).toLocaleString(locale, { maximumFractionDigits: 1 })}%
                    </b>
                  </span>
                </div>
                <progress value={brand.share ?? 0} max={100} aria-label={brand.name} />
              </div>
            ))}
          </div>
        ) : (
          <AnalyticsEmpty
            title="No brand sales data yet."
            description="Try another date range to explore your store performance."
          />
        )}
      </AnalyticsPanel>
    </div>
  );
}
