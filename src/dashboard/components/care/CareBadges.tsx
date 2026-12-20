import { useCareText } from "@/dashboard/care/useCareText";
import type { CareStatus } from "@/dashboard/care/domain";
import type { CarePriority } from "@/dashboard/care/intake";
import { CARE_PRIORITY_LABELS, CARE_STATUS_LABELS } from "@/dashboard/care/labels";

const tone = {
  indigo: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  sky: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  amber: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  rose: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  slate: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
} as const;

const statusTone: Record<CareStatus, keyof typeof tone> = {
  requested: "indigo",
  received: "sky",
  inspection: "sky",
  awaiting_approval: "violet",
  waiting_parts: "amber",
  in_repair: "sky",
  quality_control: "sky",
  ready_for_pickup: "emerald",
  delivered: "slate",
  on_hold: "amber",
  rejected: "rose",
  unrepairable: "rose",
  cancelled: "slate",
};

const priorityTone: Record<CarePriority, keyof typeof tone> = {
  low: "slate",
  normal: "slate",
  high: "amber",
  urgent: "rose",
};

const badge =
  "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold";

export function CareStatusBadge({ status }: { status: CareStatus }) {
  const { t } = useCareText();
  return (
    <span className={`${badge} ${tone[statusTone[status] ?? "slate"]}`} data-status={status}>
      {t(CARE_STATUS_LABELS[status] ?? status)}
    </span>
  );
}

export function CarePriorityBadge({ priority }: { priority: CarePriority }) {
  const { t } = useCareText();
  return (
    <span className={`${badge} ${tone[priorityTone[priority] ?? "slate"]}`}>
      {t(CARE_PRIORITY_LABELS[priority] ?? priority)}
    </span>
  );
}
