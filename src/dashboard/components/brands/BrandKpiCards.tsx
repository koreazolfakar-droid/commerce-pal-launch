import { useLanguage } from "@/dashboard/i18n";
import { Building2, Package, PackageCheck, Sparkles } from "lucide-react";

function Kpi({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: string;
}) {
  const { t } = useLanguage();
  return (
    <div className="rounded-2xl border border-border bg-card p-3.5 shadow-[0_8px_24px_rgba(33,47,82,.04)]">
      <div className="flex items-center gap-3">
        <span className={"grid size-9 shrink-0 place-items-center rounded-xl " + tone}>{icon}</span>
        <div className="min-w-0">
          <div className="break-words text-xs font-semibold text-muted-foreground">{t(label)}</div>
          <div className="mt-0.5 text-xl font-semibold tabular-nums tracking-[-.03em] text-foreground">
            {value.toLocaleString()}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BrandKpiCards({
  total,
  active,
  featured,
  assignedProducts,
}: {
  total: number;
  active: number;
  featured: number;
  assignedProducts: number;
}) {
  const { t } = useLanguage();
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
      <Kpi
        label={t("Total Brands")}
        value={total}
        icon={<Building2 className="size-4.5" />}
        tone="bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"
      />
      <Kpi
        label={t("Active")}
        value={active}
        icon={<PackageCheck className="size-4.5" />}
        tone="bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
      />
      <Kpi
        label={t("Featured")}
        value={featured}
        icon={<Sparkles className="size-4.5" />}
        tone="bg-violet-500/10 text-violet-600 dark:text-violet-300"
      />
      <Kpi
        label={t("Assigned Products")}
        value={assignedProducts}
        icon={<Package className="size-4.5" />}
        tone="bg-sky-500/10 text-sky-600 dark:text-sky-300"
      />
    </div>
  );
}
