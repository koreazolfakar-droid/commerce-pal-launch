import { Check, CircleAlert } from "lucide-react";

import { careDate, careDeviceName } from "@/lib/care/device";
import {
  CUSTOMER_STAGES,
  customerStatusView,
  type CustomerStatusKey,
} from "@/lib/care/customerStatus";
import type { CareCopyKey } from "@/lib/care/copy";
import type { CareOwnerRepair, CarePublicRepair } from "@/lib/care/types";

import { useCareCopy } from "./useCareCopy";

/** Status banner, five-stage progress and the customer-visible timeline. */
export function CareRepairStatus({ repair }: { repair: CarePublicRepair | CareOwnerRepair }) {
  const { copy, ar } = useCareCopy();
  const lang = ar ? "ar" : "en";
  const view = customerStatusView(repair.status, repair.timeline ?? []);
  const label = (key: CustomerStatusKey) =>
    (copy[`status.${key}` as CareCopyKey] as string | undefined) ?? copy["status.unknown"];
  const device = careDeviceName(repair.device, lang);
  const exception = view.stage === null;
  const timeline = [...(repair.timeline ?? [])].reverse();

  return (
    <div className="grid gap-6">
      <header>
        {device ? (
          <p className="break-words text-base font-medium">
            <bdi>{device}</bdi>
          </p>
        ) : null}
        <p
          dir="ltr"
          className="mt-0.5 whitespace-nowrap text-start font-mono text-sm text-muted-foreground rtl:text-end"
        >
          {repair.reference}
        </p>
        <div
          className={`mt-3 flex items-start gap-3 rounded-xl border p-4 ${
            exception ? "border-amber-500/40 bg-amber-500/5" : "border-primary/25 bg-primary/5"
          }`}
          role="status"
        >
          {exception ? (
            <CircleAlert
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
              aria-hidden="true"
              strokeWidth={1.9}
            />
          ) : (
            <span
              className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">
            <p className="text-base font-semibold" data-testid="care-status-label">
              {label(view.key)}
            </p>
            {view.reason ? (
              <p className="mt-0.5 text-sm text-muted-foreground">
                {copy["status.reason"]}: {label(view.reason)}
              </p>
            ) : null}
            {repair.expected_completion_at && !exception && (view.stage ?? 0) < 4 ? (
              <p className="mt-0.5 text-sm text-muted-foreground">
                {copy["track.expected"]}: {careDate(repair.expected_completion_at, lang)}
              </p>
            ) : null}
          </div>
        </div>
      </header>

      {view.stage !== null && view.stage > 0 ? (
        <ol
          className="grid grid-cols-5 gap-1.5"
          aria-label={label(view.key)}
          data-testid="care-stage-bar"
        >
          {CUSTOMER_STAGES.map((stage, index) => {
            const done = index < (view.stage ?? 0);
            const current = index === (view.stage ?? 0) - 1;
            return (
              <li key={stage} className="min-w-0" aria-current={current ? "step" : undefined}>
                <span
                  className={`block h-1.5 rounded-full ${done ? "bg-primary" : "bg-muted"}`}
                  aria-hidden="true"
                />
                <span
                  className={`mt-1.5 flex items-center gap-1 truncate text-[11px] sm:text-xs ${
                    current ? "font-semibold text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {done && !current ? (
                    <Check className="h-3 w-3 shrink-0" aria-hidden="true" strokeWidth={2.2} />
                  ) : null}
                  {copy[`stage.${stage}` as CareCopyKey] as string}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}

      <section aria-labelledby="care-timeline-title">
        <h2 id="care-timeline-title" className="text-sm font-semibold">
          {copy["track.timeline"]}
        </h2>
        {timeline.length ? (
          <ol className="mt-3 grid gap-3 border-s border-border ps-4">
            {timeline.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="relative">
                <span
                  className="absolute -start-[21px] top-1.5 h-2 w-2 rounded-full bg-muted-foreground/50"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium">{label(entry.status as CustomerStatusKey)}</p>
                <p className="text-xs text-muted-foreground">{careDate(entry.at, lang, true)}</p>
                {entry.message ? (
                  <p dir="auto" className="mt-1 break-words text-sm text-muted-foreground">
                    {entry.message}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{copy["track.noUpdates"]}</p>
        )}
      </section>
    </div>
  );
}
