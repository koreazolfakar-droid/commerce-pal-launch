import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import type { CareCopyKey } from "@/lib/care/copy";
import { customerStatusView } from "@/lib/care/customerStatus";
import { careDate, careDeviceName } from "@/lib/care/device";
import type { CareRepairSummary } from "@/lib/care/types";

import { useCareCopy } from "./useCareCopy";

/** One repair in My repairs. The list has no timeline, so outcomes show by status. */
export function CareRepairCard({ repair }: { repair: CareRepairSummary }) {
  const { copy, ar } = useCareCopy();
  const lang = ar ? "ar" : "en";
  const view = customerStatusView(repair.status, []);
  const status =
    (copy[`status.${view.key}` as CareCopyKey] as string | undefined) ?? copy["status.unknown"];
  const device = careDeviceName(repair.device, lang) || copy["request.stepDevice"];

  return (
    <Link
      to="/my-repairs/$reference"
      params={{ reference: repair.reference }}
      className="group flex items-center gap-4 rounded-xl border border-border bg-card p-4 transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="care-repair-card"
    >
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <bdi className="truncate font-medium">{device}</bdi>
          <span dir="ltr" className="font-mono text-xs text-muted-foreground">
            {repair.reference}
          </span>
        </p>
        <p className="mt-1 text-sm">{status}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {copy["mine.updated"]} {careDate(repair.updated_at, lang)}
          {repair.expected_completion_at && view.stage !== null && view.stage < 4
            ? ` · ${copy["track.expected"]} ${careDate(repair.expected_completion_at, lang)}`
            : ""}
        </p>
      </div>
      <ChevronRight
        className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}
