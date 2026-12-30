import { useLanguage } from "@/dashboard/i18n";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import type { ShoppingBag } from "lucide-react";

/** One tone per state, the same on every page that shows an order. */
const STATUS_TONES: Record<string, PillTone> = {
  new: "info",
  confirmed: "neutral",
  processing: "warn",
  ready: "info",
  "out for delivery": "info",
  delivered: "good",
  done: "good",
  cancelled: "bad",
  paid: "good",
  unpaid: "plain",
  refunded: "neutral",
  "partially refunded": "neutral",
};

export function StatusBadge({ status }: { status: string }) {
  const { t } = useLanguage();
  return <Pill tone={STATUS_TONES[status.toLowerCase()] ?? "neutral"}>{t(status)}</Pill>;
}

export function StatCard({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: number;
  detail: string;
  icon: typeof ShoppingBag;
}) {
  const { t } = useLanguage();
  return (
    <div className="dashboard-metric-card rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-muted-foreground">
            {t(label)}
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {value.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{t(detail)}</div>
        </div>
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
      </div>
    </div>
  );
}

export function OrdersSkeleton() {
  const { t } = useLanguage();
  return (
    <div className="space-y-3" aria-label={t("Loading orders")} role="status">
      <div className="h-24 animate-pulse rounded-2xl border border-border bg-card" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="h-24 animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-2xl border border-border bg-card" />
    </div>
  );
}
