import { useLanguage } from "@/dashboard/i18n";
import type { ShoppingBag } from "lucide-react";

export function StatusBadge({ status }: { status: string }) {
  const { t } = useLanguage();
  const normalized = status.toLowerCase();
  const tone =
    normalized === "delivered" || normalized === "done" || normalized === "paid"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
      : normalized === "processing" || normalized === "confirmed" || normalized === "ready"
        ? "bg-blue-50 text-blue-700 ring-blue-100"
        : normalized === "out for delivery"
          ? "bg-violet-50 text-violet-700 ring-violet-100"
          : normalized === "cancelled" || normalized === "refunded"
            ? "bg-rose-50 text-rose-700 ring-rose-100"
            : "bg-amber-50 text-amber-700 ring-amber-100";

  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[9px] font-bold ring-1 ${tone}`}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">{t(status)}</span>
    </span>
  );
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
      <div className="h-24 animate-pulse rounded-2xl border border-slate-100 bg-white" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-2xl border border-slate-100 bg-white" />
    </div>
  );
}
