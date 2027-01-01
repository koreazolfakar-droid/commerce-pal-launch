import { useCareText } from "@/dashboard/care/useCareText";
import type { CareStatus } from "@/dashboard/care/domain";
import type { CarePriority } from "@/dashboard/care/intake";
import { CARE_PRIORITY_LABELS, CARE_STATUS_LABELS } from "@/dashboard/care/labels";
import type { PillTone } from "@/dashboard/components/page/Pill";

const statusTone: Record<CareStatus, PillTone> = {
  requested: "info",
  received: "info",
  inspection: "warn",
  awaiting_approval: "warn",
  waiting_parts: "warn",
  in_repair: "info",
  quality_control: "info",
  ready_for_pickup: "good",
  delivered: "neutral",
  on_hold: "warn",
  rejected: "bad",
  unrepairable: "bad",
  cancelled: "neutral",
};

const priorityTone: Record<CarePriority, PillTone> = {
  low: "plain",
  normal: "plain",
  high: "warn",
  urgent: "bad",
};

export function CareStatusBadge({ status }: { status: CareStatus }) {
  const { t } = useCareText();
  return (
    <span className="sc-pill" data-pill={statusTone[status] ?? "neutral"} data-status={status}>
      {t(CARE_STATUS_LABELS[status] ?? status)}
    </span>
  );
}

export function CarePriorityBadge({ priority }: { priority: CarePriority }) {
  const { t } = useCareText();
  return (
    <span className="sc-pill" data-pill={priorityTone[priority] ?? "plain"}>
      {t(CARE_PRIORITY_LABELS[priority] ?? priority)}
    </span>
  );
}
