import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Wrench } from "lucide-react";

import { listMyCareRepairs } from "@/lib/care/api";

import { useCareCopy } from "./useCareCopy";
import { useCareEntries } from "./useCareEntries";

/**
 * Account shortcut to My repairs, beside Orders and Saved items. Shown only
 * with the portal on and a real account; hidden if the list cannot load, so
 * the account page looks exactly as before.
 */
export function CareRepairsTile({ onClick }: { onClick: () => void }) {
  const { copy } = useCareCopy();
  const { portalOn, signedIn } = useCareEntries();
  const enabled = portalOn && signedIn;
  const summary = useQuery({
    queryKey: ["care-repairs", "summary"],
    enabled,
    retry: 0,
    staleTime: 60_000,
    queryFn: async () => (await listMyCareRepairs("all", 0)).summary,
  });
  if (!enabled || summary.isError) return null;
  const counts = summary.data;
  // "active" already includes awaiting_approval; ready for pickup still needs the customer.
  const active = counts ? counts.active + counts.ready_for_pickup : 0;

  return (
    <Link
      to="/my-repairs"
      onClick={onClick}
      className="col-span-2 flex min-h-[92px] flex-col rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="care-entry-account"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-muted-foreground">{copy["nav.myRepairs"]}</span>
        <Wrench className="h-4 w-4 text-muted-foreground" aria-hidden="true" strokeWidth={1.8} />
      </span>
      {summary.isPending ? (
        <>
          <span
            className="mt-2 h-6 w-8 animate-pulse rounded bg-muted motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span
            className="mt-2 h-3 w-20 animate-pulse rounded bg-muted motion-reduce:animate-none"
            aria-hidden="true"
          />
        </>
      ) : (
        <>
          <span className="mt-1.5 text-[22px] font-semibold leading-none tabular-nums">
            {counts?.total ?? 0}
          </span>
          <span className="mt-1.5 truncate text-[12px] text-muted-foreground">
            {active ? copy["mine.inProgress"](active) : copy["mine.noneActive"]}
          </span>
        </>
      )}
    </Link>
  );
}
